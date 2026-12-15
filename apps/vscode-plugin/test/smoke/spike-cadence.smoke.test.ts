// SPIKE #3144 round 2 (throwaway measurement code): the hidden cadence at 500 and 2000 nodes, and the
// warm boot proxy. Conditions: current, import, cadence 2 s/4x, cadence 4 s/6x, post-only.
// Writes one JSON line per measured window to
// test-results/vscode-smoke/spike-cadence/results.jsonl.
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { FrameLocator, Page } from "playwright-core";
import { describe, expect, inject, it } from "vitest";

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../scripts/perf/largeBpmnModel.mjs";
import { diagramRendered } from "./support/modeler";
import { VsCodeSession } from "./vscodeSession";

const REPOSITORY_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const RESULTS = join(REPOSITORY_ROOT, "test-results/vscode-smoke/spike-cadence");
const RESULTS_FILE = join(RESULTS, "results.jsonl");

const seconds = (name: string, fallback: number) => Number(process.env[name] ?? fallback) * 1000;
const PEER_MS = seconds("SPIKE_PEER_S", 60);
const RUNS = Number(process.env.SPIKE_RUNS ?? 3);
type Size = 500 | 1000 | 2000;
const SIZES = (process.env.SPIKE_SIZES ?? "500,2000").split(",").map(Number) as Size[];
// e.g. "1000=import+cadence24": the conditions measured at a size, instead of all.
const SIZE_CONDITIONS = Object.fromEntries(
    (process.env.SPIKE_SIZE_CONDITIONS ?? "")
        .split(",")
        .filter(Boolean)
        .map((entry) => entry.split("="))
        .map(([size, list]) => [Number(size), list.split("+")]),
) as Record<number, Condition[]>;
const presetOf = (size: Size) =>
    (largeModelPresets as Record<number, { rows: number; perRow: number }>)[size] ?? { rows: size / 50, perRow: 50 };
const CONDITIONS = (process.env.SPIKE_CONDITIONS ?? "current,import,cadence24,cadence46,postonly")
    .split(",")
    .filter(Boolean) as Condition[];
const WARM_RUNS = Number(process.env.SPIKE_WARM_RUNS ?? 3);
const WARM_WINDOWS = Number(process.env.SPIKE_WARM_WINDOWS ?? 2);
const RUN_FROM = Number(process.env.SPIKE_RUN_FROM ?? 1);
const PEER_INTERVAL_MS = 200;
const PEER_ELEMENT_LABEL = 'name="Review item 0/2"';
const PEER_ELEMENT_ID = "user_0_2";
const VIEW_COLUMN_BESIDE = -2;

const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

type Condition = "current" | "import" | "cadence24" | "cadence46" | "postonly";

/** The environment each condition launches VS Code with: the page reads the cadence from the post. */
const CONDITION_ENV: Record<Condition, Record<string, string>> = {
    current: {},
    import: { SPIKE_HIDDEN_PAGE: "import" },
    cadence24: { SPIKE_HIDDEN_PAGE: "cadence", SPIKE_CADENCE_FLOOR_MS: "2000", SPIKE_CADENCE_FACTOR: "4" },
    cadence46: { SPIKE_HIDDEN_PAGE: "cadence", SPIKE_CADENCE_FLOOR_MS: "4000", SPIKE_CADENCE_FACTOR: "6" },
    postonly: { SPIKE_HIDDEN_PAGE: "post-only" },
};
const SPIKE_ENV_NAMES = ["SPIKE_HIDDEN_PAGE", "SPIKE_CADENCE_FLOOR_MS", "SPIKE_CADENCE_FACTOR"];

interface PeerEdit {
    token: number;
    at: number;
    applyMs: number;
}

interface SpikeImport {
    revision: number;
    start: number;
    end?: number;
    ok?: boolean;
    length: number;
    token: number | undefined;
    visibility: string;
}

interface Received {
    revision: number;
    receipt: string;
    at: number;
    hidden?: string;
}

interface FrameSample {
    at: number;
    delta: number;
}

interface WindowInternals {
    mainProcess: {
        app: {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            evaluate<R>(fn: (electron: any) => R | Promise<R>): Promise<R>;
        };
    };
    driver: { call(operation: string, payload?: unknown): Promise<unknown> };
}

function internals(session: VsCodeSession): WindowInternals {
    return session as unknown as WindowInternals;
}

function driverCall<T>(session: VsCodeSession, operation: string, payload?: unknown): Promise<T> {
    return internals(session).driver.call(operation, payload) as Promise<T>;
}

function stats(values: readonly number[]): Record<string, number> {
    if (values.length === 0) return { n: 0 };
    const sorted = [...values].sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
    const sum = sorted.reduce((a, b) => a + b, 0);
    return {
        n: sorted.length,
        mean: Math.round((sum / sorted.length) * 10) / 10,
        p50: Math.round(at(0.5) * 10) / 10,
        p95: Math.round(at(0.95) * 10) / 10,
        p99: Math.round(at(0.99) * 10) / 10,
        max: Math.round(sorted[sorted.length - 1] * 10) / 10,
    };
}

function frameStats(frames: readonly FrameSample[]): Record<string, number> {
    const deltas = frames.map(({ delta }) => delta);
    return {
        ...stats(deltas),
        over50: deltas.filter((delta) => delta > 50).length,
        over100: deltas.filter((delta) => delta > 100).length,
        over250: deltas.filter((delta) => delta > 250).length,
        totalMs: Math.round(deltas.reduce((a, b) => a + b, 0)),
        // Time spent in frames longer than 50 ms: how long the page looked stuck.
        stuckMs: Math.round(deltas.filter((delta) => delta > 50).reduce((a, b) => a + b, 0)),
    };
}

/** A page probe: rAF deltas, a 1 s interval's ticks, message events and visibility. */
async function installProbe(page: FrameLocator | Page): Promise<void> {
    const html = "evaluate" in page ? undefined : (page as FrameLocator).locator("html");
    const probe = () => {
        const w = window as unknown as { __probe?: unknown };
        if (w.__probe) return;
        const state = {
            frames: [] as { at: number; delta: number }[],
            ticks: [] as number[],
            messages: {} as Record<string, number>,
            visibility: [{ at: Date.now(), state: document.visibilityState }],
            longTasks: [] as { at: number; duration: number; name: string }[],
            recording: true,
        };
        w.__probe = state;
        let last = performance.now();
        const onFrame = (time: number) => {
            if (state.recording) state.frames.push({ at: Date.now(), delta: time - last });
            last = time;
            requestAnimationFrame(onFrame);
        };
        requestAnimationFrame(onFrame);
        setInterval(() => state.ticks.push(Date.now()), 1000);
        window.addEventListener("message", (event: MessageEvent) => {
            const data = event.data as { type?: unknown } | undefined;
            const kind =
                data && typeof data === "object" && typeof data.type === "string"
                    ? data.type
                    : typeof data;
            state.messages[kind] = (state.messages[kind] ?? 0) + 1;
        });
        document.addEventListener("visibilitychange", () =>
            state.visibility.push({ at: Date.now(), state: document.visibilityState }),
        );
        try {
            new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                    state.longTasks.push({
                        at: Math.round(performance.timeOrigin + entry.startTime),
                        duration: Math.round(entry.duration),
                        name: entry.name,
                    });
                }
            }).observe({ type: "longtask", buffered: false });
        } catch {
            // longtask is not observable here.
        }
    };
    if (html) await html.evaluate(probe);
    else await (page as Page).evaluate(probe);
}

interface ProbeState {
    frames: FrameSample[];
    ticks: number[];
    messages: Record<string, number>;
    visibility: { at: number; state: string }[];
    longTasks: { at: number; duration: number; name: string }[];
}

/** Takes the probe's samples since the last take; frames and ticks start over. */
async function takeProbe(page: FrameLocator | Page): Promise<ProbeState> {
    const take = () => {
        const state = (window as unknown as { __probe: ProbeState }).__probe;
        const taken = {
            frames: state.frames.splice(0),
            ticks: state.ticks.splice(0),
            messages: { ...state.messages },
            visibility: [...state.visibility],
            longTasks: state.longTasks.splice(0),
        };
        return taken;
    };
    if ("evaluate" in page) return (page as Page).evaluate(take);
    return (page as FrameLocator).locator("html").evaluate(take);
}

interface PageSpike {
    imports: SpikeImport[];
    received: Received[];
    lastContent: string | undefined;
    label: string | undefined;
    visibilityState: string;
    hasFocus: boolean;
    memory: { used: number; total: number } | undefined;
}

async function readPageSpike(page: FrameLocator): Promise<PageSpike> {
    return page.locator("html").evaluate((_, elementId) => {
        const g = globalThis as unknown as {
            __spike3144?: { imports: SpikeImport[]; lastContent?: string };
            __spike3144Received?: Received[];
        };
        const text = document.querySelector(
            `.djs-shape[data-element-id="${elementId}"] .djs-visual text`,
        );
        const memory = (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } })
            .memory;
        return {
            imports: g.__spike3144?.imports ?? [],
            received: g.__spike3144Received ?? [],
            lastContent: g.__spike3144?.lastContent,
            label: text
                ? [...text.querySelectorAll("tspan")].map((line) => line.textContent).join(" ")
                : undefined,
            visibilityState: document.visibilityState,
            hasFocus: document.hasFocus(),
            memory: memory ? { used: memory.usedJSHeapSize, total: memory.totalJSHeapSize } : undefined,
        };
    }, PEER_ELEMENT_ID);
}

interface ProcessSnapshot {
    metrics: {
        pid: number;
        type: string;
        name?: string;
        serviceName?: string;
        cpu: number;
        cpuSeconds?: number;
        workingSetKb: number;
        peakKb: number;
        privateKb?: number;
    }[];
    frames: { url: string; name: string; pid: number; top: boolean }[];
    versions: Record<string, string | undefined>;
}

function processSnapshot(session: VsCodeSession): Promise<ProcessSnapshot> {
    return internals(session).mainProcess.app.evaluate(({ app, webContents }) => ({
        metrics: app.getAppMetrics().map((metric: any) => ({
            pid: metric.pid,
            type: metric.type,
            name: metric.name,
            serviceName: metric.serviceName,
            cpu: metric.cpu.percentCPUUsage,
            cpuSeconds: metric.cpu.cumulativeCPUUsage,
            workingSetKb: metric.memory.workingSetSize,
            peakKb: metric.memory.peakWorkingSetSize,
            privateKb: metric.memory.privateBytes,
        })),
        frames: webContents.getAllWebContents().flatMap((contents: any) =>
            contents.mainFrame.framesInSubtree.map((frame: any) => ({
                url: frame.url.slice(0, 140),
                name: frame.name,
                pid: frame.osProcessId,
                top: frame === contents.mainFrame,
            })),
        ),
        versions: { ...process.versions },
    }));
}

/** The JS heap of the process that runs the webview frame `frameName` (all frames of a process share one isolate), or of the workbench. */
async function heapOf(session: VsCodeSession, frameName?: string): Promise<unknown> {
    try {
        const frame = frameName
            ? session.page.frames().find((candidate) => candidate.name() === frameName)
            : undefined;
        if (frameName && !frame) return { error: `no frame ${frameName}` };
        const cdp = await session.page.context().newCDPSession(frame ?? session.page);
        const before = await cdp.send("Runtime.getHeapUsage");
        await cdp.send("HeapProfiler.collectGarbage");
        const after = await cdp.send("Runtime.getHeapUsage");
        const metrics = await cdp.send("Performance.enable").then(() =>
            cdp.send("Performance.getMetrics"),
        );
        await cdp.detach();
        return {
            before,
            afterGc: after,
            metrics: Object.fromEntries(
                metrics.metrics
                    .filter(({ name }) =>
                        ["JSHeapUsedSize", "JSHeapTotalSize", "Nodes", "Documents", "Frames"].includes(
                            name,
                        ),
                    )
                    .map(({ name, value }) => [name, value]),
            ),
        };
    } catch (error) {
        return { error: String(error) };
    }
}

/** Scrolls B's canvas with the wheel, as a user does, until `until`. */
async function scrollUntil(page: Page, frameName: string, until: number): Promise<number> {
    const box = await page.locator(`iframe.webview[name="${frameName}"]`).boundingBox();
    if (!box) throw new Error("B has no box");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    let wheels = 0;
    while (Date.now() < until) {
        const direction = Math.floor(wheels / 25) % 2 === 0 ? 1 : -1;
        await page.mouse.wheel(0, direction * 60);
        wheels++;
        await delay(16);
    }
    return wheels;
}

async function waitForImports(page: FrameLocator, count: number, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const spike = await readPageSpike(page).catch(() => undefined);
        const done = spike?.imports.filter((entry) => entry.end !== undefined).length ?? 0;
        if (done >= count) return;
        await delay(200);
    }
    throw new Error(`fewer than ${count} imports within ${timeoutMs} ms`);
}

interface Workspace {
    directory: string;
    fileA: string;
    fileB: string;
    notes: string;
}

async function prepareWorkspace(root: string, size: Size): Promise<Workspace> {
    const directory = join(root, "workspace");
    await mkdir(directory, { recursive: true });
    const xml = generateLargeC7Model(presetOf(size)).xml;
    if (!xml.includes(PEER_ELEMENT_LABEL)) throw new Error("the peer's label is missing");
    const fileA = join(directory, `a-${size}.bpmn`);
    const fileB = join(directory, "b-500.bpmn");
    const notes = join(directory, "notes.txt");
    await writeFile(fileA, xml.replace(PEER_ELEMENT_LABEL, 'name="PEER-0"'));
    await writeFile(fileB, generateLargeC7Model(largeModelPresets[500]).xml);
    await writeFile(notes, "A text file that hides the diagram behind its tab.\n");
    return { directory, fileA, fileB, notes };
}
async function record(line: Record<string, unknown>): Promise<void> {
    await mkdir(RESULTS, { recursive: true });
    await appendFile(RESULTS_FILE, `${JSON.stringify(line)}\n`);
}
/** Sets up A hidden behind notes.txt in group 1 and B shown in group 2. */
async function setUp(session: VsCodeSession, workspace: Workspace) {
    const openStart = Date.now();
    await session.openInCustomEditor(workspace.fileA, diagramRendered);
    const nameA = await session.visibleWebviewName();
    const pageA = session.webviewNamed(nameA);
    await waitForImports(pageA, 1, 120_000);
    const openA = Date.now() - openStart;
    await session.openFile(workspace.notes);
    const openBStart = Date.now();
    await session.executeCommand(
        "vscode.open",
        { $fileUri: workspace.fileB },
        { preview: false, viewColumn: VIEW_COLUMN_BESIDE },
    );
    let nameB: string | undefined;
    const deadline = Date.now() + 120_000;
    while (!nameB && Date.now() < deadline) {
        for (const editor of await session.visibleEditors()) {
            if (editor.name !== nameA && (await diagramRendered(editor.page).catch(() => false))) {
                nameB = editor.name;
            }
        }
        await delay(200);
    }
    if (!nameB) throw new Error("B never rendered");
    const pageB = session.webviewNamed(nameB);
    await waitForImports(pageB, 1, 120_000);
    const openB = Date.now() - openBStart;
    const host = await driverCall<{ panels: unknown; version: string; env: string | null }>(
        session,
        "spikeHost",
    );
    const frameA = session.page.locator(`iframe.webview[name="${nameA}"]`);
    const hiddenStyle = await frameA.evaluate((element) => {
        const chain: string[] = [];
        let node: HTMLElement | null = element as HTMLElement;
        for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
            const style = getComputedStyle(node);
            chain.push(
                `${node.tagName.toLowerCase()}.${[...node.classList].join(".")} display=${style.display} visibility=${style.visibility} w=${node.offsetWidth}`,
            );
        }
        return chain;
    });
    await installProbe(pageA);
    await installProbe(pageB);
    await installProbe(session.page);
    // Let the opening settle before anything is measured.
    await delay(3000);
    await takeProbe(pageA);
    await takeProbe(pageB);
    await takeProbe(session.page);
    return { nameA, nameB, pageA, pageB, openA, openB, host, hiddenStyle };
}

function importSummary(imports: readonly SpikeImport[], since: number, edits: readonly PeerEdit[]) {
    const peerAt = new Map(edits.map((edit) => [edit.token, edit.at]));
    const window = imports.filter((entry) => entry.start >= since && entry.end !== undefined);
    const durations = window.map((entry) => (entry.end ?? 0) - entry.start);
    const latencies = window
        .filter((entry) => entry.token !== undefined && peerAt.has(entry.token))
        .map((entry) => (entry.end ?? 0) - (peerAt.get(entry.token ?? -1) ?? 0));
    const gaps = window.slice(1).map((entry, index) => entry.start - (window[index].end ?? 0));
    return {
        count: window.length,
        failed: window.filter((entry) => !entry.ok).length,
        durationMs: stats(durations),
        latencyMs: stats(latencies),
        gapBetweenImportsMs: stats(gaps),
        visibility: [...new Set(window.map((entry) => entry.visibility))],
    };
}

async function launch(root: string, workspace: string, condition: Condition): Promise<VsCodeSession> {
    const run = inject("smokeRun");
    for (const name of SPIKE_ENV_NAMES) delete process.env[name];
    Object.assign(process.env, CONDITION_ENV[condition]);
    try {
        return await VsCodeSession.launch({
            executablePath: run.executablePath,
            extensionPath: run.extensionPath,
            extensionId: run.extensionId,
            rootDirectory: root,
            workspaceDirectory: workspace,
            customEditors: { "*.bpmn": "bpmn-modeler.bpmn" },
            colorTheme: "Default Light+",
            timeoutMs: 60_000,
        });
    } finally {
        for (const name of SPIKE_ENV_NAMES) delete process.env[name];
    }
}

async function loadAverage(): Promise<number[]> {
    const text = await readFile("/proc/loadavg", "utf8").catch(() => "");
    return text.split(" ").slice(0, 3).map(Number);
}

const QUIET_LOAD = Number(process.env.SPIKE_QUIET_LOAD ?? 0);

/** Waits, up to 6 min, until the 1-min load average is below SPIKE_QUIET_LOAD; how long it waited. */
async function waitForQuiet(): Promise<number> {
    const start = Date.now();
    if (!QUIET_LOAD) return 0;
    while (Date.now() - start < 6 * 60_000 && (await loadAverage())[0] >= QUIET_LOAD) await delay(5000);
    return Date.now() - start;
}

const openInGroup1 = (session: VsCodeSession, file: string) =>
    session.executeCommand("vscode.open", { $fileUri: file }, { preview: false, viewColumn: 1 });

/** Polls until A has finished an import that carries `token` or a later one; the end time of that import. */
async function waitForToken(page: FrameLocator, token: number, timeoutMs: number): Promise<number | undefined> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const spike = await readPageSpike(page).catch(() => undefined);
        const done = spike?.imports.find(
            (entry) => entry.end !== undefined && entry.ok && (entry.token ?? -1) >= token,
        );
        if (done?.end !== undefined) return done.end;
        await delay(100);
    }
    return undefined;
}

/** Time from `at` until A holds the document as of `at`: 0 when an import of that token ended before. */
function timeToCurrent(imports: readonly SpikeImport[], edits: readonly PeerEdit[], at: number, fallbackToken?: number) {
    const target = [...edits].filter((edit) => edit.at <= at).at(-1)?.token ?? fallbackToken;
    if (target === undefined) return { target: undefined };
    const done = imports.filter((entry) => entry.end !== undefined && entry.ok && (entry.token ?? -1) >= target);
    const first = done.sort((a, b) => (a.end ?? 0) - (b.end ?? 0))[0];
    const after = imports.filter((entry) => (entry.end ?? Infinity) > at && first && entry.start <= (first.end ?? 0));
    return {
        target,
        ms: first ? Math.max(0, (first.end ?? 0) - at) : undefined,
        imports: after.length,
        importMs: after.map((entry) => (entry.end ?? 0) - entry.start),
        inFlightAtShow: imports.some((entry) => entry.start <= at && (entry.end ?? Infinity) > at),
    };
}

const compactEdits = (edits: readonly PeerEdit[]) => edits.map(({ token, at }) => [token, at]);

async function measureCadence(size: Size, condition: Condition, runIndex: number): Promise<void> {
    const run = inject("smokeRun");
    const root = await mkdtemp(join(run.runRoot, "spike-"));
    const workspace = await prepareWorkspace(root, size);
    const waitedForQuietMs = await waitForQuiet();
    const result: Record<string, unknown> = {
        kind: "cadence",
        waitedForQuietMs,
        size,
        condition,
        run: runIndex,
        startedAt: new Date().toISOString(),
        loadBefore: await loadAverage(),
    };
    const session = await launch(root, workspace.directory, condition);
    try {
        const setup = await setUp(session, workspace);
        const { nameA, nameB, pageA, pageB } = setup;
        result.setup = { openAms: setup.openA, openBms: setup.openB, host: setup.host };
        const processesAtStart = await processSnapshot(session);
        const frames = processesAtStart.frames.filter((frame) => [nameA, nameB].includes(frame.name));
        const webviewPid = frames.find((frame) => frame.name === nameB)?.pid;
        result.frameProcesses = frames.map((frame) => ({ role: frame.name === nameA ? "A" : "B", pid: frame.pid }));
        result.versions = {
            electron: processesAtStart.versions.electron,
            chrome: processesAtStart.versions.chrome,
            vscode: (setup.host as { version?: string }).version,
        };

        // Phase 1: the peer changes hidden A every 200 ms for PEER_MS while B scrolls.
        const host0 = await driverCall<{ renders: Record<string, Record<string, number>> }>(session, "spikeHost");
        const received0 = (await readPageSpike(pageA)).received.length;
        await takeProbe(pageA);
        await takeProbe(pageB);
        await takeProbe(session.page);
        result.loadPhase1Start = await loadAverage();
        await processSnapshot(session); // resets the CPU counters
        const peerStart = Date.now();
        await driverCall(session, "startPeer", { path: workspace.fileA, intervalMs: PEER_INTERVAL_MS });
        const wheels = await scrollUntil(session.page, nameB, peerStart + PEER_MS);
        const probeB = await takeProbe(pageB);
        const probeTop = await takeProbe(session.page);
        await takeProbe(pageA);
        const cpu = await processSnapshot(session);
        const peer1 = await driverCall<{ edits: PeerEdit[]; skipped: number; failed: number }>(session, "stopPeer");
        const stopAt = Date.now();
        result.loadPhase1End = await loadAverage();
        const lastToken1 = peer1.edits.at(-1)?.token ?? 0;
        const lastEditAt1 = peer1.edits.at(-1)?.at ?? stopAt;
        const atStop = await readPageSpike(pageA);
        const doneAtStop = atStop.imports.filter((entry) => entry.end !== undefined && entry.end <= lastEditAt1);
        const importedAtStop = doneAtStop.at(-1)?.token ?? 0;
        const importedEditAt = peer1.edits.find((edit) => edit.token === importedAtStop)?.at;
        const canCatchUp = condition === "import" || condition === "cadence24" || condition === "cadence46";
        const currentEnd = await waitForToken(pageA, lastToken1, canCatchUp ? 30_000 : 3000);
        const webviewCpu = cpu.metrics.find(({ pid }) => pid === webviewPid);
        result.phase1 = {
            ms: stopAt - peerStart,
            peerStart,
            edits: peer1.edits.length,
            skipped: peer1.skipped,
            failed: peer1.failed,
            lastToken: lastToken1,
            lastEditAt: lastEditAt1,
            wheels,
            framesB: probeB.frames.map(({ at, delta }) => [at, Math.round(delta * 10) / 10]),
            framesBStats: frameStats(probeB.frames),
            framesTopStats: frameStats(probeTop.frames),
            webviewCpuPercent: webviewCpu?.cpu,
            webviewWorkingSetKb: webviewCpu?.workingSetKb,
            webviewPeakKb: webviewCpu?.peakKb,
            extensionHostCpu: cpu.metrics
                .filter(({ type, name, serviceName }) => type === "Utility" && /extension/i.test(`${name} ${serviceName}`))
                .map(({ cpu: usage }) => usage),
            lagAtStop: {
                edits: lastToken1 - importedAtStop,
                // A shows the document as it was this long before the last edit.
                ms: importedEditAt !== undefined ? lastEditAt1 - importedEditAt : undefined,
                importRunningAtStop: atStop.imports.some((entry) => entry.start <= lastEditAt1 && (entry.end ?? Infinity) > lastEditAt1),
            },
            currentAfterStopMs: currentEnd !== undefined ? currentEnd - lastEditAt1 : undefined,
        };

        // Show A once the stream stopped (and, where it can, A caught up while hidden).
        const show1 = Date.now();
        await openInGroup1(session, workspace.fileA);
        const shown1End = await waitForToken(pageA, lastToken1, 30_000);
        await delay(1500);
        result.showAfterSettle = { at: show1, ms: shown1End !== undefined ? Math.max(0, shown1End - show1) : undefined };
        await openInGroup1(session, workspace.notes);
        await delay(2000);

        // Phase 2: the stream runs again; show A while it runs, hide it, stop the stream, show A at once.
        await driverCall(session, "startPeer", { path: workspace.fileA, intervalMs: PEER_INTERVAL_MS });
        await delay(12_000);
        const show2 = Date.now();
        await openInGroup1(session, workspace.fileA);
        await delay(6000);
        await openInGroup1(session, workspace.notes);
        await delay(10_000);
        const peer2 = await driverCall<{ edits: PeerEdit[]; skipped: number; failed: number }>(session, "stopPeer");
        const lastToken2 = peer2.edits.at(-1)?.token ?? 0;
        const show3 = Date.now();
        await openInGroup1(session, workspace.fileA);
        const shown3End = await waitForToken(pageA, lastToken2, 30_000);
        await delay(1000);
        const spikeA = await readPageSpike(pageA);
        result.loadAfter = await loadAverage();
        result.showWhileRunning = { at: show2, ...timeToCurrent(spikeA.imports, peer2.edits, show2) };
        result.showRightAfterStop = {
            at: show3,
            sinceLastEditMs: show3 - (peer2.edits.at(-1)?.at ?? show3),
            ...timeToCurrent(spikeA.imports, peer2.edits, show3, lastToken2),
            polledMs: shown3End !== undefined ? Math.max(0, shown3End - show3) : undefined,
        };
        const host = await driverCall<{ renders: Record<string, Record<string, number>> }>(session, "spikeHost");
        const editorA = Object.keys(host.renders).find((key) => key.endsWith(`a-${size}.bpmn`)) ?? "";
        const docs = await session.documentTexts("file");
        const docA = docs.find((doc) => doc.path.endsWith(`a-${size}.bpmn`));
        result.messages = {
            rendersBefore: host0.renders[editorA] ?? {},
            rendersAfter: host.renders[editorA] ?? {},
            received: spikeA.received.slice(received0).map(({ at, revision, receipt, hidden }) => [at, revision, receipt, hidden ?? null]),
            modelEqualsDocument: docA !== undefined && spikeA.lastContent === docA.text,
            renderedLabel: spikeA.label,
            documentToken: /"PEER-(\d+)"/.exec(docA?.text ?? "")?.[1],
        };
        result.importsA = spikeA.imports.map(({ start, end, token, ok, revision }) => [start, end ?? null, token ?? null, ok ?? null, revision]);
        result.edits2 = compactEdits(peer2.edits);
        result.edits1 = compactEdits(peer1.edits);
        result.ok = true;
    } catch (error) {
        result.ok = false;
        result.error = String(error instanceof Error ? error.stack : error);
    } finally {
        result.endedAt = new Date().toISOString();
        await record(result);
        await session.close();
        await rm(root, { recursive: true, force: true }).catch(() => undefined);
    }
    expect(result.ok, String(result.error)).toBe(true);
}

/** Option B's boot on show, by proxy: a second diagram opened in a window whose BPMN renderer already runs. */
async function measureWarmBoot(windowIndex: number): Promise<void> {
    const run = inject("smokeRun");
    const root = await mkdtemp(join(run.runRoot, "spike-warm-"));
    const directory = join(root, "workspace");
    await mkdir(directory, { recursive: true });
    const fileB = join(directory, "b-500.bpmn");
    await writeFile(fileB, generateLargeC7Model(largeModelPresets[500]).xml);
    const xml = {
        500: generateLargeC7Model(largeModelPresets[500]).xml,
        2000: generateLargeC7Model(largeModelPresets[2000]).xml,
    };
    const result: Record<string, unknown> = {
        kind: "warm",
        window: windowIndex,
        startedAt: new Date().toISOString(),
        loadBefore: await loadAverage(),
    };
    const trials: Record<string, unknown>[] = [];
    result.trials = trials;
    const session = await launch(root, directory, "current");
    try {
        const openBStart = Date.now();
        await session.openInCustomEditor(fileB, diagramRendered);
        const nameB = await session.visibleWebviewName();
        await waitForImports(session.webviewNamed(nameB), 1, 120_000);
        result.coldOpenBms = Date.now() - openBStart;
        await delay(3000);
        for (let trial = 1; trial <= WARM_RUNS; trial++) {
            const order: (500 | 2000)[] = (trial + windowIndex) % 2 === 0 ? [500, 2000] : [2000, 500];
            for (const size of order) {
                const file = join(directory, `warm-${size}-${trial}.bpmn`);
                await writeFile(file, xml[size]);
                const load = await loadAverage();
                const start = Date.now();
                await openInGroup1(session, file);
                let name: string | undefined;
                let entry: SpikeImport | undefined;
                const deadline = Date.now() + 120_000;
                while (Date.now() < deadline && entry?.end === undefined) {
                    if (!name) {
                        for (const editor of await session.visibleEditors()) {
                            if (editor.name !== nameB) name = editor.name;
                        }
                    }
                    if (name) entry = (await readPageSpike(session.webviewNamed(name)).catch(() => undefined))?.imports[0];
                    await delay(50);
                }
                if (entry?.end === undefined) throw new Error(`warm open of ${size} never imported`);
                trials.push({
                    trial,
                    size,
                    load,
                    untilImportStartMs: entry.start - start,
                    importMs: entry.end - entry.start,
                    untilFirstImportEndMs: entry.end - start,
                });
                await delay(1500);
                await session.executeCommand("workbench.action.closeActiveEditor");
                await delay(2500);
            }
        }
        result.loadAfter = await loadAverage();
        result.ok = true;
    } catch (error) {
        result.ok = false;
        result.error = String(error instanceof Error ? error.stack : error);
    } finally {
        result.endedAt = new Date().toISOString();
        await record(result);
        await session.close();
        await rm(root, { recursive: true, force: true }).catch(() => undefined);
    }
    expect(result.ok, String(result.error)).toBe(true);
}

describe("spike #3144 round 2: the hidden cadence and the warm boot proxy", () => {
    for (let windowIndex = 1; windowIndex <= WARM_WINDOWS; windowIndex++) {
        if (windowIndex === 1) it(`warm boot, window ${windowIndex}`, () => measureWarmBoot(windowIndex), 20 * 60_000);
    }
    for (let runIndex = RUN_FROM; runIndex < RUN_FROM + RUNS; runIndex++) {
        for (const size of SIZES) {
            // Rotate the order per run, so no condition always comes first or last.
            const shift = (runIndex - 1 + (size === 2000 ? 2 : 0)) % CONDITIONS.length;
            const conditions = SIZE_CONDITIONS[size] ?? CONDITIONS;
            const order = [...conditions.slice(shift % conditions.length), ...conditions.slice(0, shift % conditions.length)];
            for (const condition of order) {
                it(`size ${size}, ${condition}, run ${runIndex}`, () => measureCadence(size, condition, runIndex), 20 * 60_000);
            }
        }
    }
    for (let windowIndex = 2; windowIndex <= WARM_WINDOWS; windowIndex++) {
        it(`warm boot, window ${windowIndex}`, () => measureWarmBoot(windowIndex), 20 * 60_000);
    }
});
