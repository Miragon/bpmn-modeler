// SPIKE #3144 (throwaway measurement code): a hidden retained BPMN page while a
// peer changes its file every 200 ms, with and without SPIKE_HIDDEN_PAGE=import.
// Writes one JSON line per measured window to
// test-results/vscode-smoke/spike-hidden-page/results.jsonl.
import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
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
const RESULTS = join(REPOSITORY_ROOT, "test-results/vscode-smoke/spike-hidden-page");
const RESULTS_FILE = join(RESULTS, "results.jsonl");

const seconds = (name: string, fallback: number) => Number(process.env[name] ?? fallback) * 1000;
const BASELINE_MS = seconds("SPIKE_BASE_S", 30);
const PEER_MS = seconds("SPIKE_PEER_S", 60);
const LONG_MS = seconds("SPIKE_LONG_S", 420);
const RUNS = Number(process.env.SPIKE_RUNS ?? 3);
const SIZES = (process.env.SPIKE_SIZES ?? "500,2000").split(",").map(Number) as (500 | 2000)[];
const LONG_SIZES = (process.env.SPIKE_LONG_SIZES ?? "500,2000")
    .split(",")
    .filter(Boolean)
    .map(Number) as (500 | 2000)[];
const SKIP_SHORT = process.env.SPIKE_SKIP_SHORT === "1";
const PEER_INTERVAL_MS = 200;
const PEER_ELEMENT_LABEL = 'name="Review item 0/2"';
const PEER_ELEMENT_ID = "user_0_2";
const VIEW_COLUMN_BESIDE = -2;

const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

type Env = "current" | "import";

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

async function prepareWorkspace(root: string, size: 500 | 2000): Promise<Workspace> {
    const directory = join(root, "workspace");
    await mkdir(directory, { recursive: true });
    const xml = generateLargeC7Model(largeModelPresets[size]).xml;
    if (!xml.includes(PEER_ELEMENT_LABEL)) throw new Error("the peer's label is missing");
    const fileA = join(directory, `a-${size}.bpmn`);
    const fileB = join(directory, "b-500.bpmn");
    const notes = join(directory, "notes.txt");
    await writeFile(fileA, xml.replace(PEER_ELEMENT_LABEL, 'name="PEER-0"'));
    await writeFile(fileB, generateLargeC7Model(largeModelPresets[500]).xml);
    await writeFile(notes, "A text file that hides the diagram behind its tab.\n");
    return { directory, fileA, fileB, notes };
}

async function launch(root: string, workspace: string, env: Env): Promise<VsCodeSession> {
    const run = inject("smokeRun");
    if (env === "import") process.env.SPIKE_HIDDEN_PAGE = "import";
    else delete process.env.SPIKE_HIDDEN_PAGE;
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
        delete process.env.SPIKE_HIDDEN_PAGE;
    }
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

/** `hiddenWindow`: the whole VS Code window is hidden (BrowserWindow.hide) for the long run, so Chromium sees every page hidden. */
async function measure(
    size: 500 | 2000,
    env: Env,
    runIndex: number,
    long: boolean,
    hiddenWindow = false,
): Promise<void> {
    const run = inject("smokeRun");
    const root = await mkdtemp(join(run.runRoot, "spike-"));
    const workspace = await prepareWorkspace(root, size);
    const session = await launch(root, workspace.directory, env);
    const result: Record<string, unknown> = {
        size,
        env,
        run: runIndex,
        long,
        hiddenWindow,
        startedAt: new Date().toISOString(),
    };
    try {
        const setup = await setUp(session, workspace);
        const { nameB, pageA, pageB } = setup;
        result.setup = {
            openAms: setup.openA,
            openBms: setup.openB,
            host: setup.host,
            hiddenStyle: setup.hiddenStyle,
        };
        const processesAtStart = await processSnapshot(session);
        result.processesAtStart = processesAtStart;
        const nameA = setup.nameA;
        result.frameProcesses = processesAtStart.frames
            .filter((frame) => [nameA, nameB].includes(frame.name) || frame.top)
            .map((frame) => ({ ...frame, role: frame.name === nameA ? "A" : frame.name === nameB ? "B" : "top" }));
        result.memoryAtStart = {
            pageA: (await readPageSpike(pageA)).memory,
            heap: await heapOf(session),
            webviewHeap: await heapOf(session, setup.nameB),
        };

        if (!long) {
            // (i) no peer: B scrolls.
            const baseStart = Date.now();
            await processSnapshot(session); // resets the CPU counters
            const wheels = await scrollUntil(session.page, nameB, baseStart + BASELINE_MS);
            const cpu = await processSnapshot(session);
            const probeB = await takeProbe(pageB);
            const probeA = await takeProbe(pageA);
            const probeTop = await takeProbe(session.page);
            const spikeA = await readPageSpike(pageA);
            result.baseline = {
                ms: Date.now() - baseStart,
                wheels,
                framesB: frameStats(probeB.frames),
                framesTop: frameStats(probeTop.frames),
                framesA: frameStats(probeA.frames),
                ticksA: probeA.ticks.length,
                longTasksB: stats(probeB.longTasks.map(({ duration }) => duration)),
                longTasksTop: stats(probeTop.longTasks.map(({ duration }) => duration)),
                importsA: importSummary(spikeA.imports, baseStart, []),
                cpu: cpu.metrics.map(({ pid, type, cpu: usage }) => ({ pid, type, cpu: usage })),
            };
        }

        // (ii) / (iii): the peer changes A every 200 ms.
        const host0 = await driverCall<{ renders: Record<string, Record<string, number>> }>(session, "spikeHost");
        const received0 = (await readPageSpike(pageA)).received.length;
        const messages0 = (await takeProbe(pageA)).messages;
        await takeProbe(pageB);
        await takeProbe(session.page);
        await processSnapshot(session);
        if (hiddenWindow) {
            await internals(session).mainProcess.app.evaluate(({ BrowserWindow }) => {
                BrowserWindow.getAllWindows()[0]?.hide();
            });
            await delay(1000);
            result.windowHidden = {
                top: await session.page.evaluate(() => document.visibilityState),
                a: (await readPageSpike(pageA)).visibilityState,
                visible: await internals(session).mainProcess.app.evaluate(({ BrowserWindow }) =>
                    BrowserWindow.getAllWindows()[0]?.isVisible(),
                ),
            };
        }
        const peerStart = Date.now();
        await driverCall(session, "startPeer", { path: workspace.fileA, intervalMs: PEER_INTERVAL_MS });
        const duration = long ? LONG_MS : PEER_MS;
        const minutes: Record<string, unknown>[] = [];
        let wheels = 0;
        let framesB: FrameSample[] = [];
        let framesTop: FrameSample[] = [];
        let framesA: FrameSample[] = [];
        let ticksA: number[] = [];
        let longTasksB: number[] = [];
        let longTasksTop: number[] = [];
        if (long) {
            // Minute by minute, B idle: the hidden page's import latency and timers over time.
            for (let minute = 0; minute * 60_000 < duration; minute++) {
                const minuteEnd = peerStart + Math.min(duration, (minute + 1) * 60_000);
                await delay(Math.max(0, minuteEnd - Date.now()));
                const probeA = await takeProbe(pageA);
                const probeB = await takeProbe(pageB);
                const cpu = await processSnapshot(session);
                const visibilityA = (await readPageSpike(pageA)).visibilityState;
                const visibilityTop = await session.page.evaluate(() => document.visibilityState);
                // Live JS heap of the webview renderer after a full GC: does it grow with the imports?
                const heap = (await heapOf(session, nameB)) as { afterGc?: { usedSize: number } };
                const tickGaps = probeA.ticks.slice(1).map((tick, index) => tick - probeA.ticks[index]);
                minutes.push({
                    minute: minute + 1,
                    ticksA: probeA.ticks.length,
                    tickGapA: stats(tickGaps),
                    visibilityA,
                    visibilityTop,
                    heapAfterGcMb: heap.afterGc ? Math.round(heap.afterGc.usedSize / 1e5) / 10 : undefined,
                    framesA: probeA.frames.length,
                    framesB: frameStats(probeB.frames),
                    longTasksB: stats(probeB.longTasks.map(({ duration: d }) => d)),
                    cpu: cpu.metrics
                        .filter(({ type }) => type === "Tab" || type === "Utility" || type === "GPU")
                        .map(({ pid, type, cpu: usage, workingSetKb }) => ({ pid, type, cpu: usage, workingSetKb })),
                });
            }
        } else {
            wheels = await scrollUntil(session.page, nameB, peerStart + duration);
            const probeB = await takeProbe(pageB);
            const probeTop = await takeProbe(session.page);
            const probeA = await takeProbe(pageA);
            framesB = probeB.frames;
            framesTop = probeTop.frames;
            framesA = probeA.frames;
            ticksA = probeA.ticks;
            longTasksB = probeB.longTasks.map(({ duration: d }) => d);
            longTasksTop = probeTop.longTasks.map(({ duration: d }) => d);
        }
        if (hiddenWindow) {
            await internals(session).mainProcess.app.evaluate(({ BrowserWindow }) => {
                BrowserWindow.getAllWindows()[0]?.show();
            });
            await delay(1000);
        }
        const cpuPeer = await processSnapshot(session);
        const peer = await driverCall<{ edits: PeerEdit[]; skipped: number; failed: number }>(
            session,
            "stopPeer",
        );
        const peerEnd = Date.now();
        const lastToken = peer.edits.at(-1)?.token;

        // Settle: wait for A to catch up, if it imports at all.
        const settleDeadline = Date.now() + 20_000;
        let settledAfter: number | undefined;
        while (Date.now() < settleDeadline) {
            const spike = await readPageSpike(pageA);
            const last = spike.imports.at(-1);
            if (last?.end !== undefined && last.token === lastToken) {
                settledAfter = last.end - peerEnd;
                break;
            }
            await delay(200);
        }
        if (settledAfter === undefined) await delay(2000);
        const spikeA = await readPageSpike(pageA);
        const host = await driverCall<{ renders: Record<string, Record<string, number>> }>(
            session,
            "spikeHost",
        );
        const docs = await session.documentTexts("file");
        const docA = docs.find((doc) => doc.path.endsWith(`a-${size}.bpmn`));
        const probeAEnd = await takeProbe(pageA);
        const editorA = Object.keys(host.renders).find((key) => key.endsWith(`a-${size}.bpmn`)) ?? "";
        const rendersA = host.renders[editorA] ?? {};
        const rendersA0 = host0.renders[editorA] ?? {};
        const diff = (key: string) => (rendersA[key] ?? 0) - (rendersA0[key] ?? 0);
        const receivedDuringPeer = spikeA.received.slice(received0);
        result.peer = {
            ms: peerEnd - peerStart,
            edits: peer.edits.length,
            skipped: peer.skipped,
            failed: peer.failed,
            lastToken,
            applyMs: stats(peer.edits.map(({ applyMs }) => applyMs)),
            wheels,
            framesB: long ? undefined : frameStats(framesB),
            framesTop: long ? undefined : frameStats(framesTop),
            framesA: long ? undefined : frameStats(framesA),
            ticksA: long ? undefined : ticksA.length,
            longTasksB: long ? undefined : stats(longTasksB),
            longTasksTop: long ? undefined : stats(longTasksTop),
            importsA: importSummary(spikeA.imports, peerStart, peer.edits),
            minutes: long ? minutes : undefined,
            cpu: cpuPeer.metrics.map(({ pid, type, cpu, workingSetKb }) => ({ pid, type, cpu, workingSetKb })),
        };
        if (long) {
            const perMinute = [];
            for (let minute = 0; minute * 60_000 < duration; minute++) {
                const from = peerStart + minute * 60_000;
                const to = from + 60_000;
                perMinute.push({
                    minute: minute + 1,
                    ...importSummary(
                        spikeA.imports.filter((entry) => entry.start >= from && entry.start < to),
                        from,
                        peer.edits,
                    ),
                });
            }
            result.importsPerMinute = perMinute;
        }
        // Item 3: what the core posted to A against what A took and processed.
        result.messages = {
            hostRendersDuringPeer: {
                sent: diff("sent"),
                owed: diff("owed"),
                unloaded: diff("unloaded"),
                undelivered: diff("undelivered"),
            },
            hostRendersTotal: rendersA,
            pageMessageEventsDuringPeer: Object.fromEntries(
                Object.entries(probeAEnd.messages).map(([kind, count]) => [kind, count - (messages0[kind] ?? 0)]),
            ),
            pageReceivedDuringPeer: receivedDuringPeer.length,
            pageReceiptsDuringPeer: receivedDuringPeer.reduce<Record<string, number>>((counts, { receipt }) => {
                counts[receipt] = (counts[receipt] ?? 0) + 1;
                return counts;
            }, {}),
            pageImportsDuringPeerAndSettle: spikeA.imports.filter((entry) => entry.start >= peerStart).length,
            settledAfterPeerMs: settledAfter,
            modelEqualsDocument: docA !== undefined && spikeA.lastContent === docA.text,
            lastImportToken: spikeA.imports.at(-1)?.token,
            documentToken: /"PEER-(\d+)"/.exec(docA?.text ?? "")?.[1],
            renderedLabel: spikeA.label,
            documentDirty: docA?.isDirty,
            visibilityStateA: spikeA.visibilityState,
            visibilityLogA: probeAEnd.visibility,
            documentChangesA: (await session.takeDocumentChanges(workspace.fileA)).length,
        };
        result.memoryAtEnd = {
            pageA: spikeA.memory,
            heap: await heapOf(session),
            webviewHeap: await heapOf(session, nameB),
            processes: (await processSnapshot(session)).metrics.map(({ pid, type, workingSetKb, peakKb }) => ({
                pid,
                type,
                workingSetKb,
                peakKb,
            })),
        };

        // Show A again: what the page still has to import once its tab is shown.
        const importsBeforeShow = spikeA.imports.length;
        const showStart = Date.now();
        await session.executeCommand("vscode.open", { $fileUri: workspace.fileA }, { preview: false, viewColumn: 1 });
        const showDeadline = Date.now() + 60_000;
        let shownCatchUp: Record<string, unknown> = { importsAfterShow: 0 };
        while (Date.now() < showDeadline) {
            const spike = await readPageSpike(pageA);
            const last = spike.imports.at(-1);
            if (spike.label === `PEER-${lastToken}` && last?.end !== undefined) {
                const after = spike.imports.slice(importsBeforeShow);
                shownCatchUp = {
                    importsAfterShow: after.length,
                    importMs: after.map((entry) => (entry.end ?? 0) - entry.start),
                    labelShownAfterMs: Date.now() - showStart,
                };
                break;
            }
            await delay(100);
        }
        result.shown = shownCatchUp;

        // What the page of A costs: the webview renderer with A open, after a GC, and once A is closed.
        const webviewPid = result.frameProcesses
            ? (result.frameProcesses as { role: string; pid: number }[]).find(({ role }) => role === "B")?.pid
            : undefined;
        const rendererKb = async () =>
            (await processSnapshot(session)).metrics.find(({ pid }) => pid === webviewPid)?.workingSetKb;
        const withA = { heap: await heapOf(session, nameB), rendererKb: await rendererKb() };
        // A is dirty: closing it through the API would ask to save, so it is reverted and closed as the active editor.
        const state = await driverCall<{ activeTab: string | null }>(session, "windowState");
        if (state.activeTab !== `a-${size}.bpmn`) throw new Error(`A is not active: ${state.activeTab}`);
        await session.executeCommand("workbench.action.revertAndCloseActiveEditor");
        await delay(3000);
        const withoutA = { heap: await heapOf(session, nameB), rendererKb: await rendererKb() };
        await delay(5000);
        const withoutALater = { heap: await heapOf(session, nameB), rendererKb: await rendererKb() };
        result.pageACost = { webviewPid, withA, withoutA, withoutALater };
        result.ok = true;
    } catch (error) {
        result.ok = false;
        result.error = String(error instanceof Error ? error.stack : error);
        await session
            .screenshot(join(RESULTS, `failure-${size}-${env}-${runIndex}${long ? "-long" : ""}.png`))
            .catch(() => undefined);
    } finally {
        result.endedAt = new Date().toISOString();
        await record(result);
        await session.close();
        await rm(root, { recursive: true, force: true }).catch(() => undefined);
    }
    expect(result.ok, String(result.error)).toBe(true);
}

describe("spike #3144: a hidden retained page while a peer changes its file", () => {
    if (!SKIP_SHORT) {
        for (let runIndex = 1; runIndex <= RUNS; runIndex++) {
            for (const size of SIZES) {
                const order: Env[] = runIndex % 2 === 1 ? ["current", "import"] : ["import", "current"];
                for (const env of order) {
                    it(`size ${size}, ${env}, run ${runIndex}`, () => measure(size, env, runIndex, false), 20 * 60_000);
                }
            }
        }
    }
    for (const mode of (process.env.SPIKE_LONG_MODES ?? "shown").split(",")) {
        for (const size of LONG_SIZES) {
            it(
                `size ${size}, import, long run, window ${mode}`,
                () => measure(size, "import", 1, true, mode === "hidden"),
                30 * 60_000,
            );
        }
    }
});
