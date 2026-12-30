// Inside the container: our extension, VS Code and one window per designIQ
// state, the scenarios against it, and summary.json for the host.
import { execFile } from "node:child_process";
import { appendFile, cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { downloadVsCode, packExtension, VsCodeSession } from "../../smoke/vscodeSession";
import { LiveClientPeer } from "../adapter/out/LiveClientPeer";
import { LiveHostRelay } from "../adapter/out/LiveHostRelay";
import { PlaywrightCanvasGestures } from "../adapter/out/PlaywrightCanvasGestures";
import { RecorderClient } from "../adapter/out/RecorderClient";
import { VsCodeChainObserver } from "../adapter/out/VsCodeChainObserver";
import { shapeIdsIn } from "../domain/bpmnTextFacts";
import { FIXTURE_PROFILES } from "../domain/fixtureCatalog";
import { isEditRefusal, isFileModifiedSince } from "../domain/logLines";
import { kindOfNotice, SELF_CHECK_NOTICE } from "../domain/noticeKinds";
import type { ContainerRunPlan, StateRunPlan } from "../domain/runPlan";
import { type DetectorCheck, tallyRun } from "../domain/runTally";
import type { StateSummary } from "../domain/summaryText";
import { isNotable, type TryVerdict } from "../domain/tryClassification";
import type { TryObservation } from "../domain/tryObservation";
import { TryRecords } from "../domain/tryRecord";
import { ScenarioRunner } from "../service/ScenarioRunner";
import { scenarioNamed } from "../service/scenarios";

const runFile = promisify(execFile);
const REPOSITORY_ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));
const OUR_EXTENSION_ID = "miragon-gmbh.vs-code-bpmn-modeler";
const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const log = (line: string) => console.log(`[real-chain-soak] ${line}`);

/** Plain Node's import: Vite's runner would transform the peer bundle. */
export type ImportModule = (path: string) => Promise<unknown>;

interface Environment {
    readonly runRoot: string;
    readonly ourExtension: string;
    readonly ourVersion: string;
    readonly executablePath: string;
    readonly vscodeVersion: string;
    readonly fixtureText: string;
}

/** Causes one event of each kind on a scratch file; a detector that misses its own is blind. */
async function checkDetectors(
    session: VsCodeSession,
    recorder: RecorderClient,
    observer: VsCodeChainObserver,
    workspace: string,
): Promise<DetectorCheck> {
    const from = observer.now();
    const result = await recorder.call("selfCheck", {
        directory: workspace,
        notice: SELF_CHECK_NOTICE,
    });
    await delay(2_000);
    const renderer = await observer.rendererLog(from, observer.now());
    const notices = await observer.notices(from);
    const detectors = {
        refusalLog: renderer.some(isEditRefusal),
        noticeDom: notices.some(({ text }) => kindOfNotice(text) === "selfCheck"),
        saveErrorLog: renderer.some(isFileModifiedSince),
    };
    log(`detector check: ${JSON.stringify({ result, detectors })}`);
    await session.revertAndCloseAllEditors();
    await observer.clearNotifications();
    return detectors;
}

async function runState(
    plan: ContainerRunPlan,
    state: StateRunPlan,
    environment: Environment,
    importModule: ImportModule,
): Promise<StateSummary> {
    const stateRoot = join(environment.runRoot, state.label);
    const results = join(plan.resultsDirectory, state.label);
    const workspace = join(stateRoot, "workspace");
    await mkdir(workspace, { recursive: true });
    await mkdir(results, { recursive: true });
    log(`${state.label}: relay to ${plan.liveHostName}:${state.port}`);
    const relay = await LiveHostRelay.start(state.port, plan.liveHostName);
    // The peer's own relay, so holding it delays the peer and not VS Code.
    const peerRelay = await LiveHostRelay.start(state.port, plan.liveHostName, 0);
    try {
        // Syncing through its relay proves the relay and the Live Host behind it, not just a listening port.
        const peer = await LiveClientPeer.open(
            state.peerBundle,
            `ws://localhost:${peerRelay.port}`,
            plan.fixture.room,
            importModule,
        );
        log(`${state.label}: the peer synced the room through its relay on ${peerRelay.port}`);
        await runFile("unzip", [
            "-q",
            state.designIqVsix,
            "extension/*",
            "-d",
            join(stateRoot, "designiq"),
        ]);
        const recorder = await RecorderClient.install(stateRoot);
        const session = await VsCodeSession.launch({
            executablePath: environment.executablePath,
            extensionPath: environment.ourExtension,
            extensionId: OUR_EXTENSION_ID,
            rootDirectory: stateRoot,
            workspaceDirectory: workspace,
            customEditors: {},
            colorTheme: "Default Light Modern",
            timeoutMs: 60_000,
            additionalExtensionPaths: [
                join(stateRoot, "designiq", "extension"),
                recorder.extensionPath,
            ],
            userSettings: {
                "designiq.serverUrl": `http://localhost:${state.port}`,
                "extensions.confirmedUriHandlerExtensionIds": ["miragon-gmbh.design-iq"],
                // Each Ctrl+Z try starts from an empty undo stack, also after a reopen.
                "files.restoreUndoStack": false,
            },
        });
        const startedAt = new Date();
        try {
            const observer = new VsCodeChainObserver(session, recorder, OUR_EXTENSION_ID);
            await observer.installNoticeRecorder();
            const detectors = await checkDetectors(session, recorder, observer, workspace);
            const gestures = new PlaywrightCanvasGestures(
                session,
                `designiq:/${plan.fixture.room}`,
                () => observer.instrumentPage(),
            );
            const triesFile = join(results, "tries.jsonl");
            const tryRecords = new TryRecords();
            const onTry = async (observation: TryObservation, verdict: TryVerdict) => {
                await appendFile(
                    triesFile,
                    `${JSON.stringify(tryRecords.recordOf(observation, verdict))}\n`,
                );
                if (isNotable(verdict)) {
                    await session
                        .screenshot(join(results, `${verdict.scenario}-${verdict.tryIndex}.png`))
                        .catch(() => undefined);
                }
            };
            const runner = new ScenarioRunner(
                { peer, peerLink: peerRelay, gestures, observer },
                {
                    fixtureText: environment.fixtureText,
                    fixture: FIXTURE_PROFILES[plan.fixture.name].elements,
                    wideEdit: FIXTURE_PROFILES[plan.fixture.name].wideEdit,
                    onTry,
                    log: (line) => log(`${state.label}: ${line}`),
                },
            );
            const verdicts = await runner.run(
                plan.scenarios.map((name) => ({
                    scenario: scenarioNamed(name),
                    tries: plan.tries[name],
                    untilBandHits: name === "race-band" ? plan.untilBandHits : null,
                })),
            );
            return {
                facts: {
                    designIq: state.facts,
                    ours: { ...plan.ours, version: environment.ourVersion },
                    vscode: {
                        version: environment.vscodeVersion,
                        platform: `linux-${process.arch}`,
                    },
                    startedAt: startedAt.toISOString(),
                    durationMs: Date.now() - startedAt.getTime(),
                    detectors,
                    untilBandHits: plan.untilBandHits?.hits ?? null,
                    fixture: {
                        name: plan.fixture.name,
                        bytes: Buffer.byteLength(environment.fixtureText),
                        shapes: shapeIdsIn(environment.fixtureText).length,
                        generated: FIXTURE_PROFILES[plan.fixture.name].source.kind === "generated",
                    },
                },
                tally: tallyRun(verdicts),
            };
        } finally {
            await session.close().catch(() => undefined);
            await cp(session.logsDirectory, join(results, "vscode-logs"), {
                recursive: true,
            }).catch(() => undefined);
            peer.destroy();
        }
    } finally {
        await peerRelay.close();
        await relay.close();
    }
}

export async function run(planPath: string, importModule: ImportModule): Promise<number> {
    const plan = JSON.parse(await readFile(planPath, "utf8")) as ContainerRunPlan;
    const runRoot = await mkdtemp(join(tmpdir(), "real-chain-soak-"));
    const distDirectory = join(REPOSITORY_ROOT, "dist/apps/vscode-plugin");
    const ourExtension = await packExtension(distDirectory, runRoot);
    const { version: ourVersion } = JSON.parse(
        await readFile(join(distDirectory, "package.json"), "utf8"),
    ) as { version: string };
    const executablePath = await downloadVsCode(ourExtension, plan.vscodeVersion ?? undefined, log);
    const vscodeVersion =
        /(\d+\.\d+\.\d+)$/.exec(basename(dirname(executablePath)))?.[1] ?? "unknown";
    log(`VS Code ${vscodeVersion} at ${executablePath}; vs-code-bpmn-modeler ${ourVersion}`);
    const environment: Environment = {
        runRoot,
        ourExtension,
        ourVersion,
        executablePath,
        vscodeVersion,
        fixtureText: await readFile(plan.fixture.textPath, "utf8"),
    };
    const summaries: StateSummary[] = [];
    for (const state of plan.states) {
        summaries.push(await runState(plan, state, environment, importModule));
        await writeFile(
            join(plan.resultsDirectory, "summary.json"),
            JSON.stringify({ summaries }, null, 1),
        );
    }
    return 0;
}
