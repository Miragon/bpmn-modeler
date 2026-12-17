import type { CrossingEditMerge, CrossingEditSides, Hunk } from "@miragon/bpmn-modeler-shared";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { EmulatedExtensionHost } from "../testing/emulatedExtensionHost";
import type { HostDocument } from "../testing/hostDocument";
import {
    edgesTouchTheirShapes,
    isWellFormed,
    labelsNearTheirShapes,
    misplacedElements,
} from "../testing/mergedModel";
import { churnOutsideMergedElements, propertyOutcomes } from "../testing/propertyOutcomes";
import type { WebviewUnderTest } from "../testing/webviewUnderTest";

/**
 * How often a live-sync peer's write crosses a local edit and loses it, and
 * whether a three-way line merge would have kept the lost edit. It runs the
 * real webview against the emulated extension host in real time, with
 * simulated peers, 20 ms latency each way and designIQ's saves, so it is
 * skipped unless VITE_PEER_SIM=1 and needs an otherwise idle machine: a busy
 * one delays the timers and changes the crossings. From the repository root:
 *
 *   VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^small-n4-P3s-ours$' VITE_PEER_SIM_SEEDS=1 \
 *     corepack yarn vitest run --project bpmn-webview-browser --silent=false \
 *     apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts
 *
 * - VITE_PEER_SIM_ONLY: a regex on the configuration names,
 *   `<model>-n<people>-P<seconds between a peer's writes>s-<peer serializer>`;
 *   all of them when unset. The baseline is
 *   '^(small|medium500|large2000)-n[24]-P(3|10)s-ours$'. '^pairs$' runs the
 *   timing-free pairs of edits instead and logs one `PEER_PAIRS_RESULT` per
 *   model: a move, rename, append, flow label, bend point, first extension
 *   element, documentation, `camunda:jobPriority`, external label move or
 *   added `camunda:property` on each element it applies to, merged with every
 *   other by each strategy and each page strategy. The six kinds before
 *   documentation on the small model took 19 s; `legacyTotals` holds them.
 * - VITE_PEER_SIM_PAIR_MODELS: the pairs' models, `small,gateway,lanes` by
 *   default.
 * - VITE_PEER_SIM_PAIRS_HOST_MERGE: `1` has the pairs' host merge a page sync
 *   that crossed a page strategy's `receiveFromHost`; it drops it otherwise.
 *   A page strategy may set its own host mode (`pageReplayBehindLineMerge`).
 * - VITE_PEER_SIM_PAGE_STRATEGIES: a regex on the page strategies' names; all
 *   of them when unset.
 * - VITE_PEER_SIM_CORE_MERGE: `1` has a merging host run the core's own
 *   `CrossingEditMerge` and BPMN gate (async) instead of the emulator's
 *   stand-in, in the timed runs too.
 * - VITE_PEER_SIM_REPLAY_ON_REFUSAL: `1` has the timed runs' page wait for
 *   the host's verdict on its syncs before it imports, and replay only after
 *   a refusal (`replayOnRefusal`); the kernel replays at every import otherwise.
 * - VITE_PEER_SIM_SEEDS: the seeds, `1,2,3,4,5` by default; each one run per
 *   configuration.
 * - VITE_PEER_SIM_DURATION_MS: how long each run edits, 60000 by default; a
 *   local edit comes every 3 s on average.
 * - VITE_PEER_SIM_MERGE: `0` has the host drop a write made against a replaced
 *   revision, as before the host merged it and as IntelliJ still does. When
 *   the host merges, only the writes it dropped are merged offline.
 *
 * The offline merge strategies are designIQ's line merges (`lineMerge`,
 * `webCanvas`, `liveHost`) and ours (`ourHost`: `mergeCrossingEdit` and the
 * emulator's stand-in for the host's gate; `ourHostUngated`: before the gate).
 * A strategy may answer a promise. The pairs also run page
 * strategies (`PAGE_STRATEGIES`), which make the merged text on the live
 * webview; `pageRecipe` makes the local edit again on the peer's text.
 *
 * Line presence (`both=`, a marker in the final text) does not show where an
 * edit landed. `misplacedElements` does: a pair's `placed=` and `totals`, a
 * run's `mergedWrites` for each text the host merged. It does not flag a
 * doubled child that holds no elements, such as two `zeebe:taskDefinition`. A run's `misplaced`
 * counts kept local edits whose marker is not in their element's name. A run
 * only renames, so it cannot make the append-and-label shape the pairs find.
 *
 * Each run logs one `PEER_SIM_RESULT {json}` line. `longestTaskPerCrossingMs`
 * is the longest page task (Chromium reports them from 50 ms, else 0) from a
 * crossing text's receipt to the page's next written sync; a crossing is an
 * import that wiped a local edit. Its `usedJSHeapSizeMB` is
 * stale and bucketed unless Chromium starts with --enable-precise-memory-info,
 * which the command above does not set. A run takes its duration
 * plus the boots and an import check per merged text: one 60 s run on the
 * small model took 66 s, a 20 s run on the 2000-node model 29 s (measured on
 * a loaded machine). 600 local edits, about 30 runs of 60 s, take about
 * 33 minutes per configuration.
 */

const SIM_ENABLED = import.meta.env.VITE_PEER_SIM === "1";
const DURATION_MS = Number(import.meta.env.VITE_PEER_SIM_DURATION_MS ?? 60_000);
const SEEDS = String(import.meta.env.VITE_PEER_SIM_SEEDS ?? "1,2,3,4,5")
    .split(",")
    .map(Number);
const ONLY = new RegExp(String(import.meta.env.VITE_PEER_SIM_ONLY ?? ""));
const HOST_MERGES = import.meta.env.VITE_PEER_SIM_MERGE !== "0";
// Only a page strategy's receiveFromHost writes at a replaced revision; the edits never do.
const PAIRS_HOST_CROSSING_EDITS =
    import.meta.env.VITE_PEER_SIM_PAIRS_HOST_MERGE === "1" ? "merge" : "drop";
const PAGE_STRATEGY_FILTER = new RegExp(
    String(import.meta.env.VITE_PEER_SIM_PAGE_STRATEGIES ?? ""),
);
const CORE_MERGE = import.meta.env.VITE_PEER_SIM_CORE_MERGE === "1";
const REPLAY_ON_REFUSAL = import.meta.env.VITE_PEER_SIM_REPLAY_ON_REFUSAL === "1";
const PAIR_MODEL_NAMES = String(
    import.meta.env.VITE_PEER_SIM_PAIR_MODELS ?? "small,gateway,lanes",
).split(",");

// VS Code's webview postMessage hop to the extension host and back is a few
// ms on an idle machine; 20 ms each way is a conservative stand-in.
const LATENCY = { hostToWebviewMs: 20, webviewToHostMs: 20 };
const LOCAL_MEAN_MS = 3000;
// A sync leaves with its edit, a throttled import waits an import plus 300 ms at most, and
// designIQ saves 300 ms after a change.
const SETTLE_MS = 2500;

// Every model but medium500raw opens as our webview writes it; medium500raw
// opens the generator's text, whose Camunda attribute order our first export rewrites.
type ModelName = "small" | "medium500" | "medium500raw" | "large2000";
type PeerSerializer = "ours" | "foreign";

interface SimConfig {
    readonly name: string;
    readonly model: ModelName;
    readonly people: number;
    readonly peerMeanMs: number;
    readonly serializer: PeerSerializer;
}

function config(
    model: ModelName,
    people: number,
    peerMeanMs: number,
    serializer: PeerSerializer,
): SimConfig {
    return {
        name: `${model}-n${people}-P${peerMeanMs / 1000}s-${serializer}`,
        model,
        people,
        peerMeanMs,
        serializer,
    };
}

function everyCrowd(model: ModelName, serializer: PeerSerializer): SimConfig[] {
    return [2, 4].flatMap((people) =>
        [3000, 10_000].map((peerMeanMs) => config(model, people, peerMeanMs, serializer)),
    );
}

const CONFIGS: SimConfig[] = [
    ...everyCrowd("small", "ours"),
    ...everyCrowd("medium500", "ours"),
    ...everyCrowd("large2000", "ours"),
    ...everyCrowd("small", "foreign"),
    config("medium500raw", 4, 3000, "ours"),
    config("medium500raw", 4, 3000, "foreign"),
].filter((candidate) => ONLY.test(candidate.name));

// A large model takes seconds to draw; the small one boots within the harness's default.
function readyTimeoutFor(model: ModelName): number | undefined {
    return model === "small" ? undefined : 60_000;
}

const DERIVE_ROUTES = { deriveRoutes: true } as const;
const WAY4_SCOPED = { deriveRoutes: true, elementKeyed: true } as const;

// Loaded only once a simulation runs, so a skipped file loads no webview and no generator.
async function loadSimulation() {
    const [
        shared,
        fixture,
        pairModels,
        lineMerge,
        gate,
        peerEdits,
        syncTiming,
        webviewUnderTest,
        composition,
        coreMerge,
    ] = await Promise.all([
        import("@miragon/bpmn-modeler-shared"),
        import("../__fixtures__/c7-order-process"),
        import("../__fixtures__/pairModels"),
        import("../testing/lineMerge"),
        import("../testing/mergedTextGate"),
        import("../testing/peerEdits"),
        import("../testing/syncTiming"),
        import("../testing/webviewUnderTest"),
        import("./bootstrap"),
        import("../testing/coreCrossingEditMerge"),
    ]);
    return {
        lineChanges: shared.lineChanges,
        patchText: shared.patchText,
        mergeStrategies: {
            // designIQ's mergeLines alone, closing line breaks apart: what a host merge would run
            lineMerge: shared.mergeTextsByLine,
            // model-sync.ts mergedEdit: line merge, then the located region
            webCanvas: lineMerge.mergedEdit,
            // text-diff.ts mergeTexts: sameOnce + edgesClash
            liveHost: lineMerge.mergeTexts,
            // mergeCrossingEdit and the gate: what VS Code and the standalone app run
            ourHost: crossingStrategy((sides) => {
                const merge = shared.mergeCrossingEdit(sides);
                if (merge.kind !== "merged") return merge;
                return gate.admitMergedBpmn(merge, sides) === "admitted"
                    ? merge
                    : { kind: "sameLines" };
            }),
            // Spike #3037: ourHost before #3147 and #3148, the line merge without its gate
            ourHostUngated: crossingStrategy(shared.mergeCrossingEdit),
            // Spike #3037 E3c: ourHost with the route of a flow both sides re-drew after a move derived
            ourHostDerivedRoute: crossingStrategy((sides) => {
                const merge = shared.mergeCrossingEdit(sides, DERIVE_ROUTES);
                if (merge.kind !== "merged") return merge;
                return gate.admitMergedBpmn(merge, sides) === "admitted"
                    ? merge
                    : { kind: "sameLines" };
            }),
            // Spike #3037 E2, Way 4 "scoped": E3c's merge, and the element-keyed merge where its line merge refuses
            way4Scoped: crossingStrategy((sides) => {
                const merge = shared.mergeCrossingEdit(sides, WAY4_SCOPED);
                if (merge.kind !== "merged") return merge;
                return gate.admitMergedBpmn(merge, sides) === "admitted"
                    ? merge
                    : { kind: "sameLines" };
            }),
        } satisfies Record<string, MergeStrategy>,
        admitMerged: gate.admitMergedBpmn,
        coreCrossingEditMergeOf: coreMerge.coreCrossingEditMergeOf,
        coreCrossingEditMergeDerivedRouteOf: (document: HostDocument) =>
            coreMerge.coreCrossingEditMergeOf(document, DERIVE_ROUTES),
        smallModelXml: fixture.C7_ORDER_PROCESS_XML,
        pairModels: {
            small: fixture.C7_ORDER_PROCESS_XML,
            gateway: pairModels.GATEWAY_DETAILED_PAIRS_XML,
            lanes: pairModels.LANES_PAIRS_XML,
        } satisfies Record<string, string>,
        foreignSerialization: peerEdits.foreignSerialization,
        nameIn: peerEdits.nameIn,
        renameElement: peerEdits.renameElement,
        pause: syncTiming.pause,
        WebviewUnderTest: webviewUnderTest.WebviewUnderTest,
        bootstrap: composition.bootstrap,
    };
}

/** Hunks onto `current` that merge `next`'s change; `[]` already merged, `undefined` refused. */
type MergeStrategy = (
    base: string,
    current: string,
    next: string,
) => Hunk[] | undefined | Promise<Hunk[] | undefined>;

/** A host-side merge of a crossing edit as a strategy: `theirs` is `current`, `ours` is `next`. */
function crossingStrategy(
    merge: (sides: CrossingEditSides) => CrossingEditMerge | Promise<CrossingEditMerge>,
): MergeStrategy {
    return async (base, current, next) => {
        const merged = await merge({ base, ours: next, theirs: current });
        if (merged.kind === "alreadyMerged") return [];
        return merged.kind === "merged"
            ? [{ at: 0, deleteCount: current.length, insert: merged.text }]
            : undefined;
    };
}
type MergeStrategyName = keyof Awaited<ReturnType<typeof loadSimulation>>["mergeStrategies"];

let sim: Awaited<ReturnType<typeof loadSimulation>>;

async function sourceXmlOf(model: ModelName): Promise<string> {
    if (model === "small") return sim.smallModelXml;
    const { generateLargeC7Model, largeModelPresets } =
        await import("../../../../scripts/perf/largeBpmnModel.mjs");
    return generateLargeC7Model(largeModelPresets[model === "large2000" ? 2000 : 500]).xml;
}

interface NamedElement {
    readonly id: string;
    readonly type: string;
    readonly businessObject?: { name?: string; $instanceOf?(type: string): boolean };
}

interface LabelModeling {
    updateLabel(element: NamedElement, label: string): void;
}

interface XmlSaver {
    saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
}

interface LocalEdit {
    readonly n: number;
    readonly marker: string;
    readonly elementId: string;
    readonly plannedAt: number;
    madeAt?: number;
    skipped?: string;
    wipedByImport?: number;
}

interface PeerWrite {
    readonly peer: number;
    readonly k: number;
    readonly marker: string;
    readonly elementId: string;
    readonly plannedAt: number;
    at?: number;
    revision?: number;
    retries: number;
}

interface FileReceipt {
    readonly at: number;
    readonly revision: number;
}

interface ImportRecord {
    readonly startedAt: number;
    readonly revision: number;
    readonly receiptAt: number | undefined;
    readonly wiped: number[];
    readonly base: string | undefined;
    readonly baseRevision: number;
    readonly incoming: string;
    readonly ours: Promise<string> | undefined;
    doneAt?: number;
    error?: string;
}

interface MergeAttempt {
    readonly clean: boolean;
    readonly wellFormed?: boolean;
    readonly bothChanges?: boolean;
    readonly merged?: string;
    imports?: boolean;
    importNote?: string;
}

interface MergeCase {
    readonly source: "crossing" | "droppedSync" | "droppedFlush";
    readonly localMarkers: string[];
    readonly peerMarkers: string[];
    readonly sameElement: boolean;
    readonly oursNonMarkerLines: number;
    readonly theirsNonMarkerLines: number;
    readonly attempts: Record<MergeStrategyName, MergeAttempt>;
    readonly note?: string;
}

function mulberry32(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function exponentialTimes(random: () => number, meanMs: number, durationMs: number): number[] {
    const times: number[] = [];
    let t = 0;
    for (;;) {
        t += -meanMs * Math.log(1 - random());
        if (t >= durationMs) return times;
        times.push(t);
    }
}

function pick<T>(random: () => number, items: readonly T[]): T {
    return items[Math.floor(random() * items.length)];
}

function markersIn(text: string, prefix: "L" | "P"): string[] {
    return [...text.matchAll(new RegExp(`\\[${prefix}\\d+(?:\\.\\d+)?\\]`, "g"))].map(
        (match) => match[0],
    );
}

/**
 * Changed lines between two texts outside the runs that carry one of
 * `markers`; past the line diff's bound, a negative count of the lines of
 * `after` that `before` lacks.
 */
function churnLines(before: string, after: string, markers: readonly string[]): number {
    const changes = sim.lineChanges(before, after);
    if (!changes) {
        const remaining = new Map<string, number>();
        for (const line of before.split("\n")) remaining.set(line, (remaining.get(line) ?? 0) + 1);
        let missing = 0;
        for (const line of after.split("\n")) {
            const count = remaining.get(line) ?? 0;
            if (count > 0) remaining.set(line, count - 1);
            else missing++;
        }
        return -missing;
    }
    return changes
        .filter((change) => !change.added.some((line) => markers.some((m) => line.includes(m))))
        .reduce((sum, change) => sum + Math.max(change.removed.length, change.added.length), 0);
}

function stats(values: readonly number[]): Record<string, number> | undefined {
    if (values.length === 0) return undefined;
    const sorted = [...values].sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
    const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
    return {
        count: sorted.length,
        mean: Math.round(mean),
        p50: Math.round(at(0.5)),
        p90: Math.round(at(0.9)),
        min: Math.round(sorted[0]),
        max: Math.round(sorted[sorted.length - 1]),
    };
}

// Chromium reports a stale, bucketed figure unless launched with
// --enable-precise-memory-info; --js-flags=--expose-gc collects first.
function usedHeapMB(): number | undefined {
    (globalThis as { gc?: () => void }).gc?.();
    const { memory } = performance as Performance & { memory?: { usedJSHeapSize: number } };
    return memory && Math.round(memory.usedJSHeapSize / 2 ** 20);
}

/**
 * The last text the document held at `revision`, from its whole history: the
 * host keeps only the page's last write, as `PageSyncBase` does.
 */
function lastHeldText(host: EmulatedExtensionHost, revision: number): string | undefined {
    return host.history.findLast((version) => version.revision === revision)?.text;
}

function heldAt(host: EmulatedExtensionHost, revision: number, text: string): boolean {
    return host.history.some((version) => version.revision === revision && version.text === text);
}

async function tryMerges(
    base: string,
    theirs: string,
    ours: string,
    localMarkers: readonly string[],
    peerMarkers: readonly string[],
): Promise<Record<MergeStrategyName, MergeAttempt>> {
    const attempts = {} as Record<MergeStrategyName, MergeAttempt>;
    for (const [name, strategy] of Object.entries(sim.mergeStrategies) as Array<
        [MergeStrategyName, MergeStrategy]
    >) {
        const hunks = await strategy(base, theirs, ours);
        if (!hunks) {
            attempts[name] = { clean: false };
            continue;
        }
        const merged = sim.patchText(theirs, hunks);
        attempts[name] = {
            clean: true,
            wellFormed: isWellFormed(merged),
            bothChanges: [...localMarkers, ...peerMarkers].every((m) => merged.includes(m)),
            merged,
        };
    }
    return attempts;
}

/** Our webview's serialization of `xml`, so the run starts from text we would write. */
async function ourSerialization(
    signal: AbortSignal,
    xml: string,
    readyTimeoutMs?: number,
): Promise<string> {
    signal.throwIfAborted();
    const webview = await sim.WebviewUnderTest.boot(sim.bootstrap, { xml, readyTimeoutMs });
    try {
        const { xml: exported } = await webview.surface.get<XmlSaver>("bpmnjs").saveXML({
            format: true,
        });
        return exported ?? "";
    } finally {
        webview.dispose();
    }
}

function diElementsOf(xml: string): string[] {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    return [...parsed.getElementsByTagName("*")]
        .filter((element) => element.localName === "BPMNShape" || element.localName === "BPMNEdge")
        .map((element) => element.getAttribute("bpmnElement") ?? "");
}

// surfaceDocument.ts: bpmn-js's import warnings, as the page logs them to the host.
const IMPORT_WARNING_PREFIX = "Diagram opened with following warnings";

interface Box {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** Per model element, the bounds of its external label. */
function labelBoxesOf(xml: string): Map<string, Box> {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const boxes = new Map<string, Box>();
    for (const label of parsed.getElementsByTagNameNS("*", "BPMNLabel")) {
        const bounds = [...label.children].find((child) => child.localName === "Bounds");
        const owner = label.parentElement?.getAttribute("bpmnElement");
        if (!bounds || !owner) continue;
        const [x, y, width, height] = ["x", "y", "width", "height"].map((name) =>
            Number(bounds.getAttribute(name)),
        );
        boxes.set(owner, { x, y, width, height });
    }
    return boxes;
}

function sameBox(a: Box | undefined, b: Box | undefined): boolean {
    return (
        a !== undefined &&
        b !== undefined &&
        (["x", "y", "width", "height"] as const).every((key) => Math.abs(a[key] - b[key]) <= 1)
    );
}

async function importsInEditor(
    signal: AbortSignal,
    xml: string,
    markers: readonly string[],
    elementCount: number,
    readyTimeoutMs?: number,
): Promise<{ imports: boolean; note?: string; warnings?: number; drawn?: boolean }> {
    // Outside the try: its catch would record a timed-out run's abort as a failed import.
    signal.throwIfAborted();
    let checker: WebviewUnderTest | undefined;
    try {
        checker = await sim.WebviewUnderTest.boot(sim.bootstrap, { xml, readyTimeoutMs });
        const registry = checker.surface.get<ElementRegistry>("elementRegistry");
        const elements = registry.getAll() as unknown as NamedElement[];
        const names = elements.map((element) => element.businessObject?.name ?? "").join("\n");
        const missing = markers.filter((m) => !names.includes(m));
        const errors = checker.host.loggedErrors.map((message) => message.slice(0, 120));
        const imports = missing.length === 0 && elements.length === elementCount;
        const note = imports
            ? undefined
            : `elements ${elements.length}/${elementCount}, missing ${missing.join(" ")}, errors ${errors.join(" | ")}`;
        const warnings = checker.host.loggedWarnings.filter((message) =>
            message.startsWith(IMPORT_WARNING_PREFIX),
        ).length;
        // Unlike `imports`, blind to markers and counts: a clash's winner holds one side's only.
        const drawn =
            errors.length === 0 && diElementsOf(xml).every((id) => registry.get(id) !== undefined);
        return { imports, note, warnings, drawn };
    } catch (error) {
        return { imports: false, note: String(error).slice(0, 160) };
    } finally {
        checker?.dispose();
    }
}

describe.skipIf(!SIM_ENABLED || CONFIGS.length === 0)(
    "peer writes crossing local edits (simulation)",
    () => {
        beforeAll(async () => {
            sim = await loadSimulation();
        });

        // A timed-out run keeps going in the background; this frees the slot it holds.
        afterEach(() => {
            sim.WebviewUnderTest.disposeLive();
        });

        const cases = CONFIGS.flatMap((simConfig) => SEEDS.map((seed) => ({ simConfig, seed })));

        it.for(cases)(
            "$simConfig.name seed $seed",
            { timeout: DURATION_MS + 15 * 60_000 },
            async ({ simConfig, seed }, { signal }) => {
                const readyTimeoutMs = readyTimeoutFor(simConfig.model);
                const sourceXml = await sourceXmlOf(simConfig.model);
                const sourceAsOurs = await ourSerialization(signal, sourceXml, readyTimeoutMs);
                const sourceAsForeign = await sim.foreignSerialization(sourceXml);
                const openedXml = simConfig.model === "medium500raw" ? sourceXml : sourceAsOurs;

                signal.throwIfAborted();
                const webview = await sim.WebviewUnderTest.boot(sim.bootstrap, {
                    xml: openedXml,
                    designIqSaves: true,
                    latency: LATENCY,
                    readyTimeoutMs,
                    crossingEdits: HOST_MERGES ? "merge" : "drop",
                });
                const { host, surface } = webview;
                if (CORE_MERGE) host.useCoreCrossingEditMerge(sim.coreCrossingEditMergeOf);
                await sim.pause(500);

                const registry = surface.get<ElementRegistry>("elementRegistry");
                const elementCount = registry.getAll().length;
                const candidates = (registry.getAll() as unknown as NamedElement[])
                    .filter(
                        (element) =>
                            element.type !== "label" &&
                            element.businessObject?.$instanceOf?.("bpmn:FlowNode"),
                    )
                    .map((element) => element.id)
                    .sort();

                // --- schedule, reproducible from the seed ---
                const localRandom = mulberry32(seed * 7919 + 1);
                const localEdits: LocalEdit[] = exponentialTimes(
                    localRandom,
                    LOCAL_MEAN_MS,
                    DURATION_MS,
                ).map((plannedAt, index) => ({
                    n: index + 1,
                    marker: `[L${index + 1}]`,
                    elementId: pick(localRandom, candidates),
                    plannedAt,
                }));
                const peerWrites: PeerWrite[] = [];
                for (let peer = 1; peer < simConfig.people; peer++) {
                    const peerRandom = mulberry32(seed * 7919 + 1 + peer);
                    exponentialTimes(peerRandom, simConfig.peerMeanMs, DURATION_MS).forEach(
                        (plannedAt, index) =>
                            peerWrites.push({
                                peer,
                                k: index + 1,
                                marker: `[P${peer}.${index + 1}]`,
                                elementId: pick(peerRandom, candidates),
                                plannedAt,
                                retries: 0,
                            }),
                    );
                }
                const events: Array<
                    | { at: number; local: LocalEdit; peer?: never }
                    | { at: number; local?: never; peer: PeerWrite }
                > = [
                    ...localEdits.map((edit) => ({ at: edit.plannedAt, local: edit })),
                    ...peerWrites.map((write) => ({ at: write.plannedAt, peer: write })),
                ].sort((a, b) => a.at - b.at);

                // --- observers ---
                // Chromium reports a task from 50 ms; a crossing without one blocked the page less.
                const longTasks: Array<{ start: number; end: number }> = [];
                const longTaskObserver = new PerformanceObserver((list) => {
                    for (const entry of list.getEntries()) {
                        longTasks.push({
                            start: entry.startTime,
                            end: entry.startTime + entry.duration,
                        });
                    }
                });
                longTaskObserver.observe({ type: "longtask" });
                const receipts: FileReceipt[] = [];
                const onMessage = (event: MessageEvent): void => {
                    const data = event.data as { type?: string; documentRevision?: number };
                    if (data?.type === "BpmnFileQuery") {
                        receipts.push({
                            at: performance.now(),
                            revision: data.documentRevision ?? 0,
                        });
                    }
                };
                window.addEventListener("message", onMessage, true);

                const eventBus = surface.get<EventBus>("eventBus");
                const saver = surface.get<XmlSaver>("bpmnjs");
                const replays: LocalEditReplayed[] = [];
                eventBus.on(LOCAL_EDIT_REPLAYED_EVENT, (event: unknown) => {
                    const { notReplayable, steps } = event as LocalEditReplayed;
                    replays.push({ notReplayable, steps });
                });
                const replayGate = REPLAY_ON_REFUSAL ? replayOnRefusal(host, eventBus) : undefined;
                const imports: ImportRecord[] = [];
                let representedRevision = 0;
                const canvasHas = (edit: LocalEdit): boolean =>
                    (
                        registry.get(edit.elementId) as NamedElement | undefined
                    )?.businessObject?.name?.includes(edit.marker) ?? false;
                eventBus.on("import.parse.start", 10_000, (event: { xml: string }) => {
                    const startedAt = performance.now();
                    const revision =
                        [...receipts]
                            .reverse()
                            .find((receipt) => heldAt(host, receipt.revision, event.xml))
                            ?.revision ?? -1;
                    // Where the host merges, it restores a wiped edit itself; no offline merge is needed.
                    const wiped = localEdits.filter(
                        (edit) =>
                            edit.madeAt !== undefined &&
                            edit.wipedByImport === undefined &&
                            canvasHas(edit) &&
                            !event.xml.includes(edit.marker),
                    );
                    // saveXML serializes synchronously; at parse start the old definitions are still live.
                    const ours =
                        wiped.length && !HOST_MERGES
                            ? saver.saveXML({ format: true }).then(({ xml }) => xml ?? "")
                            : undefined;
                    for (const edit of wiped) edit.wipedByImport = imports.length;
                    imports.push({
                        startedAt,
                        revision,
                        receiptAt: receipts.at(-1)?.at,
                        wiped: wiped.map((edit) => edit.n),
                        base:
                            wiped.length && !HOST_MERGES
                                ? lastHeldText(host, representedRevision)
                                : undefined,
                        baseRevision: representedRevision,
                        incoming: event.xml,
                        ours,
                    });
                });
                eventBus.on("import.done", (event: { error?: unknown }) => {
                    const record = imports.at(-1);
                    if (!record) return;
                    record.doneAt = performance.now();
                    if (event.error) record.error = String(event.error).slice(0, 160);
                    else if (record.revision >= 0) representedRevision = record.revision;
                });

                // --- run ---
                const foreignSerializeMs: number[] = [];
                const startedAt = performance.now();
                for (const event of events) {
                    const wait = startedAt + event.at - performance.now();
                    if (wait > 0) await sim.pause(wait);
                    signal.throwIfAborted();
                    if (event.local) {
                        const edit = event.local;
                        const element = registry.get(edit.elementId) as NamedElement | undefined;
                        if (!element?.businessObject) {
                            edit.skipped = "element not on the canvas";
                            continue;
                        }
                        const name = element.businessObject.name ?? "";
                        surface
                            .get<LabelModeling>("modeling")
                            .updateLabel(element, `${name} ${edit.marker}`.trim());
                        edit.madeAt = performance.now() - startedAt;
                    } else if (event.peer) {
                        const write = event.peer;
                        for (;;) {
                            const text = host.text;
                            const renamed = sim.renameElement(
                                text,
                                write.elementId,
                                `${sim.nameIn(text, write.elementId) ?? ""} ${write.marker}`.trim(),
                            );
                            const serializeFrom = performance.now();
                            const next =
                                simConfig.serializer === "foreign"
                                    ? await sim.foreignSerialization(renamed)
                                    : renamed;
                            foreignSerializeMs.push(performance.now() - serializeFrom);
                            // The peer edited what it saw; designIQ's room would merge a write that landed meanwhile.
                            if (host.text !== text && write.retries < 5) {
                                write.retries++;
                                continue;
                            }
                            host.peerWrite(next);
                            write.at = performance.now() - startedAt;
                            write.revision = host.revision;
                            break;
                        }
                    }
                }
                await sim.pause(SETTLE_MS);
                await vi.waitFor(() => expect(host.hasMessagesInFlight()).toBe(false), {
                    timeout: 10_000,
                    interval: 50,
                });
                await sim.pause(500);
                const runEndedAt = performance.now() - startedAt;
                window.removeEventListener("message", onMessage, true);
                longTaskObserver.disconnect();

                // --- outcome ---
                const finalText = host.text;
                const { xml: canvasXml = "" } = await saver.saveXML({ format: true });
                const made = localEdits.filter((edit) => edit.madeAt !== undefined);
                const lost = made.filter((edit) => !finalText.includes(edit.marker));
                const written = peerWrites.filter((write) => write.at !== undefined);
                const peerLost = written.filter((write) => !finalText.includes(write.marker));
                const canvasOnly = markersIn(canvasXml, "L")
                    .concat(markersIn(canvasXml, "P"))
                    .filter((m) => !finalText.includes(m));
                // Kept, but not in the name of the element it was made on.
                const outOfPlace = (edit: { marker: string; elementId: string }) =>
                    finalText.includes(edit.marker) &&
                    !(sim.nameIn(finalText, edit.elementId) ?? "").includes(edit.marker);
                const misplaced = made.filter(outOfPlace);
                const peerMisplaced = written.filter(outOfPlace);
                const mergedWrites = host.history.flatMap((version) =>
                    version.sides
                        ? [
                              misplacedElements(
                                  version.sides.base,
                                  version.sides.ours,
                                  version.sides.theirs,
                                  version.text,
                              ) ?? ["(does not parse)"],
                          ]
                        : [],
                );

                const toRun = (at: number) => at - startedAt;
                const acceptedWrites = [
                    ...host.syncs
                        .filter((sync) => sync.outcome === "accepted" || sync.outcome === "merged")
                        .map((sync) => ({
                            at: toRun(sync.at),
                            content: sync.content,
                            via: "sync",
                        })),
                    ...host.flushes
                        .filter(
                            (flush) =>
                                (flush.outcome === "accepted" || flush.outcome === "merged") &&
                                flush.content,
                        )
                        .map((flush) => ({
                            at: toRun(flush.at),
                            content: flush.content ?? "",
                            via: "flush",
                        })),
                ].sort((a, b) => a.at - b.at);
                const landed = made
                    .filter((edit) => !lost.includes(edit))
                    .map((edit) => {
                        const write = acceptedWrites.find(
                            (candidate) =>
                                candidate.at >= (edit.madeAt ?? 0) &&
                                candidate.content.includes(edit.marker),
                        );
                        return {
                            edit,
                            acceptLatency: write ? write.at - (edit.madeAt ?? 0) : undefined,
                            via: write?.via,
                        };
                    });

                const lostDetails = lost.map((edit) => {
                    const record =
                        edit.wipedByImport === undefined ? undefined : imports[edit.wipedByImport];
                    const madeAt = edit.madeAt ?? 0;
                    const receiptAt =
                        record?.receiptAt === undefined ? undefined : toRun(record.receiptAt);
                    const droppedWith = host.droppedWrites.find((write) =>
                        write.content.includes(edit.marker),
                    );
                    const madeWhilePeerTextWaited = receiptAt !== undefined && madeAt > receiptAt;
                    // A pending sync is no longer cancelled by an update: a count there is a bug.
                    const cause = !record
                        ? "not wiped by an import"
                        : madeWhilePeerTextWaited && droppedWith
                          ? `${droppedWith.via} sent while the peer text waited for its import, dropped by the host`
                          : madeWhilePeerTextWaited
                            ? "made after the peer text reached the webview, before its import"
                            : droppedWith
                              ? `${droppedWith.via} dropped by the host`
                              : "pending sync cancelled by the incoming update";
                    const firstPeerAfterBase = written.find(
                        (write) => (write.revision ?? 0) === (record?.baseRevision ?? 0) + 1,
                    );
                    return {
                        n: edit.n,
                        elementId: edit.elementId,
                        cause,
                        madeAt: Math.round(madeAt),
                        peerWriteOffset:
                            firstPeerAfterBase?.at === undefined
                                ? undefined
                                : Math.round(firstPeerAfterBase.at - madeAt),
                        importRevision: record?.revision,
                    };
                });

                // The core tells the user of every write it drops whose text the document lacks
                // (DroppedEditNotices.watchWrite); the page of a label the import changed.
                const lostTexts = host.lostEdits.map((loss) => JSON.stringify(loss));
                const losses = lost.map((edit) => {
                    const dropped = host.droppedWrites.find(
                        (write) =>
                            write.content.includes(edit.marker) &&
                            !(write.base ?? "").includes(edit.marker),
                    );
                    const visible =
                        dropped !== undefined ||
                        lostTexts.some((loss) => loss.includes(edit.marker));
                    const base =
                        dropped &&
                        (dropped.base ?? lastHeldText(host, dropped.documentRevision ?? 0));
                    if (!dropped || !base) return { edit, visible, element: "unclassified" };
                    const basePeerMarkers = new Set(markersIn(base, "P"));
                    const crossingElements = written
                        .filter(
                            (write) =>
                                dropped.hostText.includes(write.marker) &&
                                !basePeerMarkers.has(write.marker),
                        )
                        .map((write) => write.elementId);
                    return {
                        edit,
                        visible,
                        element: crossingElements.includes(edit.elementId) ? "same" : "different",
                    };
                });
                const countBy = <T>(items: readonly T[], key: (item: T) => string) =>
                    Object.fromEntries(
                        [...new Set(items.map(key))].map((value) => [
                            value,
                            items.filter((item) => key(item) === value).length,
                        ]),
                    );
                // Way 2: how often each edit was applied again; a second time means its replayed sync crossed again.
                const replayedSteps = replays.flatMap((replay) => replay.steps);
                const markerOfStep = (step: LocalEditReplayed["steps"][number]) =>
                    markersIn(String(step.after ?? ""), "L").at(-1) ?? "?";
                const appliedByMarker = new Map<string, number>();
                for (const step of replayedSteps.filter((step) => step.outcome === "applied")) {
                    const marker = markerOfStep(step);
                    appliedByMarker.set(marker, (appliedByMarker.get(marker) ?? 0) + 1);
                }
                const reCrossings = [...appliedByMarker.values()].reduce(
                    (sum, count) => sum + count - 1,
                    0,
                );
                const hostNoticeMarkers = host.droppedWrites.flatMap((write) =>
                    markersIn(write.content, "L").filter((m) => !write.hostText.includes(m)),
                );
                const pageNoticeMarkers = lostTexts.flatMap((loss) => markersIn(loss, "L"));
                const noticed = [...new Set([...hostNoticeMarkers, ...pageNoticeMarkers])];
                const replay = {
                    onRefusal: replayGate !== undefined,
                    gate: replayGate ? countBy(replayGate.decisions, (decision) => decision) : {},
                    events: replays.length,
                    notReplayable: replays.filter((r) => r.notReplayable).length,
                    steps: countBy(replayedSteps, (step) => step.outcome),
                    replayedEdits: appliedByMarker.size,
                    reCrossings,
                    reCrossingsPerReplayedEdit: Number(
                        (reCrossings / (appliedByMarker.size || 1)).toFixed(3),
                    ),
                    noticedMarkers: noticed.length,
                    wrongNotices: noticed.filter((m) => finalText.includes(m)),
                    wrongHostNotices: [...new Set(hostNoticeMarkers)].filter((m) =>
                        finalText.includes(m),
                    ).length,
                    wrongPageNotices: [...new Set(pageNoticeMarkers)].filter((m) =>
                        finalText.includes(m),
                    ).length,
                };
                const restoreMs = localEdits.flatMap((edit) => {
                    if (edit.wipedByImport === undefined || !finalText.includes(edit.marker)) {
                        return [];
                    }
                    const wipe = imports[edit.wipedByImport];
                    const restore = imports
                        .slice(edit.wipedByImport + 1)
                        .find((record) => record.incoming.includes(edit.marker));
                    return restore?.doneAt === undefined ? [] : [restore.doneAt - wipe.startedAt];
                });

                // A crossing: an import that wiped a local edit, from the text's receipt to
                // the page's first written sync after it, and never past the next receipt.
                const longestTaskIn = (from: number, to: number) =>
                    longTasks
                        .filter((task) => task.end > from && task.start < to)
                        .reduce((longest, task) => Math.max(longest, task.end - task.start), 0);
                const windowOf = (record: ImportRecord) => {
                    const from = record.receiptAt ?? record.startedAt;
                    const doneAt = record.doneAt ?? record.startedAt;
                    const written = host.syncs.find(
                        (sync) =>
                            sync.at >= doneAt &&
                            (sync.outcome === "accepted" || sync.outcome === "merged"),
                    )?.at;
                    const nextReceipt = receipts.find((receipt) => receipt.at > from)?.at;
                    const to = Math.min(
                        Math.max(written ?? doneAt, doneAt),
                        nextReceipt !== undefined && nextReceipt > doneAt
                            ? nextReceipt
                            : Number.POSITIVE_INFINITY,
                    );
                    return { from, to };
                };
                const crossingRecords = imports.filter(
                    (record) => record.wiped.length > 0 && record.doneAt !== undefined,
                );
                const longestTaskPerCrossing = crossingRecords.map((record) => {
                    const { from, to } = windowOf(record);
                    return longestTaskIn(from, to);
                });
                const longestTaskPerImport = imports
                    .filter((record) => record.doneAt !== undefined)
                    .map((record) => longestTaskIn(record.startedAt, record.doneAt ?? 0));

                const importDurations = imports
                    .filter((record) => record.doneAt !== undefined)
                    .map((record) => (record.doneAt ?? 0) - record.startedAt);
                const receiptToImportDone = imports
                    .filter(
                        (record) => record.doneAt !== undefined && record.receiptAt !== undefined,
                    )
                    .map((record) => (record.doneAt ?? 0) - (record.receiptAt ?? 0));

                // --- merges, offline ---
                const mergeCases: MergeCase[] = [];
                for (const record of imports.filter(
                    (candidate) => candidate.wiped.length > 0 && !HOST_MERGES,
                )) {
                    const ours = (await record.ours) ?? "";
                    const wipedEdits = localEdits.filter((edit) => record.wiped.includes(edit.n));
                    const localMarkers = wipedEdits.map((edit) => edit.marker);
                    if (!record.base) {
                        mergeCases.push({
                            source: "crossing",
                            localMarkers,
                            peerMarkers: [],
                            sameElement: false,
                            oursNonMarkerLines: Number.NaN,
                            theirsNonMarkerLines: Number.NaN,
                            attempts: {} as Record<MergeStrategyName, MergeAttempt>,
                            note: "no base",
                        });
                        continue;
                    }
                    const base = record.base;
                    const theirs = record.incoming;
                    const basePeerMarkers = new Set(markersIn(base, "P"));
                    const peerMarkers = markersIn(theirs, "P").filter(
                        (m) => !basePeerMarkers.has(m),
                    );
                    const peerElements = written
                        .filter((write) => peerMarkers.includes(write.marker))
                        .map((write) => write.elementId);
                    mergeCases.push({
                        source: "crossing",
                        localMarkers,
                        peerMarkers,
                        sameElement: wipedEdits.some((edit) =>
                            peerElements.includes(edit.elementId),
                        ),
                        oursNonMarkerLines: churnLines(base, ours, localMarkers),
                        theirsNonMarkerLines: churnLines(base, theirs, peerMarkers),
                        attempts: await tryMerges(base, theirs, ours, localMarkers, peerMarkers),
                    });
                }
                for (const write of host.droppedWrites) {
                    // Without the merge, no later write of the page lands at a revision it dropped at.
                    const base = write.base ?? lastHeldText(host, write.documentRevision ?? 0);
                    if (!base) continue;
                    const localMarkers = markersIn(write.content, "L").filter(
                        (m) => !base.includes(m),
                    );
                    const basePeerMarkers = new Set(markersIn(base, "P"));
                    const peerMarkers = markersIn(write.hostText, "P").filter(
                        (m) => !basePeerMarkers.has(m),
                    );
                    const localElements = localEdits
                        .filter((edit) => localMarkers.includes(edit.marker))
                        .map((edit) => edit.elementId);
                    const peerElements = written
                        .filter((candidate) => peerMarkers.includes(candidate.marker))
                        .map((candidate) => candidate.elementId);
                    mergeCases.push({
                        source: write.via === "sync" ? "droppedSync" : "droppedFlush",
                        localMarkers,
                        peerMarkers,
                        sameElement: localElements.some((id) => peerElements.includes(id)),
                        oursNonMarkerLines: churnLines(base, write.content, localMarkers),
                        theirsNonMarkerLines: churnLines(base, write.hostText, peerMarkers),
                        attempts: await tryMerges(
                            base,
                            write.hostText,
                            write.content,
                            localMarkers,
                            peerMarkers,
                        ),
                        note: write.reason,
                    });
                }

                const peerTexts = host.history
                    .filter((version) => version.cause === "outsideChange")
                    .map((version) => version.text);

                webview.dispose();

                // Lines our export changes in a peer's text when nobody edits: the first, middle and last.
                const sampledPeerTexts = [
                    ...new Set([0, Math.floor(peerTexts.length / 2), peerTexts.length - 1]),
                ]
                    .map((index) => peerTexts[index])
                    .filter((text): text is string => text !== undefined);
                const oursOnPeerText: number[] = [];
                for (const text of sampledPeerTexts) {
                    oursOnPeerText.push(
                        churnLines(text, await ourSerialization(signal, text, readyTimeoutMs), []),
                    );
                }

                // --- do the clean merges import in our editor? ---
                const importChecks = new Map<
                    string,
                    { imports: boolean; note?: string; warnings?: number }
                >();
                for (const mergeCase of mergeCases) {
                    for (const attempt of Object.values(mergeCase.attempts)) {
                        if (!attempt.clean || !attempt.wellFormed || !attempt.merged) continue;
                        let check = importChecks.get(attempt.merged);
                        if (!check) {
                            check = await importsInEditor(
                                signal,
                                attempt.merged,
                                [...mergeCase.localMarkers, ...mergeCase.peerMarkers],
                                elementCount,
                                readyTimeoutMs,
                            );
                            importChecks.set(attempt.merged, check);
                        }
                        attempt.imports = check.imports;
                        attempt.importNote = check.note;
                    }
                }

                const mergeSummary = Object.fromEntries(
                    (Object.keys(sim.mergeStrategies) as MergeStrategyName[]).map((name) => {
                        const attempts = mergeCases
                            .map((mergeCase) => mergeCase.attempts[name])
                            .filter((attempt): attempt is MergeAttempt => attempt !== undefined);
                        return [
                            name,
                            {
                                cases: attempts.length,
                                clean: attempts.filter((a) => a.clean).length,
                                conflicts: attempts.filter((a) => !a.clean).length,
                                notWellFormed: attempts.filter((a) => a.clean && !a.wellFormed)
                                    .length,
                                imports: attempts.filter((a) => a.imports).length,
                                bothChanges: attempts.filter((a) => a.bothChanges).length,
                                rescued: attempts.filter(
                                    (a) => a.clean && a.wellFormed && a.imports && a.bothChanges,
                                ).length,
                            },
                        ];
                    }),
                );

                const durationS = runEndedAt / 1000;
                const peerRatePerMs = written.length / DURATION_MS;
                const acceptLatencies = landed
                    .map((entry) => entry.acceptLatency)
                    .filter((value): value is number => value !== undefined);
                const meanAccept =
                    acceptLatencies.reduce((sum, v) => sum + v, 0) / (acceptLatencies.length || 1);
                const meanPre =
                    receiptToImportDone.reduce((sum, v) => sum + v, 0) /
                        (receiptToImportDone.length || 1) +
                    LATENCY.hostToWebviewMs;
                const predicted = (windowMs: number) =>
                    Number((1 - Math.exp(-peerRatePerMs * windowMs)).toFixed(3));

                const summary = {
                    config: simConfig.name,
                    seed,
                    durationS: Number(durationS.toFixed(1)),
                    localPlanned: localEdits.length,
                    localMade: made.length,
                    localSkipped: localEdits.filter((edit) => edit.skipped).length,
                    localLost: lost.length,
                    lossRate: Number((lost.length / (made.length || 1)).toFixed(3)),
                    peerWrites: written.length,
                    peerRetries: written.reduce((sum, write) => sum + write.retries, 0),
                    peerLost: peerLost.map((write) => write.marker),
                    canvasOnlyMarkers: canvasOnly,
                    misplaced: misplaced.length,
                    misplacedEdits: misplaced.map((edit) => `${edit.marker} ${edit.elementId}`),
                    peerMisplaced: peerMisplaced.map(
                        (write) => `${write.marker} ${write.elementId}`,
                    ),
                    mergedWrites: {
                        count: mergedWrites.length,
                        misplaced: mergedWrites.filter((ids) => ids.length > 0).length,
                        ids: [...new Set(mergedWrites.flat())],
                    },
                    lostCauses: Object.fromEntries(
                        [...new Set(lostDetails.map((detail) => detail.cause))].map((cause) => [
                            cause,
                            lostDetails.filter((detail) => detail.cause === cause).length,
                        ]),
                    ),
                    lostDetails,
                    acceptLatency: stats(acceptLatencies),
                    acceptVia: {
                        sync: landed.filter((entry) => entry.via === "sync").length,
                        flush: landed.filter((entry) => entry.via === "flush").length,
                    },
                    importMs: stats(importDurations),
                    longTasks: {
                        count: longTasks.length,
                        totalMs: Math.round(
                            longTasks.reduce((sum, task) => sum + task.end - task.start, 0),
                        ),
                        longestMs: Math.round(
                            longTasks.reduce(
                                (longest, task) => Math.max(longest, task.end - task.start),
                                0,
                            ),
                        ),
                    },
                    crossings: crossingRecords.length,
                    longestTaskPerCrossingMs: stats(longestTaskPerCrossing),
                    longestTaskPerImportMs: stats(longestTaskPerImport),
                    receiptToImportDoneMs: stats(receiptToImportDone),
                    windowMs: { pre: Math.round(meanPre), post: Math.round(meanAccept) },
                    predictedLoss: {
                        postOnly: predicted(meanAccept),
                        preAndPost: predicted(meanAccept + meanPre),
                    },
                    hostMerges: HOST_MERGES,
                    coreMerge: CORE_MERGE && HOST_MERGES,
                    replay,
                    lostByElement: {
                        different: losses.filter((loss) => loss.element === "different").length,
                        same: losses.filter((loss) => loss.element === "same").length,
                        unclassified: losses.filter((loss) => loss.element === "unclassified")
                            .length,
                    },
                    invisibleLosses: losses
                        .filter((loss) => !loss.visible)
                        .map((loss) => loss.edit.marker),
                    dropReasons: countBy(
                        host.droppedWrites,
                        (write) => `${write.via}/${write.reason}`,
                    ),
                    noBase: host.droppedWrites.filter((write) => write.reason === "noBase").length,
                    restoredAfterWipe: restoreMs.length,
                    wipedThenLost: lost.filter((edit) => edit.wipedByImport !== undefined).length,
                    restoreMs: stats(restoreMs),
                    syncs: countBy(host.syncs, (sync) => sync.outcome),
                    flushes: Object.fromEntries(
                        [
                            ...new Set(
                                host.flushes.map((flush) => `${flush.status}/${flush.outcome}`),
                            ),
                        ].map((key) => [
                            key,
                            host.flushes.filter(
                                (flush) => `${flush.status}/${flush.outcome}` === key,
                            ).length,
                        ]),
                    ),
                    imports: imports.length,
                    importErrors: imports
                        .filter((record) => record.error)
                        .map((record) => record.error),
                    logErrors: host.loggedErrors.map((message) => message.slice(0, 120)),
                    serializationLines: {
                        oursOnSource: churnLines(sourceXml, sourceAsOurs, []),
                        foreignOnSource: churnLines(sourceXml, sourceAsForeign, []),
                        foreignOnOurs: churnLines(
                            sourceAsOurs,
                            await sim.foreignSerialization(sourceAsOurs),
                            [],
                        ),
                        oursOnPeerTexts: oursOnPeerText,
                    },
                    foreignSerializeMs:
                        simConfig.serializer === "foreign" ? stats(foreignSerializeMs) : undefined,
                    merges: mergeSummary,
                    mergeCases: mergeCases.map((mergeCase) => ({
                        source: mergeCase.source,
                        local: mergeCase.localMarkers.join(" "),
                        peer: mergeCase.peerMarkers.join(" "),
                        sameElement: mergeCase.sameElement,
                        oursNonMarkerLines: mergeCase.oursNonMarkerLines,
                        theirsNonMarkerLines: mergeCase.theirsNonMarkerLines,
                        note: mergeCase.note,
                        ...Object.fromEntries(
                            Object.entries(mergeCase.attempts).map(([name, attempt]) => [
                                name,
                                attempt.clean
                                    ? `clean wf=${attempt.wellFormed} both=${attempt.bothChanges} imports=${attempt.imports}${attempt.importNote ? ` (${attempt.importNote})` : ""}`
                                    : "conflict",
                            ]),
                        ),
                    })),
                    usedJSHeapSizeMB: usedHeapMB(),
                };
                // A timed-out run would print its result under the next seed's label.
                if (!signal.aborted) console.log(`PEER_SIM_RESULT ${JSON.stringify(summary)}`);

                expect(made.length).toBeGreaterThan(0);
                expect(summary.peerLost).toEqual([]);
                expect(summary.canvasOnlyMarkers).toEqual([]);
            },
        );
    },
);

// Each kind on the elements it applies to; append with label or waypoint can land an edge's line in the peer's new edge.
// The six kinds before documentation are #2008's baseline (`legacyTotals`).
const LEGACY_PAIR_KINDS = ["move", "rename", "append", "label", "waypoint", "extension"] as const;
type PairKind =
    | (typeof LEGACY_PAIR_KINDS)[number]
    | "documentation"
    | "attribute"
    | "labelMove"
    | "extensionItem";

interface PairEdit {
    readonly kind: PairKind;
    readonly elementId: string;
    readonly text: string;
    /** The name the edit adds, which the import check looks for. */
    readonly marker?: string;
    /** Canvas elements the edit adds: a shape, a connection or a label. */
    readonly addedElements: number;
}

interface Point {
    readonly x: number;
    readonly y: number;
}

interface PairElement extends NamedElement {
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    readonly height?: number;
    readonly waypoints?: Point[];
    readonly source?: PairElement;
    readonly target?: PairElement;
    readonly incoming?: PairElement[];
    readonly outgoing?: PairElement[];
    readonly label?: PairElement;
}

interface ModdleObject {
    $instanceOf?(type: string): boolean;
    values?: ModdleObject[];
}

interface PairModeling extends LabelModeling {
    moveElements(elements: NamedElement[], delta: Point): void;
    moveShape(shape: NamedElement, delta: Point): void;
    appendShape(source: NamedElement, shape: { type: string }, position: Point): PairElement;
    updateWaypoints(connection: NamedElement, waypoints: Point[]): void;
    updateProperties(element: NamedElement, properties: Record<string, unknown>): void;
    updateModdleProperties(
        element: NamedElement,
        moddleElement: ModdleObject,
        properties: Record<string, unknown>,
    ): void;
}

interface Moddle {
    create(type: string, properties?: Record<string, unknown>): unknown;
}

interface PairTally {
    pairs: number;
    clean: number;
    placed: number;
    misplaced: number;
    /** Spike #3037 E3c: misplaced only in a route bpmn-js lays as the oracle does (decision 1). */
    derived: number;
}

/** Each flow's waypoints in `xml`, by the flow's id. */
function flowRoutes(xml: string): Map<string, Point[]> {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const routes = new Map<string, Point[]>();
    for (const edge of parsed.getElementsByTagNameNS("*", "BPMNEdge")) {
        routes.set(
            edge.getAttribute("bpmnElement") ?? "",
            [...edge.children]
                .filter((child) => child.localName === "waypoint")
                .map((child) => ({
                    x: Number(child.getAttribute("x")),
                    y: Number(child.getAttribute("y")),
                })),
        );
    }
    return routes;
}

const ROUTE_TOLERANCE = 1;

const sameRoute = (a: readonly Point[] | undefined, b: readonly Point[] | undefined) =>
    a !== undefined &&
    b !== undefined &&
    a.length === b.length &&
    a.every(
        (point, index) =>
            Math.abs(point.x - b[index].x) <= ROUTE_TOLERANCE &&
            Math.abs(point.y - b[index].y) <= ROUTE_TOLERANCE,
    );

/** Same-element pairs of one kind pair on one class of element, by what the merge kept. */
interface KindTally {
    pairs: number;
    refused: number;
    /** No property lost and none clashed: each side's change is in the merged text. */
    bothKept: number;
    clash: Record<string, number>;
    misplaced: number;
    notDrawn: number;
    importWarnings: number;
    edgesBroken: number;
    labelsFar: number;
    churned: number;
}

/** The live webview of the pairs, for a page strategy to make its merged text on. */
interface PairPage {
    readonly webview: WebviewUnderTest;
    /** Imports `xml` on the live surface, past the host and the kernel's reload. */
    importXML(xml: string): Promise<void>;
    /**
     * Puts `xml` on the page through the host, as an outside change the page
     * imports with the replay switched off, so the host's revision text, its
     * revision and the page's revision agree: a page sync made next is merged
     * against `xml`. Resolves with the revision the host holds `xml` at.
     */
    openThroughHost(xml: string): Promise<number>;
    /**
     * Waits until no message is on its way, the host merges nothing and the
     * host holds the page's text; `false` when that does not happen in time.
     */
    settle(timeoutMs?: number): Promise<boolean>;
    /**
     * Writes `xml` into the host document as a peer would, ahead of the page's
     * syncs still on their way, so they cross it; the host pushes it and the
     * page imports it through the kernel's reload. Resolves once that import
     * is done and no message is on its way. The pairs' host drops a crossed
     * sync unless VITE_PEER_SIM_PAIRS_HOST_MERGE=1.
     */
    receiveFromHost(xml: string): Promise<void>;
    /** Makes `kind` on `elementId` as every pair edit is made. */
    makeEdit(kind: PairKind, elementId: string, tag: "L" | "P"): void;
    exportXML(): Promise<string>;
}

interface PagePair {
    /** The text both edits were made on. */
    readonly opened: string;
    readonly local: PairEdit;
    readonly peer: PairEdit;
}

/** A page strategy's merged text, `undefined` for a refusal; `note` lands in the row as `page`. */
interface PageResult {
    readonly text?: string;
    readonly note?: string;
    /**
     * The local edit's text as the page made it, when it differs from the
     * pairs' own (an appended element gets ids of its own): the row is scored against it.
     */
    readonly made?: string;
}

/** Runs on the live webview before it is disposed; its text joins the pairs as a whole-text hunk. */
type PageStrategy = (pair: PagePair, page: PairPage) => Promise<PageResult>;

// packages/bpmn-modeler/src/kernel/service/localEditReplay.ts fires it after each replay.
const LOCAL_EDIT_REPLAYED_EVENT = "localEdit.replayed";
// ...and this one at each capture: a listener that answers `false` switches that replay off.
const LOCAL_EDIT_REPLAY_SWITCH_EVENT = "localEdit.replay";
const NO_REPLAY = () => false;

type ReplayGateDecision = "replay" | "skipped";

/**
 * "Line merge first, replay on refusal" (plan section 5 Q2): the page imports
 * only once the host answered every sync it sent, and an import replays the
 * window only when the host refused one of them since the previous import;
 * otherwise the host merged them into the text the page imports, and the
 * window goes. Neither the verdict nor the wait exists in a host today.
 */
function replayOnRefusal(
    host: EmulatedExtensionHost,
    eventBus: EventBus,
): { readonly decisions: readonly ReplayGateDecision[]; dispose(): void } {
    const refusedSyncs = () => host.droppedWrites.filter((write) => write.via === "sync").length;
    let refusedAtLastImport = refusedSyncs();
    const decisions: ReplayGateDecision[] = [];
    const gate = () => {
        const refused = refusedSyncs();
        const decision: ReplayGateDecision = refused > refusedAtLastImport ? "replay" : "skipped";
        refusedAtLastImport = refused;
        decisions.push(decision);
        return decision === "replay" ? undefined : false;
    };
    host.answerSyncsBeforePushing(true);
    eventBus.on(LOCAL_EDIT_REPLAY_SWITCH_EVENT, gate);
    return {
        decisions,
        dispose: () => {
            eventBus.off(LOCAL_EDIT_REPLAY_SWITCH_EVENT, gate);
            host.answerSyncsBeforePushing(false);
        },
    };
}

interface LocalEditReplayed {
    readonly notReplayable?: string;
    readonly steps: readonly {
        kind: string;
        elementId: string;
        after?: unknown;
        outcome: string;
    }[];
}

function replayNoteOf(replays: readonly LocalEditReplayed[]): string {
    if (replays.length === 0) return "none";
    return replays
        .map((replay) =>
            replay.notReplayable
                ? `notReplayable:${replay.notReplayable}`
                : replay.steps.map((step) => `${step.kind}:${step.outcome}`).join("+") || "empty",
        )
        .join(";");
}

interface HistoryStack {
    canUndo(): boolean;
    canRedo(): boolean;
}

/** How an undo's text stands against the peer's and the local edit's properties. */
function undoResultOf(opened: string, local: PairEdit, peer: PairEdit, undone: string): string {
    if (undone === peer.text) return "peer";
    const peerLost = propertyOutcomes(opened, opened, peer.text, undone)?.lost;
    if (peerLost === undefined) return "doesNotParse";
    if (peerLost.length > 0) return `revertsPeer(${peerLost.join(",")})`;
    const localLost = propertyOutcomes(opened, local.text, opened, undone)?.lost ?? [];
    return localLost.length > 0 ? "peerKept" : "localStillThere";
}

/**
 * Plan section 4: Ctrl+Z (through the host's history step, as the VS Code key
 * sends it) on the replayed step, a second Ctrl+Z on the then empty stack for
 * the reset hint, then Ctrl+Y.
 */
async function undoProbe(
    opened: string,
    local: PairEdit,
    peer: PairEdit,
    replayed: string,
    page: PairPage,
): Promise<string[]> {
    const { host, surface } = page.webview;
    const stack = surface.get<HistoryStack>("commandStack");
    const errorsBefore = host.loggedErrors.length;
    const hint = document.querySelector<HTMLElement>(".undo-history-hint");
    let hintsShown = 0;
    const observer = new MutationObserver(() => {
        if (hint && !hint.hidden) hintsShown++;
    });
    if (hint) observer.observe(hint, { childList: true, attributes: true });
    const reached = (condition: () => boolean) =>
        vi
            .waitFor(() => expect(condition()).toBe(true), { timeout: 2_000, interval: 5 })
            .then(() => true)
            .catch(() => false);
    try {
        host.takeHistoryStep("undo");
        const undid = await reached(() => stack.canRedo());
        const afterUndo = await page.exportXML();
        const undo = undid ? undoResultOf(opened, local, peer, afterUndo) : "nothingUndone";
        const stepsLeft = stack.canUndo();
        host.takeHistoryStep("undo");
        await sim.pause(60);
        const hintAfterEmptyUndo = hintsShown > 0;
        host.takeHistoryStep("redo");
        const redid = await reached(() => !stack.canRedo());
        const afterRedo = await page.exportXML();
        const redo = !redid
            ? "nothingRedone"
            : afterRedo === replayed
              ? "replayed"
              : (propertyOutcomes(opened, local.text, peer.text, afterRedo)?.lost ?? ["?"])
                      .length === 0
                ? "bothKept"
                : "differs";
        await reached(() => !host.hasMessagesInFlight() && host.text === afterRedo);
        const threw = host.loggedErrors.length > errorsBefore;
        return [
            `undo=${threw ? "threw" : undo}`,
            `redo=${redo}`,
            `hint=${hintAfterEmptyUndo}`,
            ...(stepsLeft ? ["stepsLeftAfterUndo"] : []),
        ];
    } finally {
        observer.disconnect();
    }
}

interface CrossingOnThePage {
    /** What the host does with the page's sync that crossed the peer's text. */
    readonly host: "drop" | "coreMerge" | "coreMergeDerivedRoute";
    /**
     * When the kernel replays the local edit: at every import (the kernel as
     * built), only after the host refused the crossed sync ({@link replayOnRefusal},
     * the page waiting for the verdict), or never (the verdict wait kept).
     */
    readonly replay: "everyImport" | "onRefusal" | "off";
}

/** What the host made of the page's syncs of one pair, in order: `merged`, `dropped:sameLines`, ... */
function hostOutcomesOf(
    host: EmulatedExtensionHost,
    syncsBefore: number,
    droppedBefore: number,
): string {
    const dropped = host.droppedWrites.slice(droppedBefore);
    let droppedAt = 0;
    const outcomes = host.syncs.slice(syncsBefore).map((sync) => {
        if (sync.outcome !== "dropped") return sync.outcome;
        const reason = dropped.filter((write) => write.via === "sync")[droppedAt++]?.reason;
        return `dropped:${reason ?? "?"}`;
    });
    return outcomes.join(",") || "none";
}

/** The base the host merged the pair's first page sync against, when it merged or refused one. */
function firstSyncBaseOf(
    host: EmulatedExtensionHost,
    syncsBefore: number,
    historyBefore: number,
    droppedBefore: number,
): string | undefined {
    const first = host.syncs[syncsBefore];
    if (!first) return undefined;
    const merged = host.history
        .slice(historyBefore)
        .find((version) => version.sides?.ours === first.content);
    if (merged?.sides) return merged.sides.base;
    return host.droppedWrites
        .slice(droppedBefore)
        .find((write) => write.via === "sync" && write.content === first.content)?.base;
}

/**
 * The local edit on the live page, the peer's text through the host (the
 * page's sync crosses it), then whatever the host and the kernel make of it:
 * a dropping host and the replay is Way 2 as planned; a host that runs the
 * core's line merge and gate, with the replay behind it, is VS Code's setup.
 */
function crossingOnThePage({ host: hostMode, replay }: CrossingOnThePage): PageStrategy {
    return async ({ opened, local, peer }, page) => {
        const { host, surface } = page.webview;
        host.setCrossingEdits(hostMode === "drop" ? "drop" : "merge");
        host.useCoreCrossingEditMerge(
            hostMode === "coreMerge"
                ? sim.coreCrossingEditMergeOf
                : hostMode === "coreMergeDerivedRoute"
                  ? sim.coreCrossingEditMergeDerivedRouteOf
                  : undefined,
        );
        const baseRevision = await page.openThroughHost(opened);
        const openedDiffers = (await page.exportXML()) !== opened;
        const replays: LocalEditReplayed[] = [];
        const onReplayed = (event: unknown) => {
            const { notReplayable, steps } = event as LocalEditReplayed;
            replays.push({ notReplayable, steps });
        };
        const eventBus = surface.get<EventBus>("eventBus");
        eventBus.on(LOCAL_EDIT_REPLAYED_EVENT, onReplayed);
        // Installed after the open, so the open's import is no verdict.
        const gate = replay === "everyImport" ? undefined : replayOnRefusal(host, eventBus);
        if (replay === "off") eventBus.on(LOCAL_EDIT_REPLAY_SWITCH_EVENT, NO_REPLAY);
        const lossesBefore = host.lostEdits.length;
        const droppedBefore = host.droppedWrites.length;
        const syncsBefore = host.syncs.length;
        const historyBefore = host.history.length;
        try {
            if (local.kind === "labelMove") {
                // The move tool's command; the pairs' moveShape is a command no user gesture issues.
                const element = surface
                    .get<ElementRegistry>("elementRegistry")
                    .get(local.elementId) as unknown as PairElement;
                if (!element.label) throw new Error(`${local.elementId} has no external label`);
                surface.get<PairModeling>("modeling").moveElements([element.label], {
                    x: 10,
                    y: 0,
                });
            } else {
                page.makeEdit(local.kind, local.elementId, "L");
            }
            const made = await page.exportXML();
            await page.receiveFromHost(peer.text);
            const replayExpected =
                replay === "everyImport" ||
                (replay === "onRefusal" && gate!.decisions.includes("replay"));
            if (replayExpected) {
                await vi
                    .waitFor(() => expect(replays.length).toBeGreaterThan(0), {
                        timeout: 1_000,
                        interval: 5,
                    })
                    .catch(() => undefined);
            }
            const settled = await page.settle();
            const text = await page.exportXML();
            const firstSync = host.syncs[syncsBefore];
            const firstBase = firstSyncBaseOf(host, syncsBefore, historyBefore, droppedBefore);
            const applied = replays.some((entry) =>
                entry.steps.some((step) => step.outcome === "applied"),
            );
            const canUndo = surface.get<HistoryStack>("commandStack").canUndo();
            const undoNotes =
                applied && canUndo
                    ? await undoProbe(opened, local, peer, text, page)
                    : applied
                      ? ["undo=stackEmpty"]
                      : [];
            const note = [
                `replay=${replay === "off" ? "off" : replayNoteOf(replays)}`,
                ...(gate && replay !== "off" ? [`gate=${gate.decisions.join("+") || "none"}`] : []),
                `host=${hostOutcomesOf(host, syncsBefore, droppedBefore)}`,
                ...undoNotes,
                `loss=${host.lostEdits.length - lossesBefore}`,
                `hostDropped=${host.droppedWrites.length - droppedBefore}`,
                ...(made === local.text ? [] : ["madeDiffers"]),
                ...(settled ? [] : ["hostDiffers"]),
                ...(openedDiffers ? ["openedDiffers"] : []),
                ...(firstSync && firstSync.documentRevision !== baseRevision
                    ? [`firstSyncAt=${firstSync.documentRevision}/${baseRevision}`]
                    : []),
                ...(firstBase !== undefined && firstBase !== opened ? ["baseWrong"] : []),
            ].join(" ");
            return { text, note, ...(made === local.text ? {} : { made }) };
        } finally {
            eventBus.off(LOCAL_EDIT_REPLAYED_EVENT, onReplayed);
            if (replay === "off") eventBus.off(LOCAL_EDIT_REPLAY_SWITCH_EVENT, NO_REPLAY);
            gate?.dispose();
        }
    };
}

const ALL_PAGE_STRATEGIES: Record<string, PageStrategy> = {
    // Way 2 as planned: a host that drops the crossed sync, the kernel's replay.
    pageReplay: crossingOnThePage({ host: "drop", replay: "everyImport" }),
    // VS Code's setup: the core's line merge and gate first; the replay only where it refuses.
    pageReplayBehindLineMerge: crossingOnThePage({ host: "coreMerge", replay: "onRefusal" }),
    // The first composite run: the replay at every import, racing the host's merge.
    pageReplayEveryImportBehindLineMerge: crossingOnThePage({
        host: "coreMerge",
        replay: "everyImport",
    }),
    // The harness check: with the replay off, the page must end where ourHost does.
    pageLineMergeOnly: crossingOnThePage({ host: "coreMerge", replay: "off" }),
    // Spike #3037 E3c: the core's merge and gate with derived routes, through the page.
    pageDerivedRoute: crossingOnThePage({ host: "coreMergeDerivedRoute", replay: "off" }),
    // Upper bound of a replay: the local edit's intent made again on the peer's text,
    // so a rename appends its marker to the peer's name.
    pageRecipe: async ({ local, peer }, page) => {
        await page.importXML(peer.text);
        try {
            page.makeEdit(local.kind, local.elementId, "L");
        } catch (error) {
            return { note: `threw ${String(error).slice(0, 80)}` };
        }
        return { text: await page.exportXML() };
    },
};

const PAGE_STRATEGIES: Record<string, PageStrategy> = Object.fromEntries(
    Object.entries(ALL_PAGE_STRATEGIES).filter(([name]) => PAGE_STRATEGY_FILTER.test(name)),
);

function addedLines(before: string, after: string): string[] {
    return (sim.lineChanges(before, after) ?? []).flatMap((change) => change.added);
}

function classOf(element: PairElement | undefined): string {
    const is = (type: string) => element?.businessObject?.$instanceOf?.(type) ?? false;
    if (is("bpmn:Activity")) return "task";
    if (is("bpmn:Event")) return "event";
    if (is("bpmn:Gateway")) return "gateway";
    if (is("bpmn:SequenceFlow")) return "flow";
    return element?.type ?? "missing";
}

function listOrDash(items: readonly string[]): string {
    return items.length ? items.join(",") : "-";
}

describe.skipIf(!SIM_ENABLED || !ONLY.test("pairs"))(
    "crossing edit pairs merged by lines, without timing",
    () => {
        beforeAll(async () => {
            sim = await loadSimulation();
        });

        afterEach(() => {
            sim.WebviewUnderTest.disposeLive();
        });

        it.for(PAIR_MODEL_NAMES)(
            "merges a local and a peer's bpmn-js edit of every pair of elements of the %s model",
            { timeout: 4 * 3_600_000 },
            async (modelName, { signal }) => {
                const source = sim.pairModels[modelName as keyof typeof sim.pairModels];
                expect(source, `a pair model named ${modelName}`).toBeDefined();
                const opened = await ourSerialization(signal, source);
                signal.throwIfAborted();
                const webview = await sim.WebviewUnderTest.boot(sim.bootstrap, {
                    xml: opened,
                    crossingEdits: PAIRS_HOST_CROSSING_EDITS,
                });
                const { surface } = webview;
                const registry = surface.get<ElementRegistry>("elementRegistry");
                const modeling = surface.get<PairModeling>("modeling");
                const moddle = surface.get<Moddle>("moddle");
                const saver = surface.get<XmlSaver & { importXML(xml: string): Promise<unknown> }>(
                    "bpmnjs",
                );
                const elementCount = registry.getAll().length;
                const elements = (registry.getAll() as unknown as PairElement[]).filter(
                    (element) => element.type !== "label",
                );
                const isA = (element: PairElement, type: string) =>
                    element.businessObject?.$instanceOf?.(type) ?? false;
                const idsOf = (keep: (element: PairElement) => boolean) =>
                    elements
                        .filter(keep)
                        .map((element) => element.id)
                        .sort();
                const propertyListOf = (element: PairElement) =>
                    (
                        element.businessObject as
                            { extensionElements?: { values?: ModdleObject[] } } | undefined
                    )?.extensionElements?.values?.find(
                        (value) => value.$instanceOf?.("camunda:Properties") ?? false,
                    );
                const flowNodes = idsOf((element) => isA(element, "bpmn:FlowNode"));
                const targets: Record<PairKind, string[]> = {
                    move: flowNodes,
                    rename: flowNodes,
                    append: idsOf(
                        (element) =>
                            isA(element, "bpmn:FlowNode") && (element.outgoing?.length ?? 0) > 0,
                    ),
                    label: idsOf((element) => isA(element, "bpmn:SequenceFlow")),
                    waypoint: idsOf((element) => isA(element, "bpmn:SequenceFlow")),
                    extension: idsOf((element) => isA(element, "bpmn:Activity")),
                    documentation: flowNodes,
                    // camunda:JobPriorized extends camunda:AsyncCapable: activities, gateways and events.
                    attribute: flowNodes,
                    labelMove: idsOf((element) => element.label !== undefined),
                    extensionItem: idsOf((element) => propertyListOf(element) !== undefined),
                };
                // A node's linked nodes and flows; a flow's ends and the flows at them.
                const neighbours = new Map(
                    elements.map((element) => {
                        const ends = element.waypoints
                            ? [element.source, element.target]
                            : [element];
                        const flows = ends.flatMap((end) => [
                            ...(end?.incoming ?? []),
                            ...(end?.outgoing ?? []),
                        ]);
                        const linked = element.waypoints
                            ? [...ends, ...flows]
                            : flows.flatMap((flow) => [flow, flow.source, flow.target]);
                        return [
                            element.id,
                            new Set(
                                linked
                                    .map((linkedElement) => linkedElement?.id)
                                    .filter(
                                        (id): id is string => id !== undefined && id !== element.id,
                                    ),
                            ),
                        ] as const;
                    }),
                );
                const classes = new Map(elements.map((element) => [element.id, classOf(element)]));

                const makeEdit = (kind: PairKind, element: PairElement, tag: "L" | "P"): void => {
                    const sign = tag === "L" ? 1 : -1;
                    if (kind === "move") {
                        modeling.moveElements([element], { x: 0, y: 80 * sign });
                    } else if (kind === "rename") {
                        const name = element.businessObject?.name ?? "";
                        modeling.updateLabel(element, `${name} [${tag}]`);
                    } else if (kind === "append") {
                        const appended = modeling.appendShape(
                            element,
                            { type: "bpmn:Task" },
                            {
                                x: (element.x ?? 0) + (element.width ?? 0) / 2,
                                y: (element.y ?? 0) + (element.height ?? 0) / 2 + 150 * sign,
                            },
                        );
                        modeling.updateLabel(appended, `[${tag}]`);
                    } else if (kind === "label") {
                        modeling.updateLabel(element, `[${tag}]`);
                    } else if (kind === "waypoint") {
                        const [first, ...rest] = element.waypoints ?? [];
                        const last = rest.at(-1) ?? first;
                        const bend = {
                            x: Math.round((first.x + last.x) / 2),
                            y: Math.round((first.y + last.y) / 2) + 30 * sign,
                        };
                        modeling.updateWaypoints(element, [first, bend, ...rest]);
                    } else if (kind === "documentation") {
                        modeling.updateProperties(element, {
                            documentation: [
                                moddle.create("bpmn:Documentation", { text: `[${tag}]` }),
                            ],
                        });
                    } else if (kind === "attribute") {
                        modeling.updateProperties(element, { "camunda:jobPriority": `[${tag}]` });
                    } else if (kind === "labelMove") {
                        if (!element.label) throw new Error(`${element.id} has no external label`);
                        // Sideways and short: a vertical flow's label stays within labelsNear's 20 px.
                        modeling.moveShape(element.label, { x: 10 * sign, y: 0 });
                    } else if (kind === "extensionItem") {
                        const list = propertyListOf(element);
                        if (!list) throw new Error(`${element.id} has no camunda:properties`);
                        modeling.updateModdleProperties(element, list, {
                            values: [
                                ...(list.values ?? []),
                                moddle.create("camunda:Property", { name: tag, value: `[${tag}]` }),
                            ],
                        });
                    } else {
                        const property = moddle.create("camunda:Property", {
                            name: tag,
                            value: `[${tag}]`,
                        });
                        const properties = moddle.create("camunda:Properties", {
                            values: [property],
                        });
                        modeling.updateProperties(element, {
                            extensionElements: moddle.create("bpmn:ExtensionElements", {
                                values: [properties],
                            }),
                        });
                    }
                };
                const markerOf = (kind: PairKind, tag: "L" | "P") =>
                    kind === "rename" || kind === "append" || kind === "label"
                        ? `[${tag}]`
                        : undefined;
                // An undo does not restore a moved event's label height, so each edit starts from a fresh import.
                const editOf = async (kind: PairKind, id: string, tag: "L" | "P") => {
                    await saver.importXML(opened);
                    makeEdit(kind, registry.get(id) as unknown as PairElement, tag);
                    const { xml = "" } = await saver.saveXML({ format: true });
                    return {
                        kind,
                        elementId: id,
                        text: xml,
                        marker: markerOf(kind, tag),
                        addedElements: registry.getAll().length - elementCount,
                    } satisfies PairEdit;
                };
                const edits: Record<"L" | "P", PairEdit[]> = { L: [], P: [] };
                for (const tag of ["L", "P"] as const) {
                    for (const kind of Object.keys(targets) as PairKind[]) {
                        for (const elementId of targets[kind]) {
                            edits[tag].push(await editOf(kind, elementId, tag));
                        }
                    }
                }

                const exportXML = async () => (await saver.saveXML({ format: true })).xml ?? "";
                const converged = (timeoutMs: number) =>
                    vi
                        .waitFor(
                            async () => {
                                expect(webview.host.hasMessagesInFlight()).toBe(false);
                                expect(await exportXML()).toBe(webview.host.text);
                            },
                            { timeout: timeoutMs, interval: 10 },
                        )
                        .then(() => true)
                        .catch(() => false);
                const page: PairPage = {
                    webview,
                    importXML: async (xml) => {
                        await saver.importXML(xml);
                    },
                    openThroughHost: async (xml) => {
                        await converged(5_000);
                        const eventBus = surface.get<EventBus>("eventBus");
                        eventBus.on(LOCAL_EDIT_REPLAY_SWITCH_EVENT, NO_REPLAY);
                        try {
                            if (webview.host.text === xml) {
                                // Empties the replay window; the host already holds xml at the page's revision.
                                await saver.importXML(xml);
                            } else {
                                await page.receiveFromHost(xml);
                            }
                            await converged(5_000);
                        } finally {
                            eventBus.off(LOCAL_EDIT_REPLAY_SWITCH_EVENT, NO_REPLAY);
                        }
                        return webview.host.revision;
                    },
                    settle: async (timeoutMs = 5_000) => {
                        if (!(await converged(timeoutMs))) return false;
                        // The kernel replays after import.done; a replay's sync may still come.
                        await sim.pause(30);
                        return converged(timeoutMs);
                    },
                    receiveFromHost: async (xml) => {
                        if (webview.host.text === xml) return;
                        const imported = new Promise<void>((resolve) =>
                            surface.get<EventBus>("eventBus").once("import.done", () => resolve()),
                        );
                        webview.host.peerWrite(xml);
                        await imported;
                        await vi.waitFor(
                            () => expect(webview.host.hasMessagesInFlight()).toBe(false),
                            { timeout: 10_000, interval: 5 },
                        );
                    },
                    makeEdit: (kind, elementId, tag) =>
                        makeEdit(kind, registry.get(elementId) as unknown as PairElement, tag),
                    exportXML,
                };
                const pageResults = new Map<string, PageResult>();
                const pageKey = (strategy: string, localIndex: number, peerIndex: number) =>
                    `${strategy} ${localIndex} ${peerIndex}`;
                const pageStartedAt = performance.now();
                for (const [strategyName, strategy] of Object.entries(PAGE_STRATEGIES)) {
                    for (const [localIndex, local] of edits.L.entries()) {
                        for (const [peerIndex, peer] of edits.P.entries()) {
                            signal.throwIfAborted();
                            const result = await strategy({ opened, local, peer }, page).catch(
                                (error: unknown) => ({
                                    note: `threw ${String(error).slice(0, 80)}`,
                                }),
                            );
                            pageResults.set(pageKey(strategyName, localIndex, peerIndex), result);
                        }
                    }
                }
                const pageS = Math.round((performance.now() - pageStartedAt) / 1000);

                // Spike #3037 E3c, decision 1: the route of each flow a move pair or a move and a
                // bend share, as one modeler lays it after both edits. Move x move plays the peer
                // first; a bend against a move plays the bend side first, then the move.
                const flowsBetween = (local: PairEdit, peer: PairEdit): PairElement[] => {
                    const [localElement, peerElement] = [local, peer].map(
                        (edit) => registry.get(edit.elementId) as unknown as PairElement,
                    );
                    if (local.kind === "move" && peer.kind === "move") {
                        return [
                            ...(localElement.outgoing ?? []),
                            ...(localElement.incoming ?? []),
                        ].filter(
                            (flow) => flow.source === peerElement || flow.target === peerElement,
                        );
                    }
                    const [moved, bent] =
                        local.kind === "move"
                            ? [localElement, peerElement]
                            : [peerElement, localElement];
                    return bent.source === moved || bent.target === moved ? [bent] : [];
                };
                const oracleRoutes = new Map<string, Map<string, Point[]>>();
                surface.get<EventBus>("eventBus").on(LOCAL_EDIT_REPLAY_SWITCH_EVENT, NO_REPLAY);
                for (const [localIndex, local] of edits.L.entries()) {
                    for (const [peerIndex, peer] of edits.P.entries()) {
                        const kinds = [local.kind, peer.kind];
                        if (
                            !kinds.includes("move") ||
                            kinds.some((kind) => kind !== "move" && kind !== "waypoint")
                        )
                            continue;
                        if (local.elementId === peer.elementId) continue;
                        await saver.importXML(opened);
                        const flows = flowsBetween(local, peer);
                        if (flows.length === 0) continue;
                        const order: Array<readonly [PairEdit, "L" | "P"]> =
                            local.kind === "waypoint"
                                ? [
                                      [local, "L"],
                                      [peer, "P"],
                                  ]
                                : [
                                      [peer, "P"],
                                      [local, "L"],
                                  ];
                        for (const [edit, tag] of order) {
                            makeEdit(
                                edit.kind,
                                registry.get(edit.elementId) as unknown as PairElement,
                                tag,
                            );
                        }
                        const routes = flowRoutes(
                            (await saver.saveXML({ format: true })).xml ?? "",
                        );
                        oracleRoutes.set(
                            `${localIndex} ${peerIndex}`,
                            new Map(flows.map((flow) => [flow.id, routes.get(flow.id) ?? []])),
                        );
                    }
                }
                // Spike #3037 E2: each pair's external labels as one modeler lays them after both
                // edits, in the order above (VITE_PEER_SIM_LABEL_ORACLE=1). bpmn-js re-measures a
                // label on other edits; a lost `di.label` equal to this play is reported apart.
                const oracleLabels = new Map<string, Map<string, Box>>();
                if (import.meta.env.VITE_PEER_SIM_LABEL_ORACLE === "1") {
                    for (const [localIndex, local] of edits.L.entries()) {
                        for (const [peerIndex, peer] of edits.P.entries()) {
                            const order: Array<readonly [PairEdit, "L" | "P"]> =
                                local.kind === "waypoint" && peer.kind === "move"
                                    ? [
                                          [local, "L"],
                                          [peer, "P"],
                                      ]
                                    : [
                                          [peer, "P"],
                                          [local, "L"],
                                      ];
                            try {
                                await saver.importXML(opened);
                                for (const [edit, tag] of order) {
                                    makeEdit(
                                        edit.kind,
                                        registry.get(edit.elementId) as unknown as PairElement,
                                        tag,
                                    );
                                }
                                oracleLabels.set(
                                    `${localIndex} ${peerIndex}`,
                                    labelBoxesOf((await saver.saveXML({ format: true })).xml ?? ""),
                                );
                            } catch {
                                // A pair one modeler cannot play has no oracle.
                            }
                        }
                    }
                }
                surface.get<EventBus>("eventBus").off(LOCAL_EDIT_REPLAY_SWITCH_EVENT, NO_REPLAY);
                webview.dispose();

                const controls = [...edits.L, ...edits.P];
                const controlsTouch = controls.every((edit) => edgesTouchTheirShapes(edit.text));
                const controlsLabelsFar = controls
                    .filter((edit) => !labelsNearTheirShapes(edit.text))
                    .map((edit) => `${edit.kind} ${edit.elementId}`);
                const controlWarnings: string[] = [];
                for (const edit of controls) {
                    const check = await importsInEditor(
                        signal,
                        edit.text,
                        [],
                        elementCount + edit.addedElements,
                    );
                    if (check.warnings || !check.imports) {
                        controlWarnings.push(
                            `${edit.kind} ${edit.elementId}: ${check.note ?? check.warnings}`,
                        );
                    }
                }

                const strategies: Array<
                    readonly [
                        string,
                        (localIndex: number, peerIndex: number) => Promise<Hunk[] | undefined>,
                    ]
                > = [
                    ...Object.entries(sim.mergeStrategies).map(
                        ([name, strategy]) =>
                            [
                                name,
                                (localIndex: number, peerIndex: number) =>
                                    Promise.resolve(
                                        strategy(
                                            opened,
                                            edits.P[peerIndex].text,
                                            edits.L[localIndex].text,
                                        ),
                                    ),
                            ] as const,
                    ),
                    ...Object.keys(PAGE_STRATEGIES).map(
                        (name) =>
                            [
                                name,
                                (localIndex: number, peerIndex: number) => {
                                    const text = pageResults.get(
                                        pageKey(name, localIndex, peerIndex),
                                    )?.text;
                                    return Promise.resolve(
                                        text === undefined
                                            ? undefined
                                            : [
                                                  {
                                                      at: 0,
                                                      deleteCount: edits.P[peerIndex].text.length,
                                                      insert: text,
                                                  },
                                              ],
                                    );
                                },
                            ] as const,
                    ),
                ];
                const importChecks = new Map<
                    string,
                    { imports: boolean; warnings?: number; drawn?: boolean }
                >();
                const rows: Array<Record<string, string | number | boolean>> = [];
                const totals: Record<string, Record<string, PairTally>> = {};
                const legacyTotals: Record<string, Record<string, PairTally>> = {};
                const misplacedKinds: Record<string, Record<string, number>> = {};
                const sameElementByKinds: Record<string, Record<string, KindTally>> = {};
                const startedAt = performance.now();
                for (const [localIndex, pairLocal] of edits.L.entries()) {
                    for (const [peerIndex, peer] of edits.P.entries()) {
                        const local = pairLocal;
                        const relation =
                            local.elementId === peer.elementId
                                ? "same"
                                : neighbours.get(local.elementId)?.has(peer.elementId)
                                  ? "adjacent"
                                  : "apart";
                        const legacy = [local.kind, peer.kind].every((kind) =>
                            (LEGACY_PAIR_KINDS as readonly string[]).includes(kind),
                        );
                        const wanted = [
                            ...addedLines(opened, local.text),
                            ...addedLines(opened, peer.text),
                        ];
                        for (const [strategyName, strategy] of strategies) {
                            const madeOnPage = pageResults.get(
                                pageKey(strategyName, localIndex, peerIndex),
                            )?.made;
                            const local = madeOnPage
                                ? { ...pairLocal, text: madeOnPage }
                                : pairLocal;
                            const tallies = [totals, ...(legacy ? [legacyTotals] : [])].map(
                                (byStrategy) =>
                                    ((byStrategy[strategyName] ??= {})[relation] ??= {
                                        pairs: 0,
                                        clean: 0,
                                        placed: 0,
                                        misplaced: 0,
                                        derived: 0,
                                    }),
                            );
                            const kindTally =
                                relation === "same"
                                    ? ((sameElementByKinds[strategyName] ??= {})[
                                          `${local.kind}/${peer.kind} ${classes.get(local.elementId)}`
                                      ] ??= {
                                          pairs: 0,
                                          refused: 0,
                                          bothKept: 0,
                                          clash: {},
                                          misplaced: 0,
                                          notDrawn: 0,
                                          importWarnings: 0,
                                          edgesBroken: 0,
                                          labelsFar: 0,
                                          churned: 0,
                                      })
                                    : undefined;
                            for (const tally of tallies) tally.pairs++;
                            if (kindTally) kindTally.pairs++;
                            const hunks = await strategy(localIndex, peerIndex);
                            let outcome = "conflict";
                            // A refusal leaves the peer's text: the page imports it and drops the local edit.
                            const merged = hunks ? sim.patchText(peer.text, hunks) : peer.text;
                            const wellFormed = isWellFormed(merged);
                            const properties = wellFormed
                                ? propertyOutcomes(opened, local.text, peer.text, merged)
                                : undefined;
                            const lost = properties?.lost ?? ["(does not parse)"];
                            const clash = (properties?.clash ?? []).map(
                                (entry) => `${entry.id}.${entry.property}=${entry.winner}`,
                            );
                            const labelOracle = oracleLabels.get(`${localIndex} ${peerIndex}`);
                            const mergedLabels =
                                labelOracle && lost.some((entry) => entry.endsWith(".di.label"))
                                    ? labelBoxesOf(merged)
                                    : undefined;
                            const labelAsOracle = lost.filter((entry) => {
                                const id = /^\w+:(.+)\.di\.label$/.exec(entry)?.[1];
                                return id !== undefined && sameBox(mergedLabels?.get(id), labelOracle?.get(id));
                            });
                            const checks: Record<string, string | number | boolean> = {
                                lost: listOrDash(lost),
                                clash: listOrDash(clash),
                                ...(labelAsOracle.length ? { labelAsOracle: labelAsOracle.join(",") } : {}),
                            };
                            if (kindTally) {
                                if (!hunks) kindTally.refused++;
                                if (lost.length === 0 && clash.length === 0) kindTally.bothKept++;
                                for (const entry of properties?.clash ?? []) {
                                    const key = `${entry.property}=${entry.winner}`;
                                    kindTally.clash[key] = (kindTally.clash[key] ?? 0) + 1;
                                }
                            }
                            if (hunks) {
                                const lines = new Set(merged.split("\n"));
                                let check = importChecks.get(merged);
                                if (check === undefined && wellFormed) {
                                    check = await importsInEditor(
                                        signal,
                                        merged,
                                        [local.marker, peer.marker].filter(
                                            (marker): marker is string => marker !== undefined,
                                        ),
                                        elementCount + local.addedElements + peer.addedElements,
                                    );
                                    importChecks.set(merged, check);
                                }
                                const imports = check?.imports;
                                const misplacedAny = wellFormed
                                    ? (misplacedElements(opened, local.text, peer.text, merged) ??
                                      [])
                                    : [];
                                // Decision 1: a misplaced flow DI whose merged route is the oracle's is derived.
                                const oracle = oracleRoutes.get(`${localIndex} ${peerIndex}`);
                                const mergedRoutes =
                                    oracle && misplacedAny.length > 0
                                        ? flowRoutes(merged)
                                        : undefined;
                                const isDerived = (id: string) => {
                                    const flowId = id.replace(/_di$/, "");
                                    return (
                                        id.endsWith("_di") &&
                                        oracle?.has(flowId) === true &&
                                        sameRoute(mergedRoutes?.get(flowId), oracle.get(flowId))
                                    );
                                };
                                const derived = misplacedAny.filter(isDerived);
                                const misplaced = misplacedAny.filter((id) => !isDerived(id));
                                for (const tally of tallies) {
                                    tally.clean++;
                                    if (
                                        wellFormed &&
                                        misplaced.length === 0 &&
                                        derived.length === 0
                                    )
                                        tally.placed++;
                                    if (misplaced.length > 0) tally.misplaced++;
                                    else if (derived.length > 0) tally.derived++;
                                }
                                if (misplaced.length > 0) {
                                    const kinds = `${local.kind}/${peer.kind}`;
                                    const byKinds = (misplacedKinds[strategyName] ??= {});
                                    byKinds[kinds] = (byKinds[kinds] ?? 0) + 1;
                                }
                                const edgesTouch = edgesTouchTheirShapes(merged);
                                outcome = [
                                    "clean",
                                    `wf=${wellFormed}`,
                                    `imports=${imports ?? false}`,
                                    `both=${wanted.every((line) => lines.has(line))}`,
                                    `placed=${
                                        wellFormed && misplaced.length === 0 && derived.length > 0
                                            ? "derived"
                                            : wellFormed && misplaced.length === 0
                                    }`,
                                    ...(misplaced.length
                                        ? [`misplaced=${misplaced.join(",")}`]
                                        : []),
                                    ...(derived.length ? [`derived=${derived.join(",")}`] : []),
                                    `edgesTouch=${edgesTouch}`,
                                ].join(" ");
                                const labelsNear = wellFormed && labelsNearTheirShapes(merged);
                                const churn = wellFormed
                                    ? (churnOutsideMergedElements(
                                          opened,
                                          local.text,
                                          peer.text,
                                          merged,
                                      ) ?? -1)
                                    : -1;
                                const gate = sim.admitMerged(
                                    { kind: "merged", text: merged, routesNotDerived: [] },
                                    { base: opened, ours: local.text, theirs: peer.text },
                                );
                                Object.assign(checks, {
                                    drawn: check?.drawn ?? false,
                                    labelsNear,
                                    churn,
                                    warnings: check?.warnings ?? 0,
                                    gate,
                                });
                                if (kindTally) {
                                    if (misplaced.length > 0) kindTally.misplaced++;
                                    if (!check?.drawn) kindTally.notDrawn++;
                                    if (check?.warnings) kindTally.importWarnings++;
                                    if (!edgesTouch) kindTally.edgesBroken++;
                                    if (!labelsNear) kindTally.labelsFar++;
                                    if (churn !== 0) kindTally.churned++;
                                }
                            }
                            const pageNote = pageResults.get(
                                pageKey(strategyName, localIndex, peerIndex),
                            )?.note;
                            rows.push({
                                local: `${local.kind} ${local.elementId}`,
                                peer: `${peer.kind} ${peer.elementId}`,
                                relation,
                                ...(relation === "same"
                                    ? { element: classes.get(local.elementId) ?? "missing" }
                                    : {}),
                                strategy: strategyName,
                                outcome,
                                ...checks,
                                ...(pageNote ? { page: pageNote } : {}),
                            });
                        }
                    }
                }
                console.log(
                    `PEER_PAIRS_RESULT ${JSON.stringify({
                        model: modelName,
                        controlsTouch,
                        controlsLabelsFar,
                        controlWarnings,
                        edits: edits.L.length,
                        editsByKind: Object.fromEntries(
                            Object.entries(targets).map(([kind, ids]) => [kind, ids.length]),
                        ),
                        importsChecked: importChecks.size,
                        pageS,
                        mergeAndCheckS: Math.round((performance.now() - startedAt) / 1000),
                        totals,
                        legacyTotals,
                        misplacedKinds,
                        sameElementByKinds,
                        rows,
                    })}`,
                );
                expect(controlsTouch).toBe(true);
            },
        );

        it("names the lines our export changes in a foreign-serialized raw 500-node model", async ({
            signal,
        }) => {
            const foreign = await sim.foreignSerialization(await sourceXmlOf("medium500raw"));
            const ours = await ourSerialization(signal, foreign, readyTimeoutFor("medium500raw"));
            const changes = sim.lineChanges(foreign, ours) ?? [];
            const addedByTag: Record<string, number> = {};
            for (const line of changes.flatMap((change) => change.added)) {
                const tag = /<([\w:]+)/.exec(line)?.[1] ?? "?";
                addedByTag[tag] = (addedByTag[tag] ?? 0) + 1;
            }
            const sampleOf = (tag: string) =>
                changes.find((change) => change.added.some((line) => line.includes(tag)));
            console.log(
                `PEER_PAIRS_SERIALIZATION ${JSON.stringify({
                    changedRuns: changes.length,
                    changedLines: changes.reduce(
                        (sum, change) => sum + Math.max(change.added.length, change.removed.length),
                        0,
                    ),
                    addedByTag,
                    samples: [
                        sampleOf("serviceTask"),
                        sampleOf("BPMNShape"),
                        sampleOf("definitions"),
                    ],
                })}`,
            );
            expect(changes.length).toBeGreaterThan(0);
        }, 120_000);
    },
);
