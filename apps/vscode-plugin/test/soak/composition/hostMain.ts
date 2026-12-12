// On the host: the designIQ states (worktree, build, Live Host), one container
// that runs the scenarios, and the summaries. Every process, worktree and
// container it starts is removed in the end, also on Ctrl+C.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
    containerEngine,
    containerEngineProblem,
    containerScript,
    repositoryRoot,
    smokeImage,
    VOLUMES,
    workingTreeFiles,
} from "../../smoke/containerImage.mjs";
import { ContainerRun, hostNameFor } from "../adapter/out/ContainerRun";
import { buildDesignIq } from "../adapter/out/DesignIqBuild";
import { GitDesignIqCheckout, MergeConflict } from "../adapter/out/GitDesignIqCheckout";
import { freeDualStackPort, LiveHostProcess } from "../adapter/out/LiveHostProcess";
import { runCommand } from "../adapter/out/processes";
import { stateLabel } from "../domain/designIqState";
import { fixtureTextOf } from "../adapter/out/fixtureTexts";
import { FIXTURE_PROFILES, SOAK_REPOSITORY, soakRoomOf } from "../domain/fixtureCatalog";
import { defaultScenarios } from "../domain/scenarioCatalog";
import type { ContainerRunPlan, StateRunPlan } from "../domain/runPlan";
import { parseSoakOptions, USAGE } from "../domain/soakOptions";
import { formatRunSummary, formatSideBySide, type StateSummary } from "../domain/summaryText";

const FIXTURES = fileURLToPath(new URL("../fixtures/", import.meta.url));
const MANIFESTS = join(tmpdir(), "real-chain-soak-runs");
const CONTAINER_LABEL = "bpmn-modeler.real-chain-soak";
const MIN_DESIGNIQ_NODE = [23, 6];

export const EXIT = { ok: 0, harness: 1, usage: 2, conflict: 3 } as const;

const log = (line: string) => console.log(`[real-chain-soak] ${line}`);

const CONTAINER_SCRIPT = containerScript(
    "real-chain-soak",
    "node apps/vscode-plugin/test/soak/bin/soak-in-container.mjs /soak/plan.json",
);

/** What a run leaves until its end, written down so a later run can remove it after a crash. */
interface RunManifest {
    ownerPid: number;
    engine: string;
    container: string;
    liveHostPids: number[];
    worktrees: { checkout: string; directory: string }[];
    workDirectory: string;
}

function isAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/** Removes what crashed runs left: only runs whose own process is gone. */
async function removeLeftovers(): Promise<void> {
    await mkdir(MANIFESTS, { recursive: true });
    for (const file of await readdir(MANIFESTS)) {
        const path = join(MANIFESTS, file);
        const manifest = JSON.parse(
            await readFile(path, "utf8").catch(() => "null"),
        ) as RunManifest | null;
        if (!manifest || isAlive(manifest.ownerPid)) continue;
        log(`removing what an earlier run left (${file})`);
        spawnSync(manifest.engine, ["rm", "-f", manifest.container], { stdio: "ignore" });
        for (const pid of manifest.liveHostPids) {
            if (isAlive(pid)) {
                try {
                    process.kill(-pid, "SIGKILL");
                } catch {
                    // gone meanwhile
                }
            }
        }
        for (const { checkout, directory } of manifest.worktrees) {
            spawnSync("git", ["-C", checkout, "worktree", "remove", "--force", directory], {
                stdio: "ignore",
            });
            spawnSync("git", ["-C", checkout, "worktree", "prune"], { stdio: "ignore" });
        }
        await rm(manifest.workDirectory, { recursive: true, force: true });
        await rm(path, { force: true });
    }
}

async function nodeVersionOf(node: string): Promise<string> {
    return runCommand(node, ["--version"]);
}

function isAtLeast(version: string, [major, minor]: readonly number[]): boolean {
    const [, actualMajor, actualMinor] = /^v(\d+)\.(\d+)/.exec(version)?.map(Number) ?? [];
    return actualMajor > major || (actualMajor === major && actualMinor >= minor);
}

async function ourCommit(): Promise<{ commit: string; dirty: boolean }> {
    const commit = await runCommand("git", ["-C", repositoryRoot, "rev-parse", "HEAD"]);
    const status = await runCommand("git", ["-C", repositoryRoot, "status", "--porcelain"]);
    return { commit, dirty: status !== "" };
}

export async function run(argv: readonly string[]): Promise<number> {
    const parsed = parseSoakOptions(argv, process.env);
    if (parsed.kind === "help") {
        console.log(USAGE);
        return EXIT.ok;
    }
    if (parsed.kind === "usageError") {
        console.error(`${parsed.message}\n\n${USAGE}`);
        return EXIT.usage;
    }
    const plan = parsed.plan;
    // Yarn runs the script in the workspace; a relative path means the caller's folder.
    const checkoutPath = resolve(process.env.INIT_CWD ?? process.cwd(), plan.designIqCheckout);
    for (const app of ["apps/live-host", "apps/vscode"]) {
        if (!existsSync(join(checkoutPath, app))) {
            console.error(`${checkoutPath} is no designIQ checkout: it has no ${app}`);
            return EXIT.usage;
        }
    }
    const node = plan.designIqNode ?? process.execPath;
    const nodeVersion = await nodeVersionOf(node).catch(() => "none");
    if (!isAtLeast(nodeVersion, MIN_DESIGNIQ_NODE)) {
        console.error(
            `designIQ needs Node >= ${MIN_DESIGNIQ_NODE.join(".")}; ${node} is ${nodeVersion}. Pass --designiq-node <path> or set SOAK_DESIGNIQ_NODE.`,
        );
        return EXIT.usage;
    }

    const engine = containerEngine();
    const engineProblem = containerEngineProblem(engine);
    if (engineProblem) {
        console.error(engineProblem);
        return EXIT.usage;
    }
    const runId = new Date().toISOString().replace(/[:.]/g, "-");
    const results = join(repositoryRoot, "test-results", "real-chain-soak", runId);
    const workDirectory = await mkdtemp(join(tmpdir(), `real-chain-soak-${runId}-`));
    const manifestPath = join(MANIFESTS, `${runId}.json`);
    const manifest: RunManifest = {
        ownerPid: process.pid,
        engine,
        container: `real-chain-soak-${runId.toLowerCase()}`,
        liveHostPids: [],
        worktrees: [],
        workDirectory,
    };
    const liveHosts: LiveHostProcess[] = [];
    const checkout = new GitDesignIqCheckout(checkoutPath, plan.remote, log);
    let container: ContainerRun | undefined;
    let cleaned: Promise<void> | undefined;
    const cleanUp = () =>
        (cleaned ??= (async () => {
            container?.remove();
            await Promise.all(liveHosts.map((host) => host.stop()));
            if (!plan.keep) {
                for (const { directory } of manifest.worktrees) await checkout.remove(directory);
                await rm(workDirectory, { recursive: true, force: true });
            } else {
                log(`kept ${workDirectory} and the worktrees in it`);
            }
            await rm(manifestPath, { force: true });
        })());
    const onSignal = (signal: NodeJS.Signals) => {
        log(`${signal}: stopping the Live Hosts and removing the container`);
        void cleanUp().finally(() => process.exit(130));
    };
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);
    const saveManifest = () => writeFile(manifestPath, JSON.stringify(manifest, null, 1));

    try {
        await removeLeftovers();
        await saveManifest();
        await mkdir(results, { recursive: true });
        const image = await smokeImage(engine, "real-chain-soak");
        const fixture = FIXTURE_PROFILES[plan.fixture];
        const fixtureText = await fixtureTextOf(fixture);
        await writeFile(join(workDirectory, "fixture.bpmn"), fixtureText);
        const states: StateRunPlan[] = [];
        const labels = new Set<string>();
        for (const { text, spec } of plan.states) {
            let label = stateLabel(spec);
            while (labels.has(label)) label = `${label}-again`;
            labels.add(label);
            const stateWork = join(workDirectory, label);
            await mkdir(stateWork, { recursive: true });
            log(`${label}: preparing designIQ ${text}`);
            const worktree = join(stateWork, "designiq");
            if (spec.kind === "ref") {
                manifest.worktrees.push({ checkout: checkoutPath, directory: worktree });
                await saveManifest();
            }
            const prepared = await checkout.prepare(text, spec, worktree);
            const build = await buildDesignIq(
                prepared.directory,
                node,
                join(stateWork, "build"),
                log,
            );
            const content = join(stateWork, "content");
            // A fresh copy each run: the Live Host writes the room back into its content folder.
            await cp(FIXTURES, content, { recursive: true });
            await writeFile(join(content, "processes", fixture.fileName), fixtureText);
            await mkdir(join(results, label), { recursive: true });
            const port = await freeDualStackPort();
            const liveHost = LiveHostProcess.spawn({
                directory: prepared.directory,
                node,
                port,
                repository: SOAK_REPOSITORY,
                contentDirectory: content,
                dataDirectory: join(stateWork, "live-data"),
                logFile: join(results, label, "live-host.log"),
            });
            // Recorded before the wait: Ctrl+C does not reach its own process group.
            liveHosts.push(liveHost);
            if (liveHost.pid !== undefined) manifest.liveHostPids.push(liveHost.pid);
            await saveManifest();
            await liveHost.ready();
            log(
                `${label}: designIQ ${prepared.facts.commit.slice(0, 7)}, extension ${build.extensionVersion}, Live Host on port ${port}`,
            );
            states.push({
                label,
                port,
                facts: { ...prepared.facts, extensionVersion: build.extensionVersion, nodeVersion },
                designIqVsix: `/soak/${label}/build/design-iq.vsix`,
                peerBundle: `/soak/${label}/build/peer.bundle.mjs`,
            });
        }
        const containerPlan: ContainerRunPlan = {
            states,
            scenarios: plan.scenarios ?? defaultScenarios(Buffer.byteLength(fixtureText)),
            tries: plan.tries,
            untilBandHits: plan.untilBandHits,
            vscodeVersion: plan.vscodeVersion,
            liveHostName: hostNameFor(engine),
            fixture: {
                name: fixture.name,
                room: soakRoomOf(fixture),
                textPath: "/soak/fixture.bpmn",
            },
            ours: await ourCommit(),
            resultsDirectory: "/results",
        };
        await writeFile(join(workDirectory, "plan.json"), JSON.stringify(containerPlan, null, 1));
        const fileList = join(workDirectory, "files.txt");
        await writeFile(fileList, workingTreeFiles().join("\0"));
        container = new ContainerRun({
            engine,
            image,
            name: manifest.container,
            label: `${CONTAINER_LABEL}=${runId}`,
            mounts: [
                `${repositoryRoot}:/repo:ro`,
                `${fileList}:/files.txt:ro`,
                `${workDirectory}:/soak:ro`,
                `${results}:/results`,
                VOLUMES.vscode,
                VOLUMES.yarn,
            ],
            env: {
                HOST_UID: String(process.getuid?.() ?? ""),
                HOST_GID: String(process.getgid?.() ?? ""),
            },
            script: CONTAINER_SCRIPT,
        });
        log(`running the scenarios in container ${manifest.container}`);
        const code = await container.run();
        const summaryFile = join(results, "summary.json");
        if (!existsSync(summaryFile)) {
            console.error(
                `the container ended with exit code ${code} and no summary; see ${results}`,
            );
            return EXIT.harness;
        }
        const { summaries } = JSON.parse(await readFile(summaryFile, "utf8")) as {
            summaries: StateSummary[];
        };
        const text = [
            ...summaries.map((summary) => formatRunSummary(summary)),
            ...(summaries.length > 1 ? [formatSideBySide(summaries)] : []),
        ].join(`\n\n${"=".repeat(72)}\n\n`);
        await writeFile(join(results, "summary.txt"), `${text}\n`);
        console.log(`\n${text}\n`);
        log(`results in ${results}`);
        if (code !== 0 || summaries.length < states.length) {
            console.error(
                `the container ended with exit code ${code} after ${summaries.length} of ${states.length} states`,
            );
            return EXIT.harness;
        }
        return EXIT.ok;
    } catch (error) {
        if (error instanceof MergeConflict) {
            console.error(error.message);
            return EXIT.conflict;
        }
        console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
        return EXIT.harness;
    } finally {
        await cleanUp();
        process.off("SIGINT", onSignal);
        process.off("SIGTERM", onSignal);
    }
}
