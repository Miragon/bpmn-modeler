import type { CrossingEditSides, CrossingEditVerdict, Hunk } from "@miragon/bpmn-modeler-shared";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { commands } from "vitest/browser";

import {
    bothEditsPlayed,
    playedXml,
    type PlayingModeler,
    playOrder,
} from "../testing/bothEditsPlayed";
import { carriedLocalEdits } from "../testing/carriedEdits";
import { type CrossingCounts, criteriaViolations } from "../testing/crossingCriteria";
import type { OpEffect } from "../testing/crossingOps";
import {
    mulberry32,
    type OpKind,
    type OpMix,
    parseSeeds,
    planRun,
    scheduleDigest,
    type TargetFocus,
    TIMED_MIX,
    type TimedOp,
} from "../testing/crossingSchedule";
import type { EmulatedExtensionHost, PageWriteRecord } from "../testing/emulatedExtensionHost";
import { flowsOnPlay, misplacedOffPlay, routesOf } from "../testing/flowRoutes";
import type { ImportLog } from "../testing/importLog";
import { type ElementMergeCounts, elementMergeViolations } from "../testing/crossingCriteria";
import { labelsOffPlay, labelsOffPlays, newFarLabels } from "../testing/labelBounds";
import { emptyLabelTally, type LabelTally, labelWords, tallyLabels } from "../testing/labelTally";
import type { HeldText } from "../testing/landingOrder";
import {
    edgesTouchTheirShapes,
    elementTexts,
    isWellFormed,
    misplacedElements,
    withoutLabels,
} from "../testing/mergedModel";
import { changedFacts, type ElementFacts, elementFacts } from "../testing/modelFacts";
import { type ModelGraph, modelGraph } from "../testing/modelGraph";
import { NOTICE_DELAY_MS } from "../testing/noticeFold";
import { type PairRow, pairLines } from "../testing/pairLines";
import type { Relation } from "../testing/placementOracle";
import { judgedHistory, movesPlayed, shapeMoves, type WithPage } from "../testing/playedRoutes";
import {
    bothChangedVerdicts,
    emptyPropertyTally,
    propertyOutcomes,
    type PropertyTally,
    tallyProperties,
} from "../testing/propertyOutcomes";
import {
    crossedBy,
    measuredUnder,
    offCanvasMs,
    shownAfterMs,
    type Spread,
    spreadOf,
} from "../testing/runTiming";
import type { Quiescence } from "../testing/syncTiming";
import type { WebviewUnderTest } from "../testing/webviewUnderTest";

/**
 * How often a live-sync peer's write crosses a local edit and what becomes of
 * it, in real time. It runs the real webview against the emulated extension
 * host with simulated peers, 20 ms latency each way and designIQ's saves, so
 * it is skipped unless VITE_PEER_SIM=1 and needs an otherwise idle machine: a
 * busy one delays the timers and changes the crossings. From the repository
 * root:
 *
 *   VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^small-n4-P3s-ours-clustered$' VITE_PEER_SIM_SEEDS=1 \
 *     corepack yarn vitest run --project bpmn-webview-browser --silent=false \
 *     apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts
 *
 * `corepack yarn workspace @miragon/bpmn-modeler-webview test:crossing` runs
 * this file alone; the nightly workflow `crossing-sim.yml` runs it so.
 *
 * - VITE_PEER_SIM_ONLY: a regex on the configuration names,
 *   `<model>-n<people>-P<seconds between a peer's writes>s-<peer serializer>`
 *   and `-clustered` where the people work near each other
 *   (`crossingSchedule.ts`, `TargetFocus`); all of them when unset. The
 *   baseline is '^(small|medium500|large2000)-n[24]-P(3|10)s-ours$'.
 *   '^pairs$' runs the timing-free pairs of edits instead and logs
 *   `PEER_PAIRS_RESULT` per model: a move, rename, append, flow label, bend
 *   point, first extension element, documentation, attribute, label move or
 *   added property item on each element it applies to, merged with every
 *   other by each strategy and, for `ourHost`, its gate; the four pair models
 *   took 6 min together.
 * - VITE_PEER_SIM_SEEDS: the seeds, `1,2,3,4,5` by default, a range as `0-30`;
 *   each one run per configuration.
 * - VITE_PEER_SIM_DURATION_MS: how long each run edits, 60000 by default; a
 *   local edit comes every 3 s on average.
 * - VITE_PEER_SIM_KINDS: the edit kinds, comma-separated, `TIMED_MIX`'s by
 *   default; `rename` replays the runs before the structural edits.
 * - VITE_PEER_SIM_MERGE: `0` has the host drop a write made against a replaced
 *   revision, as before the host merged it and as IntelliJ still does.
 * - VITE_PEER_SIM_PAIR_MODELS: the pairs' models, comma-separated: `small`,
 *   `gateway`, `lanes` and `unnamed` (`__fixtures__/pairModels.ts`, whose
 *   unnamed events and flows get a label from a rename); `small` by default.
 * - VITE_PEER_SIM_OUT: a folder, relative to apps/bpmn-webview, that gets each
 *   run's result as `<config>-seed<seed>.json`, each pairs model's as
 *   `pairs-<model>.json`.
 *
 * Every person draws edits from `TIMED_MIX`: the local one through bpmn-js,
 * the peers as the text the same edit writes (`crossingOps.ts`). A run is
 * judged by the facts each edit must leave (`placementOracle.ts`) and fails on
 * the epic's Stage A criteria (`crossingCriteria.ts`), with a loss visible
 * only where a shown notice names it. One person's edits are judged in the
 * order they were made (`landingOrder.ts`). Counts of losses stay report-only: they
 * depend on timing. Undo is measured as imports per minute that emptied a
 * non-empty command stack and the undo steps held at each local edit; at the end
 * an undo of everything the page can undo may revert only the page's own
 * edits since its last import.
 *
 * Dropped writes are merged offline by designIQ's line merges (`lineMerge`,
 * `webCanvas`, `liveHost`) and ours (`ourHost`: `mergeCrossingEditDerivingRoutes`
 * before the host's gate, refusing where it names a route it could not derive),
 * each merge checked by the facts of both sides' edits and by an import in our
 * editor. A flow's DI that differs from both sides counts as `derived`, not
 * misplaced, where both edits moved its ends or one moved an end and the other
 * bent it, and its route is the one bpmn-js lays playing both edits. Where the
 * element merge wrote the text, a label is judged only against the play
 * (`labelsOffPlay`), as that merge lays it as bpmn-js does rather than as
 * either side had it.
 *
 * Every merged label is judged against one bpmn-js that plays both edits
 * (`bothEditsPlayed.ts`, `labelBounds.ts`): displaced where its centre x or
 * its top is more than 1 px off, resized where only its size is, unmatched
 * where only the merge holds it, missing where only the play does, far where
 * it lies more than 20 px from its owner and neither side had it so. A pair
 * plays the peer's edit first, a bend before a move, and tallies `ourHost`
 * once more for the merges its gate admits (`ourHost+gate`). A timed run's
 * merged write plays the local edits it carried (`carriedEdits.ts`) on the
 * peer's text; where a carried bend meets a peer's move of the flow's end, the
 * labels of the flow and its ends are placed by a play of the bend first, on
 * the merge's base. Report-only on the line merge's path.
 *
 * A route the merge derived is no side's text, so every oracle asks one
 * judgement of it (`playedRoutes.ts`): it is right where it equals the route
 * one bpmn-js lays after both changes, ±1 px, and holds every bend a side drew,
 * which bpmn-js may drop. Such a bend counts as kept and lands with the write
 * that re-laid it (`derived`), and its edge is not misplaced; otherwise a local
 * bend is lost and the edge judged as any other (`routesOffPlay`,
 * `bendsDropped`).
 *
 * The pairs judge what VS Code writes: on the element merge's path, where the
 * line merge refused the same lines, each label against the play; on every
 * path each property of the elements both sides changed
 * (`bothChangedVerdicts`). They fail on `elementMergeViolations`. Each result
 * holds the D, S and different-elements lines (`pairLines.ts`).
 *
 * The page, the emulated host and the peers share one thread, so a large
 * model plays its edits late (`loopDelayMs`), crosses more of the peers'
 * writes at once than people would (`peerWritesCrossed`), and its latencies
 * measure the simulation: past `LOOP_DELAY_LIMIT_MS` they read "not
 * measurable" (`runTiming.ts`). Read latency from the 500-node model.
 *
 * Each run logs one `PEER_SIM_RESULT {json}` line. Its `usedJSHeapSizeMB` is
 * stale and bucketed unless Chromium starts with --enable-precise-memory-info,
 * which the command above does not set. A run takes its duration plus the
 * boots, the settle and the judging: one 60 s run on the small model took
 * about 75 s, a 20 s run on the 2000-node model 29 s (measured on a loaded
 * machine). 600 local edits, about 30 runs of 60 s, take about 40 minutes per
 * configuration.
 */

const SIM_ENABLED = import.meta.env.VITE_PEER_SIM === "1";
const DURATION_MS = Number(import.meta.env.VITE_PEER_SIM_DURATION_MS ?? 60_000);
const SEEDS = parseSeeds(String(import.meta.env.VITE_PEER_SIM_SEEDS ?? "1,2,3,4,5"));
const ONLY = new RegExp(String(import.meta.env.VITE_PEER_SIM_ONLY ?? ""));
const HOST_MERGES = import.meta.env.VITE_PEER_SIM_MERGE !== "0";
const OUT_DIR: string | undefined = import.meta.env.VITE_PEER_SIM_OUT || undefined;
const MIX: OpMix = mixOf(import.meta.env.VITE_PEER_SIM_KINDS);

// VS Code's webview postMessage hop to the extension host and back is a few
// ms on an idle machine; 20 ms each way is a conservative stand-in.
const LATENCY = { hostToWebviewMs: 20, webviewToHostMs: 20 };
const LOCAL_MEAN_MS = 3000;

// Every model but medium500raw opens as our webview writes it; medium500raw
// opens the generator's text, whose Camunda attribute order our first export rewrites.
type ModelName = "small" | "medium500" | "medium500raw" | "large2000";
type PeerSerializer = "ours" | "foreign";
// `small` is the timed runs' small model; the others are `__fixtures__/pairModels.ts`.
const PAIR_MODEL_NAMES = ["small", "gateway", "lanes", "unnamed"] as const;
type PairModelName = (typeof PAIR_MODEL_NAMES)[number];

function pairModelsOf(list: string): PairModelName[] {
    const names = list
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name.length > 0);
    const unknown = names.filter((name) => !(PAIR_MODEL_NAMES as readonly string[]).includes(name));
    if (unknown.length > 0) {
        throw new Error(
            `VITE_PEER_SIM_PAIR_MODELS names ${unknown.join(", ")}; the pair models are ${PAIR_MODEL_NAMES.join(", ")}`,
        );
    }
    return names as PairModelName[];
}

const PAIR_MODELS = pairModelsOf(String(import.meta.env.VITE_PEER_SIM_PAIR_MODELS ?? "small"));

interface SimConfig {
    readonly name: string;
    readonly model: ModelName;
    readonly people: number;
    readonly peerMeanMs: number;
    readonly serializer: PeerSerializer;
    readonly focus: TargetFocus;
}

function mixOf(kinds: string | undefined): OpMix {
    if (!kinds) return TIMED_MIX;
    return Object.fromEntries(
        kinds.split(",").map((kind) => [kind.trim(), TIMED_MIX[kind.trim() as OpKind] ?? 1]),
    );
}

function config(
    model: ModelName,
    people: number,
    peerMeanMs: number,
    serializer: PeerSerializer,
    focus: TargetFocus = "uniform",
): SimConfig {
    // Uniform keeps the name it had before clustered targets, so a baseline's name keeps its meaning.
    const suffix = focus === "uniform" ? "" : `-${focus}`;
    return {
        name: `${model}-n${people}-P${peerMeanMs / 1000}s-${serializer}${suffix}`,
        model,
        people,
        peerMeanMs,
        serializer,
        focus,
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
    config("small", 4, 3000, "ours", "clustered"),
    config("medium500", 4, 3000, "ours", "clustered"),
    config("large2000", 4, 3000, "ours", "clustered"),
].filter((candidate) => ONLY.test(candidate.name));

// A large model takes seconds to draw; the small one boots within the harness's default.
function readyTimeoutFor(model: ModelName): number | undefined {
    return model === "small" ? undefined : 60_000;
}

// The page imports a merged 2000-node text in about a second; a run's last writes may queue several.
function settleTimeoutFor(model: ModelName): number {
    return model === "small" ? 15_000 : 60_000;
}

// Loaded only once a simulation runs, so a skipped file loads no webview, no bpmn-js and no generator.
async function loadSimulation() {
    const [
        shared,
        crossingEdit,
        flowRouteLayout,
        fixture,
        lineMerge,
        peerEdits,
        syncTiming,
        webviewUnderTest,
        composition,
        crossingOps,
        placementOracle,
        landingOrder,
        importLog,
        pairModels,
        mergedTextGate,
    ] = await Promise.all([
        import("@miragon/bpmn-modeler-shared"),
        import("@miragon/bpmn-modeler-shared/crossingEdit"),
        import("@miragon/bpmn-modeler-core/flowRouteLayout"),
        import("../__fixtures__/c7-order-process"),
        import("../testing/lineMerge"),
        import("../testing/peerEdits"),
        import("../testing/syncTiming"),
        import("../testing/webviewUnderTest"),
        import("./bootstrap"),
        import("../testing/crossingOps"),
        import("../testing/placementOracle"),
        import("../testing/landingOrder"),
        import("../testing/importLog"),
        import("../__fixtures__/pairModels"),
        import("../testing/mergedTextGate"),
    ]);
    const routeLayout = new flowRouteLayout.BpmnJsFlowRouteLayout();
    const ourMerge = (sides: CrossingEditSides) =>
        crossingEdit.mergeCrossingEditDerivingRoutes(sides, routeLayout);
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
            // What VS Code and the standalone app merge, before their gate
            ourHost: (base: string, current: string, next: string) => {
                const merge = ourMerge({ base, ours: next, theirs: current });
                if (merge.kind === "alreadyMerged") return [];
                return merge.kind === "merged" && merge.routesNotDerived.length === 0
                    ? [{ at: 0, deleteCount: current.length, insert: merge.text }]
                    : undefined;
            },
        } satisfies Record<string, MergeStrategy>,
        smallModelXml: fixture.C7_ORDER_PROCESS_XML,
        pairModelXml: {
            small: fixture.C7_ORDER_PROCESS_XML,
            gateway: pairModels.GATEWAY_DETAILED_PAIRS_XML,
            lanes: pairModels.LANES_PAIRS_XML,
            unnamed: pairModels.UNNAMED_PAIRS_XML,
        } satisfies Record<PairModelName, string>,
        foreignSerialization: peerEdits.foreignSerialization,
        pause: syncTiming.pause,
        untilQuiescent: syncTiming.untilQuiescent,
        WebviewUnderTest: webviewUnderTest.WebviewUnderTest,
        bootstrap: composition.bootstrap,
        applyLocalEdit: crossingOps.applyLocalEdit,
        applyPeerEdit: crossingOps.applyPeerEdit,
        withSeededRandom: crossingOps.withSeededRandom,
        /** The verdict of the host's gate on `ourHost`'s merge of the sides, and whether the element merge wrote it. */
        ourHostGate: (
            sides: CrossingEditSides,
        ): { verdict: CrossingEditVerdict; byElement: boolean } | undefined => {
            const merge = ourMerge(sides);
            if (merge.kind === "alreadyMerged") return { verdict: "admitted", byElement: false };
            return merge.kind === "merged"
                ? {
                      verdict: mergedTextGate.admitMergedBpmn(merge, sides),
                      byElement: merge.byElement === true,
                  }
                : undefined;
        },
        isSkipped: crossingOps.isSkipped,
        holds: crossingOps.holds,
        judgePlacement: placementOracle.judgePlacement,
        inLandingOrder: landingOrder.inLandingOrder,
        deletesAppended: landingOrder.deletesAppended,
        isKept: placementOracle.isKept,
        relationOf: placementOracle.relationOf,
        visibilityOf: placementOracle.visibilityOf,
        driftBetween: placementOracle.driftBetween,
        unexplained: placementOracle.unexplained,
        ImportLog: importLog.ImportLog,
    };
}

type MergeStrategy = (base: string, current: string, next: string) => Hunk[] | undefined;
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

interface CommandStack {
    canUndo(): boolean;
    undo(): void;
}

type FactsOf = (text: string) => ReadonlyMap<string, ElementFacts>;

interface LocalRecord {
    readonly op: TimedOp;
    /** The first of the document's texts the edit could reach. */
    readonly historyFrom: number;
    /** How many imports the page had begun when the edit was made. */
    readonly importsBefore: number;
    /** The edits the page could undo when this one was made. */
    readonly undoDepth: number;
    readonly madeAt: number;
    readonly effect: OpEffect;
    /** Seeds the edit's random ids, so a replay of it makes the same ones. */
    readonly randomSeed: number;
}

interface PeerRecord {
    readonly op: TimedOp;
    readonly historyFrom: number;
    readonly effect: OpEffect;
    /** `performance.now()` when the host took the write. */
    readonly at: number;
    readonly revision: number;
    readonly retries: number;
}

interface FileReceipt {
    readonly at: number;
    readonly revision: number;
}

interface OpenedModel {
    readonly sourceXml: string;
    readonly sourceAsOurs: string;
    readonly sourceAsForeign: string;
    readonly openedXml: string;
}

interface TimedRun {
    readonly host: EmulatedExtensionHost;
    readonly imports: ImportLog;
    readonly locals: readonly LocalRecord[];
    readonly peers: readonly PeerRecord[];
    readonly skipped: readonly string[];
    readonly receipts: readonly FileReceipt[];
    readonly elementCount: number;
    readonly startedAt: number;
    /** Milliseconds from the start until the run settled. */
    readonly endedAfter: number;
    readonly quiescence: Quiescence;
    readonly final: string;
    readonly canvas: string;
    readonly undone: number;
    readonly undoReverts: readonly string[];
    readonly foreignSerializeMs: readonly number[];
    /** How late each edit was played, in milliseconds. */
    readonly loopDelays: readonly number[];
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
    readonly source: "droppedSync" | "droppedFlush";
    readonly local: readonly OpEffect[];
    readonly peer: readonly OpEffect[];
    readonly sameElement: boolean;
    readonly attempts: Record<MergeStrategyName, MergeAttempt>;
    readonly note?: string;
}

/** Changed lines between two texts; past the line diff's bound, a negative count of the lines `after` adds. */
function churnLines(before: string, after: string): number {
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
    return changes.reduce(
        (sum, change) => sum + Math.max(change.removed.length, change.added.length),
        0,
    );
}

function countBy<T>(items: readonly T[], key: (item: T) => string): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1;
    return counts;
}

// Chromium reports a stale, bucketed figure unless launched with
// --enable-precise-memory-info; --js-flags=--expose-gc collects first.
function usedHeapMB(): number | undefined {
    (globalThis as { gc?: () => void }).gc?.();
    const { memory } = performance as Performance & { memory?: { usedJSHeapSize: number } };
    return memory && Math.round(memory.usedJSHeapSize / 2 ** 20);
}

/** Parses each text once per run: the judging reads the document's history several times. */
function factsCache(): FactsOf {
    const cache = new Map<string, ReadonlyMap<string, ElementFacts>>();
    return (text) => {
        let facts = cache.get(text);
        if (!facts) {
            facts = elementFacts(text) ?? new Map();
            cache.set(text, facts);
        }
        return facts;
    };
}

function holdsAll(facts: ReadonlyMap<string, ElementFacts>, effect: OpEffect): boolean {
    return effect.expects.every((expectation) => sim.holds(facts, expectation));
}

/**
 * The last text the document held at `revision`, from its whole history: the
 * host's own `textAt` forgets as the core does, which the analysis must not.
 */
function lastHeldText(host: EmulatedExtensionHost, revision: number): string | undefined {
    return host.history.findLast((version) => version.revision === revision)?.text;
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

async function exportOf(webview: WebviewUnderTest): Promise<string> {
    return (await webview.surface.get<XmlSaver>("bpmnjs").saveXML({ format: true })).xml ?? "";
}

/** Whether `xml` imports in our editor without an error and keeps the facts of `effects`. */
async function importsWith(
    signal: AbortSignal,
    xml: string,
    effects: readonly OpEffect[],
    readyTimeoutMs?: number,
): Promise<{ imports: boolean; note?: string }> {
    // Outside the try: its catch would record a timed-out run's abort as a failed import.
    signal.throwIfAborted();
    let checker: WebviewUnderTest | undefined;
    try {
        checker = await sim.WebviewUnderTest.boot(sim.bootstrap, { xml, readyTimeoutMs });
        const facts = elementFacts(await exportOf(checker)) ?? new Map();
        const missing = effects.filter((effect) => !holdsAll(facts, effect));
        const errors = checker.host.loggedErrors.map((message) => message.slice(0, 120));
        const imports = missing.length === 0 && errors.length === 0;
        const note = imports
            ? undefined
            : `missing ${missing.map((effect) => effect.edit.tag).join(" ")}, errors ${errors.join(" | ")}`;
        return { imports, note };
    } catch (error) {
        return { imports: false, note: String(error).slice(0, 160) };
    } finally {
        checker?.dispose();
    }
}

async function openModel(simConfig: SimConfig, signal: AbortSignal): Promise<OpenedModel> {
    const sourceXml = await sourceXmlOf(simConfig.model);
    const sourceAsOurs = await ourSerialization(
        signal,
        sourceXml,
        readyTimeoutFor(simConfig.model),
    );
    return {
        sourceXml,
        sourceAsOurs,
        sourceAsForeign: await sim.foreignSerialization(sourceXml),
        openedXml: simConfig.model === "medium500raw" ? sourceXml : sourceAsOurs,
    };
}

/** Plays `plan` in real time on a webview opened on `openedXml`, then settles and undoes everything. */
async function playTimed(
    simConfig: SimConfig,
    seed: number,
    openedXml: string,
    plan: readonly TimedOp[],
    signal: AbortSignal,
): Promise<TimedRun> {
    signal.throwIfAborted();
    const webview = await sim.WebviewUnderTest.boot(sim.bootstrap, {
        xml: openedXml,
        designIqSaves: true,
        latency: LATENCY,
        readyTimeoutMs: readyTimeoutFor(simConfig.model),
        crossingEdits: HOST_MERGES ? "merge" : "drop",
    });
    const { host, surface } = webview;
    await sim.pause(500);
    const elementCount = surface.get<ElementRegistry>("elementRegistry").getAll().length;
    const imports = new sim.ImportLog(surface, host);
    const receipts: FileReceipt[] = [];
    const onMessage = (event: MessageEvent): void => {
        const data = event.data as { type?: string; documentRevision?: number };
        if (data?.type === "BpmnFileQuery") {
            receipts.push({ at: performance.now(), revision: data.documentRevision ?? 0 });
        }
    };
    window.addEventListener("message", onMessage, true);

    const locals: LocalRecord[] = [];
    const peers: PeerRecord[] = [];
    const skipped: string[] = [];
    const foreignSerializeMs: number[] = [];
    const loopDelays: number[] = [];
    const startedAt = performance.now();
    try {
        for (const [index, op] of plan.entries()) {
            // A late edit waits a turn too, so the messages due before it arrive first.
            const plannedAt = startedAt + op.at;
            await sim.pause(Math.max(0, plannedAt - performance.now()));
            signal.throwIfAborted();
            loopDelays.push(Math.max(0, performance.now() - plannedAt));
            if (op.actor === 0) {
                const record = makeLocal(webview, imports, op, seed * 1_000 + index);
                if (sim.isSkipped(record)) skipped.push(`${op.tag} ${record.skipped}`);
                else locals.push({ ...record, madeAt: performance.now() - startedAt });
            } else {
                const record = await writePeer(host, op, simConfig.serializer, foreignSerializeMs);
                if (sim.isSkipped(record)) skipped.push(`${op.tag} ${record.skipped}`);
                else peers.push(record);
            }
        }
        const quiescence = await sim.untilQuiescent(
            webview,
            () => imports.representedRevision,
            settleTimeoutFor(simConfig.model),
        );
        // A drop of the last writes opens its notice only after the fold's delay.
        await sim.pause(NOTICE_DELAY_MS);
        const endedAfter = performance.now() - startedAt;
        const final = host.text;
        const canvas = await exportOf(webview);
        const undo = await undoAll(webview, imports, locals, seed);
        return {
            host,
            imports,
            locals,
            peers,
            skipped,
            receipts,
            elementCount,
            startedAt,
            endedAfter,
            quiescence,
            final,
            canvas,
            ...undo,
            foreignSerializeMs,
            loopDelays,
        };
    } finally {
        window.removeEventListener("message", onMessage, true);
        webview.dispose();
    }
}

function makeLocal(
    webview: WebviewUnderTest,
    imports: ImportLog,
    op: TimedOp,
    randomSeed: number,
): Omit<LocalRecord, "madeAt"> | { readonly skipped: string } {
    const historyFrom = webview.host.history.length;
    const importsBefore = imports.records.length;
    const undoDepth = imports.undoDepth;
    const outcome = sim.applyLocalEdit(webview.surface, op, mulberry32(randomSeed));
    return sim.isSkipped(outcome)
        ? outcome
        : { op, historyFrom, importsBefore, undoDepth, effect: outcome, randomSeed };
}

/** A peer edits the document as it stands; designIQ's room would merge a write that landed meanwhile. */
async function writePeer(
    host: EmulatedExtensionHost,
    op: TimedOp,
    serializer: PeerSerializer,
    foreignSerializeMs: number[],
): Promise<PeerRecord | { readonly skipped: string }> {
    for (let retries = 0; ; retries++) {
        const text = host.text;
        const outcome = sim.applyPeerEdit(text, op);
        if (sim.isSkipped(outcome)) return outcome;
        const serializeFrom = performance.now();
        const next =
            serializer === "foreign" ? await sim.foreignSerialization(outcome.text) : outcome.text;
        if (serializer === "foreign") foreignSerializeMs.push(performance.now() - serializeFrom);
        if (host.text !== text && retries < 5) continue;
        const historyFrom = host.history.length;
        host.peerWrite(next);
        return {
            op,
            historyFrom,
            effect: outcome.effect,
            at: performance.now(),
            revision: host.revision,
            retries,
        };
    }
}

/**
 * Undoes all the page can undo after one closing local edit the document
 * never gets, so the undo has something to undo even where the run ended in
 * an import. Names the facts the undo changed beyond the page's own edits
 * since its last import.
 */
async function undoAll(
    webview: WebviewUnderTest,
    imports: ImportLog,
    locals: readonly LocalRecord[],
    seed: number,
): Promise<{ undone: number; undoReverts: string[] }> {
    webview.host.holdPageWrites();
    const target = modelGraph(webview.host.text).nodes[0]?.id ?? "";
    const closing = makeLocal(
        webview,
        imports,
        { tag: "L_undo", actor: 0, kind: "rename", target, dy: 0, at: 0 },
        seed,
    );
    const before = await exportOf(webview);
    const commandStack = webview.surface.get<CommandStack>("commandStack");
    let undone = 0;
    for (; commandStack.canUndo() && undone < 1_000; undone++) commandStack.undo();
    const after = await exportOf(webview);
    // A patch keeps the steps the peer's change does not touch, so an edit from before it may be undone too.
    const undoableFrom = imports.undoableFrom;
    const own = [...locals, ...(sim.isSkipped(closing) ? [] : [closing])].filter(
        (record) => record.importsBefore >= undoableFrom,
    );
    const reverts = sim.unexplained(
        changedFacts(elementFacts(before) ?? new Map(), elementFacts(after) ?? new Map()),
        own.map((record) => record.effect),
    );
    return { undone, undoReverts: reverts.map(({ id, fact }) => `${id} ${fact}`) };
}

/**
 * The first of `writes` that carried the local edit; for the delete of an
 * appended task one after the write that carried the append, as every text
 * before that lacks the task too.
 */
function carrierOf(
    run: TimedRun,
    record: LocalRecord,
    writes: readonly PageWriteRecord[],
    factsOf: FactsOf,
): PageWriteRecord | undefined {
    const append = run.locals.find((other) => sim.deletesAppended(record.effect, other.effect));
    const madeAt = run.startedAt + record.madeAt;
    const from = append
        ? Math.max(madeAt, carrierOf(run, append, writes, factsOf)?.at ?? Infinity)
        : madeAt;
    return writes.find(
        ({ at, content }) => at >= from && holdsAll(factsOf(content), record.effect),
    );
}

const CLOSENESS: readonly Relation[] = ["same", "adjacent", "different"];

/**
 * What became of a lost local edit: the first page write that carried it,
 * the peer writes that reached the document between the revision that write
 * was made on and the host taking it, and how the user learnt of it. A loss
 * no write carried crossed nothing it can be classified by.
 */
function lossOf(run: TimedRun, record: LocalRecord, graph: ModelGraph, factsOf: FactsOf) {
    const carrier = carrierOf(run, record, run.host.pageWrites, factsOf);
    const crossing = carrier ? crossedBy(carrier, run.peers) : [];
    const relations = crossing.map((peer) => sim.relationOf(record.effect, peer.effect, graph));
    const relation: Relation | "unclassified" = carrier
        ? (CLOSENESS.find((candidate) => relations.includes(candidate)) ?? "different")
        : "unclassified";
    return {
        tag: record.op.tag,
        kind: record.op.kind,
        target: record.op.target,
        relation,
        visibility: sim.visibilityOf(record.effect, run.host.droppedWrites, run.host.notices),
        cause: carrier ? `${carrier.via} ${carrier.outcome}` : "never sent",
        crossedBy: crossing.map((peer) => `${peer.op.kind} ${peer.op.target}`),
        madeAt: Math.round(record.madeAt),
    };
}

function judgeRun(opened: string, run: TimedRun, history: readonly HeldText[], factsOf: FactsOf) {
    const { host } = run;
    const graph = modelGraph(run.final);
    const verdict = sim.judgePlacement(
        opened,
        run.final,
        sim.inLandingOrder(
            [
                ...run.locals,
                ...run.peers.map((record) => ({ ...record, madeAt: record.at - run.startedAt })),
            ],
            history,
            factsOf,
        ),
        history,
        host.pageWrites.map((write) => write.content),
        factsOf,
    );
    const localByEffect = new Map(run.locals.map((record) => [record.effect, record]));
    const localVerdicts = verdict.ops.filter((op) => op.effect.edit.actor === 0);
    const losses = localVerdicts.flatMap((op) => {
        const record = localByEffect.get(op.effect);
        return op.verdict === "lost" && record ? [lossOf(run, record, graph, factsOf)] : [];
    });
    const canvasDrift = sim.driftBetween(run.final, run.canvas);
    const countOf = <T>(items: readonly T[], keep: (item: T) => boolean) =>
        items.filter(keep).length;
    const counts: CrossingCounts = {
        made: localVerdicts.length,
        kept: countOf(localVerdicts, (op) => sim.isKept(op.verdict)),
        superseded: countOf(localVerdicts, (op) => op.verdict === "superseded"),
        lost: losses.length,
        sameLost: countOf(losses, (loss) => loss.relation === "same"),
        adjacentLost: countOf(losses, (loss) => loss.relation === "adjacent"),
        // A loss no crossing explains counts against C2.
        differentLost: countOf(
            losses,
            (loss) => loss.relation === "different" || loss.relation === "unclassified",
        ),
        silentLost: countOf(losses, (loss) => loss.visibility === "silent"),
        coveredLost: countOf(losses, (loss) => loss.visibility === "covered"),
        peerLost: countOf(verdict.ops, (op) => op.effect.edit.actor !== 0 && op.verdict === "lost"),
        partial: countOf(verdict.ops, (op) => op.verdict === "partial"),
        phantom: verdict.phantom.length,
        canvasDrift: canvasDrift.length + (run.quiescence.settled ? 0 : 1),
        importErrors: countOf(run.imports.records, (record) => record.error !== undefined),
        pageErrors: host.loggedErrors.length,
        undoRevertsPeer: run.undoReverts.length,
        // A write merged but for a part is one crossing, though it is in both lists.
        crossings: countOf(
            host.pageWrites,
            ({ outcome }) => outcome === "merged" || outcome === "dropped",
        ),
    };
    const keptLocals = localVerdicts.flatMap((op) =>
        sim.isKept(op.verdict) ? (localByEffect.get(op.effect) ?? []) : [],
    );
    return { verdict, losses, canvasDrift, counts, keptLocals };
}

function tryMerges(
    base: string,
    theirs: string,
    ours: string,
    wanted: readonly OpEffect[],
): Record<MergeStrategyName, MergeAttempt> {
    const attempts = {} as Record<MergeStrategyName, MergeAttempt>;
    for (const [name, strategy] of Object.entries(sim.mergeStrategies) as Array<
        [MergeStrategyName, MergeStrategy]
    >) {
        const hunks = strategy(base, theirs, ours);
        if (!hunks) {
            attempts[name] = { clean: false };
            continue;
        }
        const merged = sim.patchText(theirs, hunks);
        const facts = elementFacts(merged);
        attempts[name] = {
            clean: true,
            wellFormed: isWellFormed(merged),
            bothChanges: facts !== undefined && wanted.every((effect) => holdsAll(facts, effect)),
            merged,
        };
    }
    return attempts;
}

/** Each write the host dropped, merged offline by every strategy and imported where clean. */
async function offlineMerges(
    run: TimedRun,
    graph: ModelGraph,
    factsOf: FactsOf,
    signal: AbortSignal,
    readyTimeoutMs: number | undefined,
): Promise<MergeCase[]> {
    const cases: MergeCase[] = [];
    for (const write of run.host.droppedWrites) {
        // Without the merge, no later write of the page lands at a revision it dropped at.
        const base = write.base ?? lastHeldText(run.host, write.documentRevision ?? 0);
        if (!base) continue;
        const [baseFacts, ourFacts, theirFacts] = [base, write.content, write.hostText].map(
            factsOf,
        );
        const carried = (facts: ReadonlyMap<string, ElementFacts>, effect: OpEffect) =>
            holdsAll(facts, effect) && !holdsAll(baseFacts, effect);
        const local = run.locals
            .map((record) => record.effect)
            .filter((effect) => carried(ourFacts, effect));
        const peer = run.peers
            .map((record) => record.effect)
            .filter((effect) => carried(theirFacts, effect));
        cases.push({
            source: write.via === "sync" ? "droppedSync" : "droppedFlush",
            local,
            peer,
            sameElement: local.some((ours) =>
                peer.some((theirs) => sim.relationOf(ours, theirs, graph) === "same"),
            ),
            attempts: tryMerges(base, write.hostText, write.content, [...local, ...peer]),
            note: write.reason,
        });
    }
    const importChecks = new Map<string, { imports: boolean; note?: string }>();
    for (const mergeCase of cases) {
        for (const attempt of Object.values(mergeCase.attempts)) {
            if (!attempt.clean || !attempt.wellFormed || !attempt.merged) continue;
            let check = importChecks.get(attempt.merged);
            if (!check) {
                check = await importsWith(
                    signal,
                    attempt.merged,
                    [...mergeCase.local, ...mergeCase.peer],
                    readyTimeoutMs,
                );
                importChecks.set(attempt.merged, check);
            }
            attempt.imports = check.imports;
            attempt.importNote = check.note;
        }
    }
    return cases;
}

/**
 * Each merged write's labels against one bpmn-js that plays, on the peer's
 * text the write was merged onto, the local edits it carried
 * (`carriedLocalEdits`); ids as `r<revision>:<element id>`. A carried bend
 * the peer's move of the flow's end crossed is played first, on the base, and
 * the places of the labels of that flow and its ends are judged by that play.
 */
async function mergedLabelsOf(
    run: TimedRun,
    openedXml: string,
    factsOf: FactsOf,
    signal: AbortSignal,
    readyTimeoutMs: number | undefined,
) {
    const { history } = run.host;
    const writes = history.flatMap((version, index) =>
        version.cause === "mergedWrite" && version.sides
            ? [{ ...version, sides: version.sides, index }]
            : [],
    );
    const labels = {
        writes: writes.length,
        /** Local edits the plays replayed, over all writes. */
        replayed: 0,
        notJudged: {} as Record<string, number>,
        firstPlayError: undefined as string | undefined,
        displaced: [] as string[],
        resized: [] as string[],
        unmatched: [] as string[],
        missing: [] as string[],
        far: [] as string[],
    };
    if (writes.length === 0) return labels;
    signal.throwIfAborted();
    const notJudged = (reason: string) => {
        labels.notJudged[reason] = (labels.notJudged[reason] ?? 0) + 1;
    };
    await playerPage(
        openedXml,
        readyTimeoutMs,
    )(async (surface) => {
        const modeler = surface.get<PlayingModeler>("bpmnjs");
        for (const { revision, text, sides, index } of writes) {
            signal.throwIfAborted();
            const named = (ids: readonly string[]) => ids.map((id) => `r${revision}:${id}`);
            labels.far.push(...named(newFarLabels(sides, text)));
            const flows = new Map(modelGraph(sides.base).flows.map((flow) => [flow.id, flow]));
            const theirMoves = shapeMoves(sides.base, sides.theirs);
            const carried = carriedLocalEdits({
                history,
                writeIndex: index,
                base: sides.base,
                ourChanged: new Set(
                    changedFacts(factsOf(sides.base), factsOf(sides.ours)).map(({ id }) => id),
                ),
                theirMoved: new Set(theirMoves.keys()),
                flowEnds: flows,
                locals: run.locals,
            });
            if ("notJudged" in carried) {
                notJudged(carried.notJudged);
                continue;
            }
            labels.replayed += carried.edits.length;
            const localEdits = carried.edits.map((record) => () => {
                const outcome = sim.applyLocalEdit(
                    surface,
                    record.op,
                    mulberry32(record.randomSeed),
                );
                if (sim.isSkipped(outcome)) throw new Error(outcome.skipped);
            });
            const bentEnds = carried.bentBeforeMove.flatMap((id) => {
                const flow = flows.get(id);
                return flow ? [flow.source, flow.target] : [];
            });
            const onTheirs = await bothEditsPlayed(modeler, sides.theirs, localEdits);
            const bendFirst =
                bentEnds.length > 0
                    ? await bothEditsPlayed(modeler, sides.base, [
                          ...localEdits,
                          ...movesPlayed(
                              surface,
                              [...theirMoves].filter(([id]) => bentEnds.includes(id)),
                          ),
                      ])
                    : onTheirs;
            const [played, playedBendFirst] = [onTheirs, bendFirst].map(playedXml);
            if (played === undefined || playedBendFirst === undefined) {
                notJudged("playFailed");
                const failed = [onTheirs, bendFirst].find((result) => "error" in result);
                labels.firstPlayError ??= failed && "error" in failed ? failed.error : undefined;
                continue;
            }
            const off = labelsOffPlays(text, played, {
                played: playedBendFirst,
                ids: new Set([...carried.bentBeforeMove, ...bentEnds]),
            });
            labels.displaced.push(...named(off.displaced));
            labels.resized.push(...named(off.resized));
            labels.unmatched.push(...named(off.unmatched));
            labels.missing.push(...named(off.missing));
        }
    });
    return labels;
}

/** A webview of its own to play on, while no other is live. */
function playerPage(xml: string, readyTimeoutMs: number | undefined): WithPage {
    return async (play) => {
        const player = await sim.WebviewUnderTest.boot(sim.bootstrap, { xml, readyTimeoutMs });
        try {
            return await play(player.surface);
        } finally {
            player.dispose();
        }
    };
}

function mergeSummaryOf(cases: readonly MergeCase[]) {
    return Object.fromEntries(
        (Object.keys(sim.mergeStrategies) as MergeStrategyName[]).map((name) => {
            const attempts = cases
                .map((mergeCase) => mergeCase.attempts[name])
                .filter((attempt): attempt is MergeAttempt => attempt !== undefined);
            return [
                name,
                {
                    cases: attempts.length,
                    clean: attempts.filter((a) => a.clean).length,
                    conflicts: attempts.filter((a) => !a.clean).length,
                    notWellFormed: attempts.filter((a) => a.clean && !a.wellFormed).length,
                    imports: attempts.filter((a) => a.imports).length,
                    bothChanges: attempts.filter((a) => a.bothChanges).length,
                    rescued: attempts.filter(
                        (a) => a.clean && a.wellFormed && a.imports && a.bothChanges,
                    ).length,
                },
            ];
        }),
    );
}

/** How soon each local edit reached the document, through which write. */
function acceptanceOf(run: TimedRun, factsOf: FactsOf, loopDelay: Spread | undefined) {
    const accepted = run.host.pageWrites.filter(
        ({ outcome }) => outcome === "accepted" || outcome === "merged",
    );
    const firsts = run.locals.flatMap((record) => {
        const write = carrierOf(run, record, accepted, factsOf);
        return write ? [{ latency: write.at - run.startedAt - record.madeAt, via: write.via }] : [];
    });
    return {
        acceptLatency: measuredUnder(loopDelay, spreadOf(firsts.map((first) => first.latency))),
        acceptVia: countBy(firsts, (first) => first.via),
    };
}

/** The undo the page offers: how often an import took it, and how deep it was at each edit. */
function undoOf(run: TimedRun) {
    const minutes = run.endedAfter / 60_000;
    return {
        importsPerMinute: Number((run.imports.records.length / minutes).toFixed(1)),
        undoClearsPerMinute: Number((run.imports.undoClears / minutes).toFixed(1)),
        undoDepthAtEdit: spreadOf(run.locals.map((record) => record.undoDepth)),
        undone: run.undone,
    };
}

/** What the user saw of their own edits the document kept, and of the peers' writes. */
function visibilityTimesOf(
    run: TimedRun,
    keptLocals: readonly LocalRecord[],
    factsOf: FactsOf,
    loopDelay: Spread | undefined,
) {
    const shown = run.imports.records.flatMap(({ revision, doneAt, error }) => {
        const version = run.host.history.find((candidate) => candidate.revision === revision);
        return version && doneAt !== undefined && error === undefined
            ? [{ revision, at: doneAt, text: version.text }]
            : [];
    });
    const offCanvas = keptLocals.flatMap(
        (record) =>
            offCanvasMs(
                run.startedAt + record.madeAt,
                shown.map(({ at, text }) => ({
                    at,
                    holdsEdit: holdsAll(factsOf(text), record.effect),
                })),
            ) ?? [],
    );
    const peerShown = run.peers.flatMap((peer) => shownAfterMs(peer, shown) ?? []);
    return {
        editsOffCanvas: offCanvas.length,
        offCanvasMs: measuredUnder(loopDelay, spreadOf(offCanvas)),
        peerShownMs: measuredUnder(loopDelay, spreadOf(peerShown)),
    };
}

function timingOf(run: TimedRun, loopDelay: Spread | undefined) {
    const records = run.imports.records.filter((record) => record.doneAt !== undefined);
    const receiptToImportDone = records.flatMap((record) => {
        const receipt = run.receipts.findLast(
            (candidate) =>
                candidate.at <= record.startedAt && candidate.revision === record.revision,
        );
        return receipt ? [(record.doneAt ?? 0) - receipt.at] : [];
    });
    return {
        importMs: spreadOf(records.map((record) => (record.doneAt ?? 0) - record.startedAt)),
        receiptToImportDoneMs: measuredUnder(loopDelay, spreadOf(receiptToImportDone)),
    };
}

async function serializationLinesOf(
    opened: OpenedModel,
    run: TimedRun,
    signal: AbortSignal,
    readyTimeoutMs: number | undefined,
) {
    const peerTexts = run.host.history
        .filter((version) => version.cause === "outsideChange")
        .map((version) => version.text);
    // Lines our export changes in a peer's text when nobody edits: the first, middle and last.
    const sampled = [...new Set([0, Math.floor(peerTexts.length / 2), peerTexts.length - 1])]
        .map((index) => peerTexts[index])
        .filter((text): text is string => text !== undefined);
    const oursOnPeerTexts: number[] = [];
    for (const text of sampled) {
        oursOnPeerTexts.push(
            churnLines(text, await ourSerialization(signal, text, readyTimeoutMs)),
        );
    }
    return {
        oursOnSource: churnLines(opened.sourceXml, opened.sourceAsOurs),
        foreignOnSource: churnLines(opened.sourceXml, opened.sourceAsForeign),
        foreignOnOurs: churnLines(
            opened.sourceAsOurs,
            await sim.foreignSerialization(opened.sourceAsOurs),
        ),
        oursOnPeerTexts,
    };
}

async function runTimed(simConfig: SimConfig, seed: number, signal: AbortSignal) {
    const wallFrom = performance.now();
    const readyTimeoutMs = readyTimeoutFor(simConfig.model);
    const opened = await openModel(simConfig, signal);
    const plan = planRun({
        seed,
        graph: modelGraph(opened.openedXml),
        people: simConfig.people,
        durationMs: DURATION_MS,
        localMeanMs: LOCAL_MEAN_MS,
        peerMeanMs: simConfig.peerMeanMs,
        focus: simConfig.focus,
        mix: MIX,
    });
    const run = await playTimed(simConfig, seed, opened.openedXml, plan, signal);
    const factsOf = factsCache();
    signal.throwIfAborted();
    const history = await judgedHistory(
        run.host.history,
        playerPage(opened.openedXml, readyTimeoutMs),
    );
    const judged = judgeRun(opened.openedXml, run, history, factsOf);
    const graph = modelGraph(run.final);
    const mergeCases = await offlineMerges(run, graph, factsOf, signal, readyTimeoutMs);
    const mergedLabels = await mergedLabelsOf(
        run,
        opened.openedXml,
        factsOf,
        signal,
        readyTimeoutMs,
    );
    const counts: CrossingCounts = {
        ...judged.counts,
        labelsDisplaced: mergedLabels.displaced.length,
        labelsResized: mergedLabels.resized.length,
        labelsUnmatched: mergedLabels.unmatched.length,
        labelsMissing: mergedLabels.missing.length,
        farLabels: mergedLabels.far.length,
    };
    const { host } = run;
    const loopDelay = spreadOf(run.loopDelays);
    const mergedWrites = history.flatMap(
        ({ revision, text, sides, routesDerived, routesOnPlay }) => {
            if (!sides) return [];
            const misplaced = misplacedOffPlay(sides, text, routesOnPlay) ?? ["(does not parse)"];
            return [
                {
                    misplaced,
                    misplacedTexts: misplaced.flatMap((id) => {
                        const { base, ours, theirs } = sides;
                        const texts = elementTexts(id, { base, ours, theirs, merged: text });
                        return texts ? [{ name: `r${revision}:${id}`, ...texts }] : [];
                    }),
                    derived: (routesDerived ?? []).map((id) => ({
                        name: `r${revision}:${id}`,
                        onPlay: routesOnPlay?.has(id) ?? false,
                    })),
                },
            ];
        },
    );
    const derivedRoutes = mergedWrites.flatMap(({ derived }) => derived);
    return {
        config: simConfig.name,
        seed,
        focus: simConfig.focus,
        digest: scheduleDigest(plan),
        hostMerges: HOST_MERGES,
        durationS: Number((run.endedAfter / 1000).toFixed(1)),
        planned: countBy(plan, (op) => (op.actor === 0 ? "local" : "peer")),
        localByKind: countBy(run.locals, (record) => record.op.kind),
        peerWrites: run.peers.length,
        peerRetries: run.peers.reduce((sum, record) => sum + record.retries, 0),
        skipped: run.skipped,
        counts,
        violations: criteriaViolations(counts),
        lossRate: Number((counts.lost / (counts.made || 1)).toFixed(3)),
        losses: judged.losses,
        lostByRelation: countBy(judged.losses, (loss) => loss.relation),
        lostCauses: countBy(judged.losses, (loss) => loss.cause),
        partial: judged.verdict.ops
            .filter((op) => op.verdict === "partial")
            .map((op) => ({ tag: op.effect.edit.tag, failed: op.failed })),
        // Kept, but with the bend re-laid by the merge.
        derived: judged.verdict.ops
            .filter((op) => op.verdict === "derived")
            .map((op) => op.effect.edit.tag),
        phantom: judged.verdict.phantom,
        canvasDrift: judged.canvasDrift,
        settled: run.quiescence.settled,
        settleMs: Math.round(run.quiescence.waitedMs),
        undo: { ...undoOf(run), reverts: run.undoReverts },
        // How late the edits were played: the page, the host and the peers share one thread.
        loopDelayMs: loopDelay,
        // The peers' writes each page write crossed that the host merged or dropped.
        peerWritesCrossed: spreadOf(
            host.pageWrites
                .filter(({ outcome }) => outcome !== "accepted")
                .map((write) => crossedBy(write, run.peers).length),
        ),
        ...acceptanceOf(run, factsOf, loopDelay),
        ...timingOf(run, loopDelay),
        ...visibilityTimesOf(run, judged.keptLocals, factsOf, loopDelay),
        mergedWrites: {
            count: mergedWrites.length,
            misplaced: mergedWrites.filter(({ misplaced }) => misplaced.length > 0).length,
            ids: [...new Set(mergedWrites.flatMap(({ misplaced }) => misplaced))],
            // Each of them but a process or a plane as the merge's texts write it.
            texts: mergedWrites.flatMap(({ misplacedTexts }) => misplacedTexts),
            // Flow routes the merges derived, as `r<revision>:<flow id>`, and those off the play.
            routesDerived: derivedRoutes.map(({ name }) => name),
            routesOffPlay: derivedRoutes.filter(({ onPlay }) => !onPlay).map(({ name }) => name),
            routePlayErrors: history.flatMap(({ routePlayErrors }) => routePlayErrors ?? []),
            bendsDropped: history.flatMap(({ revision, bendsDropped }) =>
                (bendsDropped ?? []).map((bend) => `r${revision}:${bend}`),
            ),
        },
        mergedLabels,
        notices: host.notices.length,
        dropReasons: countBy(
            host.droppedWrites,
            (write) => `${write.via}/${write.reason}/${write.admission}`,
        ),
        syncs: countBy(host.syncs, (sync) => sync.outcome),
        flushes: countBy(host.flushes, (flush) => `${flush.status}/${flush.outcome}`),
        imports: run.imports.records.length,
        // Of those, the outside texts the page patched in instead of importing.
        patches: run.imports.patches,
        importErrors: run.imports.records.flatMap((record) => record.error ?? []),
        logErrors: host.loggedErrors.map((message) => message.slice(0, 120)),
        serializationLines: await serializationLinesOf(opened, run, signal, readyTimeoutMs),
        foreignSerializeMs:
            simConfig.serializer === "foreign" ? spreadOf(run.foreignSerializeMs) : undefined,
        merges: mergeSummaryOf(mergeCases),
        mergeCases: mergeCases.map((mergeCase) => ({
            source: mergeCase.source,
            local: mergeCase.local.map((effect) => effect.edit.tag).join(" "),
            peer: mergeCase.peer.map((effect) => effect.edit.tag).join(" "),
            sameElement: mergeCase.sameElement,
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
        elementCount: run.elementCount,
        wallS: Math.round((performance.now() - wallFrom) / 1000),
        usedJSHeapSizeMB: usedHeapMB(),
    };
}

async function publish(result: Awaited<ReturnType<typeof runTimed>>): Promise<void> {
    console.log(`PEER_SIM_RESULT ${JSON.stringify(result)}`);
    if (OUT_DIR) {
        await commands.writeFile(
            `${OUT_DIR}/${result.config}-seed${result.seed}.json`,
            `${JSON.stringify(result, null, 2)}\n`,
        );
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
                const result = await runTimed(simConfig, seed, signal);
                // A timed-out run would print its result under the next seed's label.
                if (!signal.aborted) await publish(result);

                expect(result.counts.made).toBeGreaterThan(0);
                expect(result.violations).toEqual([]);
            },
        );
    },
);

async function importsInEditor(
    signal: AbortSignal,
    xml: string,
    markers: readonly string[],
    elementCount: number,
    readyTimeoutMs?: number,
): Promise<{ imports: boolean; note?: string }> {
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
        return { imports, note };
    } catch (error) {
        return { imports: false, note: String(error).slice(0, 160) };
    } finally {
        checker?.dispose();
    }
}

// Each kind on the elements it applies to; append with label or waypoint can land an edge's line in the peer's new edge.
type PairKind =
    | "move"
    | "rename"
    | "append"
    | "label"
    | "waypoint"
    | "extension"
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
    readonly label?: PairElement;
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    readonly height?: number;
    readonly waypoints?: Point[];
    readonly source?: PairElement;
    readonly target?: PairElement;
    readonly incoming?: PairElement[];
    readonly outgoing?: PairElement[];
}

interface PairModeling extends LabelModeling {
    moveElements(elements: NamedElement[], delta: Point): void;
    moveShape(shape: NamedElement, delta: Point): void;
    updateModdleProperties(
        element: NamedElement,
        moddleElement: ModdleList,
        properties: Record<string, unknown>,
    ): void;
    appendShape(source: NamedElement, shape: { type: string }, position: Point): PairElement;
    updateWaypoints(connection: NamedElement, waypoints: Point[]): void;
    updateProperties(element: NamedElement, properties: Record<string, unknown>): void;
}

interface Moddle {
    create(type: string, properties?: Record<string, unknown>): unknown;
}

interface ModdleList {
    readonly values?: unknown[];
    $instanceOf?(type: string): boolean;
}

interface PairTally {
    pairs: number;
    clean: number;
    placed: number;
    /** Placed, with a flow's route as bpmn-js lays it after both edits. */
    derived: number;
    misplaced: number;
    /** Merged with a route both edits re-drew other than the one bpmn-js lays. */
    offPlay: number;
    labelsDisplaced: number;
    labelsResized: number;
}

// The `ourHost` merges its gate admits: what VS Code writes.
const GATED = "ourHost+gate";
// Of those, the ones the element merge wrote.
const GATED_ELEMENT = "ourHost+gate element";

const EVERY_PAIR_KIND: readonly PairKind[] = [
    "move",
    "rename",
    "append",
    "label",
    "waypoint",
    "extension",
    "documentation",
    "attribute",
    "labelMove",
    "extensionItem",
];

// The unnamed model's pairs are about the label a name adds, against a move or a bend.
const PAIR_KINDS: Record<PairModelName, readonly PairKind[]> = {
    small: EVERY_PAIR_KIND,
    gateway: EVERY_PAIR_KIND,
    lanes: EVERY_PAIR_KIND,
    unnamed: ["move", "rename", "label", "waypoint"],
};

function addedLines(before: string, after: string): string[] {
    return (sim.lineChanges(before, after) ?? []).flatMap((change) => change.added);
}

/** A seed per edit, so an appended element gets the same ids in the side's text and in the play. */
function editSeed(...parts: readonly string[]): number {
    let hash = 7;
    for (const char of parts.join(" ")) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0;
    return hash;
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

        it.for(PAIR_MODELS)(
            "merges a local and a peer's bpmn-js edit of every pair of elements: %s",
            { timeout: 1_800_000 },
            async (modelName, { signal }) => {
                const opened = await ourSerialization(signal, sim.pairModelXml[modelName]);
                signal.throwIfAborted();
                const webview = await sim.WebviewUnderTest.boot(sim.bootstrap, { xml: opened });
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
                const classOf = (element: PairElement) => {
                    if (isA(element, "bpmn:Activity")) return "task";
                    if (isA(element, "bpmn:Event")) return "event";
                    if (isA(element, "bpmn:Gateway")) return "gateway";
                    return isA(element, "bpmn:SequenceFlow") ? "flow" : element.type;
                };
                const classes = new Map(elements.map((element) => [element.id, classOf(element)]));
                const idsOf = (keep: (element: PairElement) => boolean) =>
                    elements
                        .filter(keep)
                        .map((element) => element.id)
                        .sort();
                const propertyListOf = (element: PairElement) =>
                    (
                        element.businessObject as
                            { extensionElements?: { values?: ModdleList[] } } | undefined
                    )?.extensionElements?.values?.find(
                        (value) => value.$instanceOf?.("camunda:Properties") ?? false,
                    );
                const flowNodes = idsOf((element) => isA(element, "bpmn:FlowNode"));
                const flows = idsOf((element) => isA(element, "bpmn:SequenceFlow"));
                const targets: Record<PairKind, string[]> = {
                    move: flowNodes,
                    rename: flowNodes,
                    append: idsOf(
                        (element) =>
                            isA(element, "bpmn:FlowNode") && (element.outgoing?.length ?? 0) > 0,
                    ),
                    label: flows,
                    waypoint: flows,
                    extension: idsOf((element) => isA(element, "bpmn:Activity")),
                    documentation: flowNodes,
                    // camunda:jobPriority belongs to camunda:AsyncCapable: activities, gateways and events.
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
                        const endFlows = ends.flatMap((end) => [
                            ...(end?.incoming ?? []),
                            ...(end?.outgoing ?? []),
                        ]);
                        const linked = element.waypoints
                            ? [...ends, ...endFlows]
                            : endFlows.flatMap((flow) => [flow, flow.source, flow.target]);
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

                const makeEdit = (kind: PairKind, element: PairElement, tag: "L" | "P"): void => {
                    const sign = tag === "L" ? 1 : -1;
                    if (kind === "move") {
                        modeling.moveElements([element], { x: 0, y: 80 * sign });
                    } else if (kind === "rename") {
                        const name = element.businessObject?.name ?? "";
                        modeling.updateLabel(element, `${name} [${tag}]`.trim());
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
                        // Sideways and short, so a vertical flow's label stays within 20 px of it.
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
                const seededEdit = (edit: { kind: PairKind; elementId: string }, tag: "L" | "P") =>
                    sim.withSeededRandom(
                        mulberry32(editSeed(edit.kind, edit.elementId, tag)),
                        () => {
                            const element = registry.get(edit.elementId);
                            if (!element) throw new Error(`${edit.elementId} is not on the canvas`);
                            makeEdit(edit.kind, element as unknown as PairElement, tag);
                        },
                    );
                const markerOf = (kind: PairKind, tag: "L" | "P") =>
                    kind === "rename" || kind === "append" || kind === "label"
                        ? `[${tag}]`
                        : undefined;
                // An undo does not restore a moved event's label height, so each edit starts from a fresh import.
                const editOf = async (kind: PairKind, id: string, tag: "L" | "P") => {
                    await saver.importXML(opened);
                    seededEdit({ kind, elementId: id }, tag);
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
                    for (const kind of PAIR_KINDS[modelName]) {
                        for (const elementId of targets[kind]) {
                            edits[tag].push(await editOf(kind, elementId, tag));
                        }
                    }
                }

                // The flows whose route both edits re-draw: between two moved ends, or bent at a moved end.
                const sharedFlows = (local: PairEdit, peer: PairEdit): string[] => {
                    if (local.elementId === peer.elementId) return [];
                    const [localElement, peerElement] = [local, peer].map(
                        (edit) => registry.get(edit.elementId) as unknown as PairElement,
                    );
                    if (local.kind === "move" && peer.kind === "move") {
                        return [...(localElement.outgoing ?? []), ...(localElement.incoming ?? [])]
                            .filter(
                                (flow) =>
                                    flow.source === peerElement || flow.target === peerElement,
                            )
                            .map((flow) => flow.id);
                    }
                    const kinds = new Set([local.kind, peer.kind]);
                    if (kinds.size !== 2 || !kinds.has("move") || !kinds.has("waypoint")) return [];
                    const [moved, bent] =
                        local.kind === "move"
                            ? [localElement, peerElement]
                            : [peerElement, localElement];
                    return bent.source === moved || bent.target === moved ? [bent.id] : [];
                };

                const openedRoutes = routesOf(opened);
                const playStartedAt = performance.now();
                let firstPlayError: string | undefined;
                // Merged while the editor is still open, so a pair with a clean merge gets its play.
                const merges = [];
                for (const local of edits.L) {
                    for (const peer of edits.P) {
                        const attempts = Object.entries(sim.mergeStrategies).map(
                            ([strategyName, strategy]) => {
                                const hunks = strategy(opened, peer.text, local.text);
                                return {
                                    strategyName,
                                    merged: hunks ? sim.patchText(peer.text, hunks) : undefined,
                                };
                            },
                        );
                        const result = attempts.some((attempt) => attempt.merged !== undefined)
                            ? await bothEditsPlayed(
                                  saver,
                                  opened,
                                  playOrder(
                                      { ...local, tag: "L" as const },
                                      { ...peer, tag: "P" as const },
                                  ).map((edit) => () => seededEdit(edit, edit.tag)),
                              )
                            : undefined;
                        if (result && "error" in result) firstPlayError ??= result.error;
                        const played = result && playedXml(result);
                        const routes = played === undefined ? undefined : routesOf(played);
                        const playedRoutes = routes
                            ? new Map(
                                  sharedFlows(local, peer).map((flowId) => [
                                      flowId,
                                      {
                                          route: routes.get(flowId) ?? [],
                                          sides: [local, peer]
                                              .filter(({ kind }) => kind === "waypoint")
                                              .map(({ text }) => ({
                                                  baseRoute: openedRoutes.get(flowId) ?? [],
                                                  keptRoute: routesOf(text).get(flowId) ?? [],
                                              })),
                                      },
                                  ]),
                              )
                            : undefined;
                        merges.push({ local, peer, attempts, played, playedRoutes });
                    }
                }
                const playS = Math.round((performance.now() - playStartedAt) / 1000);
                webview.dispose();
                const startedAt = performance.now();

                const controlsTouch = [...edits.L, ...edits.P].every((edit) =>
                    edgesTouchTheirShapes(edit.text),
                );
                const importChecks = new Map<string, boolean>();
                const rows: Array<Record<string, string | number>> = [];
                const totals: Record<string, Record<string, PairTally>> = {};
                const labels: Record<string, LabelTally> = {};
                const misplacedKinds: Record<string, Record<string, number>> = {};
                // What VS Code writes, row by row, and the properties of the elements both sides changed by path.
                const pairRows: PairRow[] = [];
                const properties: Record<string, PropertyTally> = {};
                let elementLabelsOff = 0;
                for (const { local, peer, attempts, played, playedRoutes } of merges) {
                    const relation =
                        local.elementId === peer.elementId
                            ? "same"
                            : neighbours.get(local.elementId)?.has(peer.elementId)
                              ? "adjacent"
                              : "apart";
                    const wanted = [
                        ...addedLines(opened, local.text),
                        ...addedLines(opened, peer.text),
                    ];
                    for (const { strategyName, merged } of attempts) {
                        const tally = ((totals[strategyName] ??= {})[relation] ??= {
                            pairs: 0,
                            clean: 0,
                            placed: 0,
                            derived: 0,
                            misplaced: 0,
                            offPlay: 0,
                            labelsDisplaced: 0,
                            labelsResized: 0,
                        });
                        tally.pairs++;
                        const sides = { base: opened, ours: local.text, theirs: peer.text };
                        // What VS Code writes: the merge only where its gate admits it.
                        const gate =
                            strategyName === "ourHost" ? sim.ourHostGate(sides) : undefined;
                        const written = gate?.verdict === "admitted";
                        const path = written && gate.byElement ? "element" : "line";
                        let outcome = "conflict";
                        let labelsOff = false;
                        let misplacedAny = false;
                        let derivedAny = false;
                        if (merged !== undefined) {
                            const lines = new Set(merged.split("\n"));
                            const wellFormed = isWellFormed(merged);
                            let imports = importChecks.get(merged);
                            if (imports === undefined && wellFormed) {
                                imports = (
                                    await importsInEditor(
                                        signal,
                                        merged,
                                        [local.marker, peer.marker].filter(
                                            (marker): marker is string => marker !== undefined,
                                        ),
                                        elementCount + local.addedElements + peer.addedElements,
                                    )
                                ).imports;
                                importChecks.set(merged, imports);
                            }
                            // The element merge places a label as bpmn-js lays it, not as one side had it.
                            const placedTexts = [opened, local.text, peer.text, merged].map(
                                path === "element" ? withoutLabels : (text: string) => text,
                            ) as [string, string, string, string];
                            const changed = wellFormed
                                ? (misplacedElements(...placedTexts) ?? [])
                                : [];
                            const onPlay = flowsOnPlay(merged, playedRoutes ?? new Map());
                            const [base, ours, theirs, placed] = placedTexts;
                            const misplaced = wellFormed
                                ? (misplacedOffPlay({ base, ours, theirs }, placed, onPlay) ?? [])
                                : [];
                            const derived = changed.filter((id) => !misplaced.includes(id));
                            const offPlay = [...(playedRoutes?.keys() ?? [])].filter(
                                (flowId) => !onPlay.has(flowId),
                            );
                            if (offPlay.length > 0) tally.offPlay++;
                            tally.clean++;
                            if (wellFormed && misplaced.length === 0) tally.placed++;
                            if (wellFormed && misplaced.length === 0 && derived.length > 0) {
                                tally.derived++;
                            }
                            if (misplaced.length > 0) {
                                tally.misplaced++;
                                const kinds = `${local.kind}/${peer.kind}`;
                                const byKinds = (misplacedKinds[strategyName] ??= {});
                                byKinds[kinds] = (byKinds[kinds] ?? 0) + 1;
                            }
                            misplacedAny = misplaced.length > 0;
                            derivedAny = derived.length > 0;
                            const off =
                                wellFormed && played ? labelsOffPlay(merged, played) : undefined;
                            const far = newFarLabels(
                                { ours: local.text, theirs: peer.text },
                                merged,
                            );
                            tallyLabels((labels[strategyName] ??= emptyLabelTally()), off, far);
                            if (off?.displaced.length) tally.labelsDisplaced++;
                            if (off?.resized.length) tally.labelsResized++;
                            labelsOff =
                                far.length > 0 ||
                                (off !== undefined &&
                                    Object.values(off).some((ids) => ids.length > 0));
                            if (written) {
                                tallyLabels((labels[GATED] ??= emptyLabelTally()), off, far);
                            }
                            if (written && path === "element") {
                                tallyLabels(
                                    (labels[GATED_ELEMENT] ??= emptyLabelTally()),
                                    off,
                                    far,
                                );
                                if (labelsOff) elementLabelsOff++;
                            }
                            outcome = [
                                "clean",
                                `wf=${wellFormed}`,
                                `imports=${imports ?? false}`,
                                `both=${wanted.every((line) => lines.has(line))}`,
                                `placed=${wellFormed && misplaced.length === 0}`,
                                ...(misplaced.length ? [`misplaced=${misplaced.join(",")}`] : []),
                                ...(derived.length ? [`derived=${derived.join(",")}`] : []),
                                ...(offPlay.length ? [`offPlay=${offPlay.join(",")}`] : []),
                                `edgesTouch=${edgesTouchTheirShapes(merged)}`,
                                ...labelWords(off, far),
                                ...(gate ? [`gate=${gate.verdict}`] : []),
                                ...(written ? [`path=${path}`] : []),
                            ].join(" ");
                        }
                        const writtenText = written ? merged : undefined;
                        const judged =
                            strategyName === "ourHost"
                                ? {
                                      outcomes: propertyOutcomes(
                                          opened,
                                          local.text,
                                          peer.text,
                                          writtenText ?? peer.text,
                                          writtenText && played,
                                      ),
                                      verdicts: bothChangedVerdicts(sides, writtenText, played),
                                  }
                                : undefined;
                        if (judged) {
                            tallyProperties(
                                (properties[written ? path : "refused"] ??= emptyPropertyTally()),
                                judged.verdicts,
                            );
                            pairRows.push({
                                localKind: local.kind,
                                peerKind: peer.kind,
                                relation,
                                elementClass: classes.get(local.elementId) ?? "missing",
                                written,
                                lost: judged.outcomes?.lost ?? ["(does not parse)"],
                                clash: judged.outcomes?.clash ?? [],
                                labelsOff: written && labelsOff,
                                misplaced: written && misplacedAny,
                                derived: written && derivedAny && !misplacedAny,
                            });
                        }
                        const failed = [...(judged?.verdicts ?? [])]
                            .filter(([, verdict]) => verdict === "lost" || verdict === "mixed")
                            .map(([property, verdict]) => `${verdict}:${property}`);
                        rows.push({
                            local: `${local.kind} ${local.elementId}`,
                            peer: `${peer.kind} ${peer.elementId}`,
                            relation,
                            strategy: strategyName,
                            outcome,
                            ...(judged && {
                                element: classes.get(local.elementId) ?? "missing",
                                lost: judged.outcomes?.lost.join(",") || "-",
                                clash:
                                    judged.outcomes?.clash
                                        .map(
                                            (entry) =>
                                                `${entry.id}.${entry.property}=${entry.winner}`,
                                        )
                                        .join(",") || "-",
                                ...(failed.length > 0 && { properties: failed.join(",") }),
                            }),
                        });
                    }
                }
                const counts: ElementMergeCounts = {
                    elementMergeLabelsOff: elementLabelsOff,
                    elementMergeNotJudged:
                        (labels[GATED_ELEMENT]?.cleanMerges ?? 0) -
                        (labels[GATED_ELEMENT]?.judged ?? 0),
                    propertiesLost: Object.values(properties).reduce(
                        (sum, propertyTally) => sum + propertyTally.lost,
                        0,
                    ),
                    propertiesMixed: Object.values(properties).reduce(
                        (sum, propertyTally) => sum + propertyTally.mixed,
                        0,
                    ),
                    deleteModifyWritten: 0,
                };
                const result = {
                    kind: "pairs",
                    model: modelName,
                    controlsTouch,
                    edits: edits.L.length,
                    importsChecked: importChecks.size,
                    playS,
                    mergeAndCheckS: Math.round((performance.now() - startedAt) / 1000),
                    totals,
                    labels,
                    lines: pairLines(pairRows),
                    properties,
                    elementLabelsOff,
                    violations: elementMergeViolations(counts),
                    firstPlayError,
                    misplacedKinds,
                    rows,
                };
                console.log(`PEER_PAIRS_RESULT ${JSON.stringify(result)}`);
                if (OUT_DIR) {
                    await commands.writeFile(
                        `${OUT_DIR}/pairs-${modelName}.json`,
                        `${JSON.stringify(result, null, 2)}\n`,
                    );
                }
                expect(controlsTouch).toBe(true);
                expect(labels[GATED]?.judged).toBeGreaterThan(0);
                expect(result.violations).toEqual([]);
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
