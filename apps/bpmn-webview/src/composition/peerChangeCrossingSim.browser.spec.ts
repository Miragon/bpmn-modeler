import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../scripts/perf/largeBpmnModel.mjs";
import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import type { DocumentSyncRecord, EmulatedExtensionHost } from "../testing/emulatedExtensionHost";
import type { DocumentFlushRecord } from "../testing/hostSaveFlush";
import {
    type Hunk,
    lineChanges,
    mergedEdit,
    mergedLineEdit,
    mergeTexts,
    patchText,
} from "../testing/lineMerge";
import { foreignSerialization, renameElement } from "../testing/peerEdits";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * How often a live-sync peer's write crosses a local edit, and whether a
 * three-way line merge would have kept the lost edit. Real time, so it is
 * gated: VITE_PEER_SIM=1 corepack yarn vitest run --project bpmn-webview-browser
 * --silent=false src/composition/peerChangeCrossingSim.browser.spec.ts, with
 * VITE_PEER_SIM_ONLY=<regex on the config name>, VITE_PEER_SIM_SEEDS=1,2,3 and
 * VITE_PEER_SIM_DURATION_MS=60000 to narrow it. Each run logs one
 * `PEER_SIM_RESULT {json}` line. VITE_PEER_SIM_ONLY='^pairs$' runs only the
 * timing-free pairs of edits instead (`PEER_PAIRS_RESULT`).
 *
 * VITE_SYNC_VARIANT=A|B selects the spike's measurement patch in
 * webviewDocumentSync.ts: A sends an edit at the end of its task instead of
 * after the 300 ms debounce (#2984 as planned), B also sets the 100 ms import
 * debounce to 0. VITE_PEER_SIM_ONLY='^burst$' measures the main-thread cost of
 * 5 nudges within 500 ms instead (`PEER_BURST_RESULT`).
 */

const SIM_ENABLED = import.meta.env.VITE_PEER_SIM === "1";
const DURATION_MS = Number(import.meta.env.VITE_PEER_SIM_DURATION_MS ?? 60_000);
const SEEDS = String(import.meta.env.VITE_PEER_SIM_SEEDS ?? "1,2,3,4,5")
    .split(",")
    .map(Number);
const ONLY = new RegExp(String(import.meta.env.VITE_PEER_SIM_ONLY ?? ""));
const SYNC_VARIANT = String(import.meta.env.VITE_SYNC_VARIANT ?? "");
// Read by WebviewDocumentSync's measurement patch when each webview boots.
(globalThis as { __peerSimSyncVariant?: string }).__peerSimSyncVariant = SYNC_VARIANT || undefined;

interface TaskSyncProbe {
    scheduled: number;
    exports: number;
    coalesced: number;
    queuedBehindInFlight: number;
}

function taskSyncProbe(): TaskSyncProbe | undefined {
    const probe = (globalThis as { __peerSimTaskSyncProbe?: TaskSyncProbe }).__peerSimTaskSyncProbe;
    return probe ? { ...probe } : undefined;
}

// VS Code's webview postMessage hop to the extension host and back is a few
// ms on an idle machine; 20 ms each way is a conservative stand-in.
const LATENCY = { hostToWebviewMs: 20, webviewToHostMs: 20 };
const LOCAL_MEAN_MS = 3000;
// A sync leaves 300 ms after the last edit (1 s at most), designIQ saves 300 ms after a change.
const SETTLE_MS = 2500;

// small and large2000 open as our webview writes them; medium500raw opens the
// generator's text, whose Camunda attribute order our first export rewrites.
type ModelName = "small" | "medium500raw" | "large2000";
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

const CONFIGS: SimConfig[] = [
    ...(["ours", "foreign"] as const).flatMap((serializer) =>
        [2, 4].flatMap((people) =>
            [3000, 10_000].map((peerMeanMs) => config("small", people, peerMeanMs, serializer)),
        ),
    ),
    config("medium500raw", 4, 3000, "ours"),
    config("medium500raw", 4, 3000, "foreign"),
    config("large2000", 4, 10_000, "ours"),
    config("large2000", 2, 3000, "ours"),
].filter((candidate) => ONLY.test(candidate.name));

function sourceXmlOf(model: ModelName): string {
    if (model === "small") return C7_ORDER_PROCESS_XML;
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

interface DroppedWrite {
    readonly kind: "sync" | "flush";
    readonly at: number;
    readonly documentRevision: number | undefined;
    readonly content: string;
    readonly theirs: string;
    readonly hostRevision: number;
}

type MergeStrategyName = "lineMerge" | "webCanvas" | "liveHost";

const MERGE_STRATEGIES: Record<MergeStrategyName, typeof mergedEdit> = {
    // design-iq mergeLines alone, closing breaks apart
    lineMerge: mergedLineEdit,
    // model-sync.ts mergedEdit: line merge, then the located region
    webCanvas: mergedEdit,
    // content.ts mergeTexts: sameOnce + edgesClash
    liveHost: mergeTexts,
};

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

function pause(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function unescapeAttribute(value: string): string {
    return value
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&quot;", '"')
        .replaceAll("&apos;", "'")
        .replaceAll("&amp;", "&");
}

function nameIn(text: string, elementId: string): string {
    const tag = new RegExp(`<[\\w.:-]+[^>]*?\\sid="${elementId}"[^>]*>`).exec(text)?.[0] ?? "";
    const name = /\sname="([^"]*)"/.exec(tag)?.[1];
    return name === undefined ? "" : unescapeAttribute(name);
}

function markersIn(text: string, prefix: "L" | "P"): string[] {
    return [...text.matchAll(new RegExp(`\\[${prefix}\\d+(?:\\.\\d+)?\\]`, "g"))].map(
        (match) => match[0],
    );
}

function isWellFormed(xml: string): boolean {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    return parsed.getElementsByTagName("parsererror").length === 0;
}

/**
 * Changed lines between two texts outside the runs that carry one of
 * `markers`; past the line diff's bound, a negative count of the lines of
 * `after` that `before` lacks.
 */
function churnLines(before: string, after: string, markers: readonly string[]): number {
    const changes = lineChanges(before, after);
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

function lastTextAt(host: EmulatedExtensionHost, revision: number): string | undefined {
    return [...host.history].reverse().find((version) => version.revision === revision)?.text;
}

function tryMerges(
    base: string,
    theirs: string,
    ours: string,
    localMarkers: readonly string[],
    peerMarkers: readonly string[],
): Record<MergeStrategyName, MergeAttempt> {
    const attempts = {} as Record<MergeStrategyName, MergeAttempt>;
    for (const [name, strategy] of Object.entries(MERGE_STRATEGIES) as Array<
        [MergeStrategyName, typeof mergedEdit]
    >) {
        const hunks: Hunk[] | undefined = strategy(base, theirs, ours);
        if (!hunks) {
            attempts[name] = { clean: false };
            continue;
        }
        const merged = patchText(theirs, hunks);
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
async function ourSerialization(xml: string, readyTimeoutMs: number): Promise<string> {
    const webview = await WebviewUnderTest.boot(bootstrap, { xml, readyTimeoutMs });
    try {
        const { xml: exported } = await webview.surface.get<XmlSaver>("bpmnjs").saveXML({
            format: true,
        });
        return exported ?? "";
    } finally {
        webview.dispose();
    }
}

async function importsInEditor(
    xml: string,
    markers: readonly string[],
    elementCount: number,
    readyTimeoutMs: number,
): Promise<{ imports: boolean; note?: string }> {
    let checker: WebviewUnderTest | undefined;
    try {
        checker = await WebviewUnderTest.boot(bootstrap, { xml, readyTimeoutMs });
        const registry = checker.surface.get<ElementRegistry>("elementRegistry");
        const elements = registry.getAll() as unknown as NamedElement[];
        const names = elements.map((element) => element.businessObject?.name ?? "").join("\n");
        const missing = markers.filter((m) => !names.includes(m));
        const errors = checker.host.receivedCommands
            .filter((command) => command.type === "LogErrorCommand")
            .map((command) => (command as { message?: string }).message?.slice(0, 120));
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

describe.skipIf(!SIM_ENABLED || CONFIGS.length === 0)(
    "peer writes crossing local edits (simulation)",
    () => {
        let webview: WebviewUnderTest | undefined;

        afterEach(() => {
            webview?.dispose();
            webview = undefined;
        });

        const cases = CONFIGS.flatMap((simConfig) => SEEDS.map((seed) => ({ simConfig, seed })));

        it.each(cases)(
            "$simConfig.name seed $seed",
            async ({ simConfig, seed }) => {
                const readyTimeoutMs = simConfig.model === "small" ? 10_000 : 60_000;
                const sourceXml = sourceXmlOf(simConfig.model);
                const sourceAsOurs = await ourSerialization(sourceXml, readyTimeoutMs);
                const sourceAsForeign = await foreignSerialization(sourceXml);
                const openedXml = simConfig.model === "medium500raw" ? sourceXml : sourceAsOurs;

                webview = await WebviewUnderTest.boot(bootstrap, {
                    xml: openedXml,
                    designIqSaves: true,
                    latency: LATENCY,
                    readyTimeoutMs,
                });
                const { host, surface } = webview;
                await pause(500);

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

                const dropped: DroppedWrite[] = [];
                const syncPush = host.syncs.push.bind(host.syncs);
                host.syncs.push = (...records: DocumentSyncRecord[]) => {
                    for (const record of records) {
                        if (record.outcome === "dropped") {
                            dropped.push({
                                kind: "sync",
                                at: record.at,
                                documentRevision: record.documentRevision,
                                content: record.content,
                                theirs: host.text,
                                hostRevision: host.revision,
                            });
                        }
                    }
                    return syncPush(...records);
                };
                const flushRecords = host.flushes as DocumentFlushRecord[];
                const flushPush = flushRecords.push.bind(flushRecords);
                flushRecords.push = (...records: DocumentFlushRecord[]) => {
                    for (const record of records) {
                        if (record.outcome === "dropped" && record.content !== undefined) {
                            dropped.push({
                                kind: "flush",
                                at: record.at,
                                documentRevision: record.documentRevision,
                                content: record.content,
                                theirs: host.text,
                                hostRevision: host.revision,
                            });
                        }
                    }
                    return flushPush(...records);
                };

                const eventBus = surface.get<EventBus>("eventBus");
                const saver = surface.get<XmlSaver>("bpmnjs");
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
                            .find((receipt) => host.textAt(receipt.revision) === event.xml)
                            ?.revision ?? -1;
                    const wiped = localEdits.filter(
                        (edit) =>
                            edit.madeAt !== undefined &&
                            edit.wipedByImport === undefined &&
                            canvasHas(edit) &&
                            !event.xml.includes(edit.marker),
                    );
                    // saveXML serializes synchronously; at parse start the old definitions are still live.
                    const ours = wiped.length
                        ? saver.saveXML({ format: true }).then(({ xml }) => xml ?? "")
                        : undefined;
                    for (const edit of wiped) edit.wipedByImport = imports.length;
                    imports.push({
                        startedAt,
                        revision,
                        receiptAt: receipts.at(-1)?.at,
                        wiped: wiped.map((edit) => edit.n),
                        base: wiped.length ? lastTextAt(host, representedRevision) : undefined,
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
                    if (wait > 0) await pause(wait);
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
                            const renamed = renameElement(
                                text,
                                write.elementId,
                                `${nameIn(text, write.elementId)} ${write.marker}`.trim(),
                            );
                            const serializeFrom = performance.now();
                            const next =
                                simConfig.serializer === "foreign"
                                    ? await foreignSerialization(renamed)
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
                await pause(SETTLE_MS);
                await vi.waitFor(() => expect(host.hasMessagesInFlight()).toBe(false), {
                    timeout: 10_000,
                    interval: 50,
                });
                await pause(500);
                const runEndedAt = performance.now() - startedAt;
                window.removeEventListener("message", onMessage, true);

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

                const toRun = (at: number) => at - startedAt;
                const acceptedWrites = [
                    ...host.syncs
                        .filter((sync) => sync.outcome === "accepted")
                        .map((sync) => ({
                            at: toRun(sync.at),
                            content: sync.content,
                            via: "sync",
                        })),
                    ...host.flushes
                        .filter((flush) => flush.outcome === "accepted" && flush.content)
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
                    const droppedWith = dropped.find((write) =>
                        write.content.includes(edit.marker),
                    );
                    // With the task sync no pending sync exists for an update to cancel.
                    const cause = !record
                        ? "not wiped by an import"
                        : receiptAt !== undefined && madeAt > receiptAt
                          ? "made after the peer text reached the webview, before its import"
                          : droppedWith
                            ? `${droppedWith.kind} dropped by the host`
                            : SYNC_VARIANT
                              ? "never sent, made before the peer text reached the webview"
                              : "pending sync cancelled by the incoming update";
                    const firstPeerAfterBase = written.find(
                        (write) => (write.revision ?? 0) === (record?.baseRevision ?? 0) + 1,
                    );
                    const sentIn = [
                        ...host.syncs
                            .filter((sync) => sync.content.includes(edit.marker))
                            .map((sync) => `sync:${sync.outcome}`),
                        ...host.flushes
                            .filter((flush) => flush.content?.includes(edit.marker))
                            .map((flush) => `flush:${flush.outcome}`),
                    ];
                    return {
                        n: edit.n,
                        elementId: edit.elementId,
                        cause,
                        sentIn,
                        receiptToMadeMs:
                            receiptAt === undefined ? undefined : Math.round(madeAt - receiptAt),
                        madeAt: Math.round(madeAt),
                        peerWriteOffset:
                            firstPeerAfterBase?.at === undefined
                                ? undefined
                                : Math.round(firstPeerAfterBase.at - madeAt),
                        importRevision: record?.revision,
                    };
                });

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
                for (const record of imports.filter((candidate) => candidate.wiped.length > 0)) {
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
                        attempts: tryMerges(base, theirs, ours, localMarkers, peerMarkers),
                    });
                }
                for (const write of dropped) {
                    const revision = write.documentRevision ?? 0;
                    const base = lastTextAt(host, revision);
                    if (!base) continue;
                    const localMarkers = markersIn(write.content, "L").filter(
                        (m) => !base.includes(m),
                    );
                    const basePeerMarkers = new Set(markersIn(base, "P"));
                    const peerMarkers = markersIn(write.theirs, "P").filter(
                        (m) => !basePeerMarkers.has(m),
                    );
                    const localElements = localEdits
                        .filter((edit) => localMarkers.includes(edit.marker))
                        .map((edit) => edit.elementId);
                    const peerElements = written
                        .filter((candidate) => peerMarkers.includes(candidate.marker))
                        .map((candidate) => candidate.elementId);
                    const textAtStart = host.textAt(revision);
                    mergeCases.push({
                        source: write.kind === "sync" ? "droppedSync" : "droppedFlush",
                        localMarkers,
                        peerMarkers,
                        sameElement: localElements.some((id) => peerElements.includes(id)),
                        oursNonMarkerLines: churnLines(base, write.content, localMarkers),
                        theirsNonMarkerLines: churnLines(base, write.theirs, peerMarkers),
                        attempts: tryMerges(
                            base,
                            write.theirs,
                            write.content,
                            localMarkers,
                            peerMarkers,
                        ),
                        note:
                            textAtStart === base ? undefined : "base differs from textAt(revision)",
                    });
                }

                const peerTexts = host.history
                    .filter((version) => version.cause === "outsideChange")
                    .map((version) => version.text);
                const syncProbe = taskSyncProbe();

                webview.dispose();
                webview = undefined;

                // Lines our export changes in a peer's text when nobody edits: the first, middle and last.
                const sampledPeerTexts = [
                    ...new Set([0, Math.floor(peerTexts.length / 2), peerTexts.length - 1]),
                ]
                    .map((index) => peerTexts[index])
                    .filter((text): text is string => text !== undefined);
                const oursOnPeerText: number[] = [];
                for (const text of sampledPeerTexts) {
                    oursOnPeerText.push(
                        churnLines(text, await ourSerialization(text, readyTimeoutMs), []),
                    );
                }

                // --- do the clean merges import in our editor? ---
                const importChecks = new Map<string, { imports: boolean; note?: string }>();
                for (const mergeCase of mergeCases) {
                    for (const attempt of Object.values(mergeCase.attempts)) {
                        if (!attempt.clean || !attempt.wellFormed || !attempt.merged) continue;
                        let check = importChecks.get(attempt.merged);
                        if (!check) {
                            check = await importsInEditor(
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
                    (Object.keys(MERGE_STRATEGIES) as MergeStrategyName[]).map((name) => {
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
                    variant: SYNC_VARIANT || "debounce",
                    taskSyncProbe: SYNC_VARIANT ? syncProbe : undefined,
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
                    receiptToImportDoneMs: stats(receiptToImportDone),
                    windowMs: { pre: Math.round(meanPre), post: Math.round(meanAccept) },
                    predictedLoss: {
                        postOnly: predicted(meanAccept),
                        preAndPost: predicted(meanAccept + meanPre),
                    },
                    syncs: {
                        accepted: host.syncs.filter((sync) => sync.outcome === "accepted").length,
                        dropped: host.syncs.filter((sync) => sync.outcome === "dropped").length,
                    },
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
                    logErrors: host.receivedCommands
                        .filter((command) => command.type === "LogErrorCommand")
                        .map((command) => (command as { message?: string }).message?.slice(0, 120)),
                    serializationLines: {
                        oursOnSource: churnLines(sourceXml, sourceAsOurs, []),
                        foreignOnSource: churnLines(sourceXml, sourceAsForeign, []),
                        foreignOnOurs: churnLines(
                            sourceAsOurs,
                            await foreignSerialization(sourceAsOurs),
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
                };
                console.log(`PEER_SIM_RESULT ${JSON.stringify(summary)}`);

                expect(made.length).toBeGreaterThan(0);
                expect(summary.peerLost).toEqual([]);
                expect(summary.canvasOnlyMarkers).toEqual([]);
            },
            DURATION_MS + 15 * 60_000,
        );
    },
);

type PairKind = "move" | "rename";

interface PairEdit {
    readonly kind: PairKind;
    readonly elementId: string;
    readonly text: string;
}

interface PairModeling extends LabelModeling {
    moveElements(elements: NamedElement[], delta: { x: number; y: number }): void;
}

const MODEL_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";
const BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI";
const DC_NS = "http://www.omg.org/spec/DD/20100524/DC";
const DI_NS = "http://www.omg.org/spec/DD/20100524/DI";

function addedLines(before: string, after: string): string[] {
    return (lineChanges(before, after) ?? []).flatMap((change) => change.added);
}

/** Every sequence flow's first and last waypoint touch its source's and target's bounds. */
function edgesTouchTheirShapes(xml: string): boolean {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const bounds = new Map<string, { x: number; y: number; width: number; height: number }>();
    for (const shape of parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNShape")) {
        const own = [...shape.children].find(
            (child) => child.namespaceURI === DC_NS && child.localName === "Bounds",
        );
        if (!own) continue;
        bounds.set(shape.getAttribute("bpmnElement") ?? "", {
            x: Number(own.getAttribute("x")),
            y: Number(own.getAttribute("y")),
            width: Number(own.getAttribute("width")),
            height: Number(own.getAttribute("height")),
        });
    }
    const flows = new Map<string, { source: string; target: string }>();
    for (const flow of parsed.getElementsByTagNameNS(MODEL_NS, "sequenceFlow")) {
        flows.set(flow.getAttribute("id") ?? "", {
            source: flow.getAttribute("sourceRef") ?? "",
            target: flow.getAttribute("targetRef") ?? "",
        });
    }
    const touches = (point: Element | undefined, shapeId: string): boolean => {
        const box = bounds.get(shapeId);
        if (!point || !box) return false;
        const x = Number(point.getAttribute("x"));
        const y = Number(point.getAttribute("y"));
        return (
            x >= box.x - 2 &&
            x <= box.x + box.width + 2 &&
            y >= box.y - 2 &&
            y <= box.y + box.height + 2
        );
    };
    return [...parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNEdge")].every((edge) => {
        const flow = flows.get(edge.getAttribute("bpmnElement") ?? "");
        const waypoints = [...edge.getElementsByTagNameNS(DI_NS, "waypoint")];
        return (
            flow !== undefined &&
            touches(waypoints[0], flow.source) &&
            touches(waypoints[waypoints.length - 1], flow.target)
        );
    });
}

describe.skipIf(!SIM_ENABLED || !ONLY.test("pairs"))(
    "crossing edit pairs merged by lines, without timing",
    () => {
        let webview: WebviewUnderTest | undefined;

        afterEach(() => {
            webview?.dispose();
            webview = undefined;
        });

        it("merges a local and a peer's bpmn-js move or rename of every pair of flow nodes", async () => {
            const opened = await ourSerialization(C7_ORDER_PROCESS_XML, 10_000);
            webview = await WebviewUnderTest.boot(bootstrap, { xml: opened });
            const { surface } = webview;
            const registry = surface.get<ElementRegistry>("elementRegistry");
            const modeling = surface.get<PairModeling>("modeling");
            const saver = surface.get<XmlSaver & { importXML(xml: string): Promise<unknown> }>(
                "bpmnjs",
            );
            const elementCount = registry.getAll().length;
            const elements = registry.getAll() as unknown as Array<
                NamedElement & { incoming?: NamedElement[]; outgoing?: NamedElement[] }
            >;
            const ids = elements
                .filter(
                    (element) =>
                        element.type !== "label" &&
                        element.businessObject?.$instanceOf?.("bpmn:FlowNode"),
                )
                .map((element) => element.id)
                .sort();
            const neighbours = new Map(
                ids.map((id) => {
                    const element = elements.find((candidate) => candidate.id === id);
                    const linked = [...(element?.incoming ?? []), ...(element?.outgoing ?? [])];
                    return [
                        id,
                        new Set(
                            linked.flatMap((flow) => {
                                const ends = flow as unknown as {
                                    source?: NamedElement;
                                    target?: NamedElement;
                                };
                                return [ends.source?.id, ends.target?.id].filter(
                                    (end): end is string => end !== undefined && end !== id,
                                );
                            }),
                        ),
                    ] as const;
                }),
            );

            // An undo does not restore a moved event's label height, so each edit starts from a fresh import.
            const editedText = async (kind: PairKind, id: string, tag: "L" | "P") => {
                await saver.importXML(opened);
                const element = registry.get(id) as unknown as NamedElement;
                if (kind === "move") {
                    modeling.moveElements([element], { x: 0, y: tag === "L" ? 80 : -80 });
                } else {
                    const name = element.businessObject?.name ?? "";
                    modeling.updateLabel(element, `${name} [${tag}]`);
                }
                const { xml = "" } = await saver.saveXML({ format: true });
                return xml;
            };
            const edits: Record<"L" | "P", PairEdit[]> = { L: [], P: [] };
            for (const tag of ["L", "P"] as const) {
                for (const kind of ["move", "rename"] as const) {
                    for (const elementId of ids) {
                        edits[tag].push({
                            kind,
                            elementId,
                            text: await editedText(kind, elementId, tag),
                        });
                    }
                }
            }
            webview.dispose();
            webview = undefined;

            const controlsTouch = [...edits.L, ...edits.P].every((edit) =>
                edgesTouchTheirShapes(edit.text),
            );
            const importChecks = new Map<string, boolean>();
            const rows: Array<Record<string, string | number>> = [];
            for (const local of edits.L) {
                for (const peer of edits.P) {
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
                    for (const [strategyName, strategy] of Object.entries(MERGE_STRATEGIES)) {
                        const hunks = strategy(opened, peer.text, local.text);
                        let outcome = "conflict";
                        if (hunks) {
                            const merged = patchText(peer.text, hunks);
                            const lines = new Set(merged.split("\n"));
                            const wellFormed = isWellFormed(merged);
                            let imports = importChecks.get(merged);
                            if (imports === undefined && wellFormed) {
                                imports = (
                                    await importsInEditor(
                                        merged,
                                        [local, peer]
                                            .filter((edit) => edit.kind === "rename")
                                            .map((edit) => (edit === local ? "[L]" : "[P]")),
                                        elementCount,
                                        10_000,
                                    )
                                ).imports;
                                importChecks.set(merged, imports);
                            }
                            outcome = [
                                "clean",
                                `wf=${wellFormed}`,
                                `imports=${imports ?? false}`,
                                `both=${wanted.every((line) => lines.has(line))}`,
                                `edgesTouch=${edgesTouchTheirShapes(merged)}`,
                            ].join(" ");
                        }
                        rows.push({
                            local: `${local.kind} ${local.elementId}`,
                            peer: `${peer.kind} ${peer.elementId}`,
                            relation,
                            strategy: strategyName,
                            outcome,
                        });
                    }
                }
            }
            console.log(
                `PEER_PAIRS_RESULT ${JSON.stringify({ controlsTouch, importsChecked: importChecks.size, rows })}`,
            );
            expect(controlsTouch).toBe(true);
        }, 600_000);

        it("names the lines our export changes in a foreign-serialized raw 500-node model", async () => {
            const foreign = await foreignSerialization(
                generateLargeC7Model(largeModelPresets[500]).xml,
            );
            const ours = await ourSerialization(foreign, 60_000);
            const changes = lineChanges(foreign, ours) ?? [];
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

const BURST_SIZES = String(import.meta.env.VITE_PEER_SIM_BURST_SIZES ?? "500,2000,5000")
    .split(",")
    .map(Number) as Array<keyof typeof largeModelPresets>;
const BURST_ROUNDS = Number(import.meta.env.VITE_PEER_SIM_BURST_ROUNDS ?? 3);
const BURST_SPACING_MS = Number(import.meta.env.VITE_PEER_SIM_BURST_SPACING_MS ?? 100);
const BURST_NUDGES = 5;

interface MovableElement extends NamedElement {
    readonly y: number;
}

/**
 * Shift+ArrowDown on the canvas, dispatched in the page: diagram-js moves the
 * selection 10 px in the keydown's own task.
 */
function nudgeSelectionDown(): void {
    const canvas = document.querySelector<SVGSVGElement>("#js-canvas .djs-container > svg");
    if (!canvas) throw new Error("The canvas is not on the page");
    canvas.focus();
    canvas.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", shiftKey: true, bubbles: true }),
    );
}

function median(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.length ? sorted[Math.floor(sorted.length / 2)] : Number.NaN;
}

describe.skipIf(!SIM_ENABLED || !ONLY.test("burst"))(
    "main-thread cost of a burst of nudges",
    () => {
        let webview: WebviewUnderTest | undefined;

        afterEach(() => {
            webview?.dispose();
            webview = undefined;
        });

        it.each(BURST_SIZES)(
            "%i nodes",
            async (size) => {
                const xml = generateLargeC7Model(largeModelPresets[size]).xml;
                webview = await WebviewUnderTest.boot(bootstrap, {
                    xml,
                    latency: LATENCY,
                    readyTimeoutMs: 120_000,
                });
                const { host, surface } = webview;
                await pause(1500);
                const registry = surface.get<ElementRegistry>("elementRegistry");
                const eventBus = surface.get<EventBus>("eventBus");
                const target = (registry.getAll() as unknown as MovableElement[]).find(
                    (element) => element.type === "bpmn:UserTask",
                );
                if (!target) throw new Error("No user task in the model");
                surface.get<{ select(element: unknown): void }>("selection").select(target);

                const exportMs: number[] = [];
                let exportStartedAt: number | undefined;
                eventBus.on("saveXML.start", 1_000_000_000, () => {
                    exportStartedAt = performance.now();
                });
                eventBus.on("saveXML.done", -1_000_000_000, () => {
                    if (exportStartedAt !== undefined) {
                        exportMs.push(performance.now() - exportStartedAt);
                    }
                    exportStartedAt = undefined;
                });
                const longTasks: Array<{ start: number; duration: number }> = [];
                const observer = new PerformanceObserver((list) => {
                    for (const entry of list.getEntries()) {
                        longTasks.push({ start: entry.startTime, duration: entry.duration });
                    }
                });
                observer.observe({ entryTypes: ["longtask"] });

                const rounds: Array<Record<string, unknown>> = [];
                for (let round = 0; round <= BURST_ROUNDS; round++) {
                    const exportsBefore = exportMs.length;
                    const syncsBefore = host.syncs.length;
                    const probeBefore = taskSyncProbe();
                    const yBefore = (registry.get(target.id) as unknown as MovableElement).y;
                    const firedAt: number[] = [];
                    const nudgeTaskMs: number[] = [];
                    const startedAt = performance.now();
                    await new Promise<void>((resolve) => {
                        for (let index = 0; index < BURST_NUDGES; index++) {
                            setTimeout(() => {
                                const firedFrom = performance.now();
                                firedAt.push(Math.round(firedFrom - startedAt));
                                nudgeSelectionDown();
                                // The next task runs once this one and its microtasks (the export) are done.
                                const channel = new MessageChannel();
                                channel.port1.onmessage = () => {
                                    nudgeTaskMs.push(performance.now() - firedFrom);
                                    if (nudgeTaskMs.length === BURST_NUDGES) resolve();
                                };
                                channel.port2.postMessage(null);
                            }, index * BURST_SPACING_MS);
                        }
                    });
                    // Today's sync fires 300 ms after the last change, 1 s after the first at most.
                    await pause(1500);
                    await vi.waitFor(() => expect(host.hasMessagesInFlight()).toBe(false), {
                        timeout: 10_000,
                        interval: 50,
                    });
                    await pause(300);
                    const endedAt = performance.now();
                    const probeAfter = taskSyncProbe();
                    const roundExports = exportMs.slice(exportsBefore);
                    const roundTasks = longTasks.filter(
                        (task) => task.start >= startedAt - 1 && task.start <= endedAt,
                    );
                    rounds.push({
                        round,
                        warmUp: round === 0,
                        firedAt,
                        nudgeTaskMs: nudgeTaskMs.map(Math.round),
                        movedPx: (registry.get(target.id) as unknown as MovableElement).y - yBefore,
                        exports: roundExports.length,
                        exportMs: roundExports.map((ms) => Number(ms.toFixed(1))),
                        totalExportMs: Number(
                            roundExports.reduce((total, ms) => total + ms, 0).toFixed(1),
                        ),
                        syncsSent: host.syncs.length - syncsBefore,
                        syncOutcomes: host.syncs.slice(syncsBefore).map((sync) => sync.outcome),
                        longTasks: roundTasks.map((task) => Math.round(task.duration)),
                        longestTaskMs: roundTasks.length
                            ? Math.round(Math.max(...roundTasks.map((task) => task.duration)))
                            : 0,
                        probe:
                            probeBefore && probeAfter
                                ? {
                                      scheduled: probeAfter.scheduled - probeBefore.scheduled,
                                      exports: probeAfter.exports - probeBefore.exports,
                                      coalesced: probeAfter.coalesced - probeBefore.coalesced,
                                      queuedBehindInFlight:
                                          probeAfter.queuedBehindInFlight -
                                          probeBefore.queuedBehindInFlight,
                                  }
                                : undefined,
                    });
                }
                observer.disconnect();
                const measured = rounds.filter((round) => !round.warmUp);
                console.log(
                    `PEER_BURST_RESULT ${JSON.stringify({
                        variant: SYNC_VARIANT || "debounce",
                        size,
                        spacingMs: BURST_SPACING_MS,
                        nudges: BURST_NUDGES,
                        median: {
                            exports: median(measured.map((round) => round.exports as number)),
                            totalExportMs: median(
                                measured.map((round) => round.totalExportMs as number),
                            ),
                            longestTaskMs: median(
                                measured.map((round) => round.longestTaskMs as number),
                            ),
                            longestNudgeTaskMs: median(
                                measured.map((round) =>
                                    Math.max(...(round.nudgeTaskMs as number[])),
                                ),
                            ),
                        },
                        rounds,
                    })}`,
                );
                expect(measured.every((round) => round.movedPx === BURST_NUDGES * 10)).toBe(true);
            },
            600_000,
        );
    },
);
