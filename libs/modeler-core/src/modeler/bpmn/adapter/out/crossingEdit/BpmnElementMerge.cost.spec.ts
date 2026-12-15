import { loadBpmnModdle, loadExecutionPackage } from "@miragon/bpmn-modeler-diff";
import { describe, expect, it, vi } from "vitest";

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../../../../../scripts/perf/largeBpmnModel.mjs";
import { mergeCrossingEdit } from "@miragon/bpmn-modeler-shared";

import { ModdleBpmnTextParser } from "../moddle/ModdleBpmnTextParser";
import { BpmnCrossingEditRules } from "./BpmnCrossingEditRules";
import { mergeCrossingEditByElement } from "./BpmnElementMerge";

/**
 * Spike #3037, Q2: what Way 1 (line merge, then the element merge on a
 * refusal, then the gate) costs on the host at 500 and 2000 nodes, per pair
 * kind on one service task, 2 warm-ups and 15 runs. Skipped unless
 * ELEMENT_MERGE_COST=1; each kind logs one `ELEMENT_MERGE_COST {json}` line.
 * From the repository root:
 *
 *   ELEMENT_MERGE_COST=1 corepack yarn vitest run --project modeler-core --silent=false \
 *     libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnElementMerge.cost.spec.ts
 */

const WARM_UPS = 2;
// Overridable only for a functional smoke run; the measurement uses 15.
const RUNS = Number(process.env.ELEMENT_MERGE_COST_RUNS ?? 15);

const layoutRepair = vi.hoisted(() => ({ ms: 0 }));
const saxScans = vi.hoisted(() => ({ count: 0, ms: 0 }));

// bpmn-diff's namespace and root-element scans; moddle's own saxen is loaded outside the mock.
vi.mock("saxen", async (importOriginal) => {
    const original = await importOriginal<{ Parser: new (...args: unknown[]) => object }>();
    function TimedParser(...args: unknown[]) {
        const parser = new original.Parser(...args) as { parse: (xml: string) => unknown };
        const parse = parser.parse;
        parser.parse = (xml: string) => {
            const startedAt = performance.now();
            try {
                return parse.call(parser, xml);
            } finally {
                saxScans.count++;
                saxScans.ms += performance.now() - startedAt;
            }
        };
        return parser;
    }
    return { ...original, Parser: TimedParser };
});

vi.mock(
    "../../../../../../../bpmn-merge/src/build/domain/layout/layoutDrawingRepair",
    async (importOriginal) => {
        const original =
            await importOriginal<
                typeof import("../../../../../../../bpmn-merge/src/build/domain/layout/layoutDrawingRepair")
            >();
        return {
            ...original,
            repairIntroducedSpots: (...args: Parameters<typeof original.repairIntroducedSpots>) => {
                const startedAt = performance.now();
                try {
                    return original.repairIntroducedSpots(...args);
                } finally {
                    layoutRepair.ms += performance.now() - startedAt;
                }
            },
        };
    },
);

interface ModdleCounts {
    documentParses: number;
    documentParseMs: number;
    elementParses: number;
    elementParseMs: number;
    unitWrites: number;
    unitWriteMs: number;
    documentWrites: number;
    documentWriteMs: number;
}

const counts: ModdleCounts = emptyCounts();

function emptyCounts(): ModdleCounts {
    return {
        documentParses: 0,
        documentParseMs: 0,
        elementParses: 0,
        elementParseMs: 0,
        unitWrites: 0,
        unitWriteMs: 0,
        documentWrites: 0,
        documentWriteMs: 0,
    };
}

/** Counts and times every parse and write of bpmn-moddle; both run synchronously inside the returned promise. */
let instrumented = false;

async function instrumentModdle(): Promise<void> {
    if (instrumented) return;
    instrumented = true;
    const prototype = Object.getPrototypeOf((await loadBpmnModdle())()) as {
        fromXML: (xml: string, ...rest: unknown[]) => Promise<unknown>;
        toXML: (element: { $type?: string }, ...rest: unknown[]) => Promise<unknown>;
    };
    const { fromXML, toXML } = prototype;
    prototype.fromXML = function (this: unknown, xml: string, ...rest: unknown[]) {
        const startedAt = performance.now();
        const parsing = fromXML.call(this, xml, ...rest);
        const ms = performance.now() - startedAt;
        const isDocument = typeof rest[0] !== "string" || rest[0] === "bpmn:Definitions";
        if (isDocument) {
            counts.documentParses++;
            counts.documentParseMs += ms;
        } else {
            counts.elementParses++;
            counts.elementParseMs += ms;
        }
        return parsing;
    };
    prototype.toXML = function (this: unknown, element: { $type?: string }, ...rest: unknown[]) {
        const startedAt = performance.now();
        const writing = toXML.call(this, element, ...rest);
        const ms = performance.now() - startedAt;
        if (element.$type === "bpmn:Definitions") {
            counts.documentWrites++;
            counts.documentWriteMs += ms;
        } else {
            counts.unitWrites++;
            counts.unitWriteMs += ms;
        }
        return writing;
    };
}

/** The longest stretch the event loop did not turn while `work` ran. */
async function withLongestStretch<T>(work: () => Promise<T>): Promise<{ value: T; longestMs: number }> {
    let longestMs = 0;
    let last = performance.now();
    let ticking = true;
    const tick = () => {
        const now = performance.now();
        longestMs = Math.max(longestMs, now - last);
        last = now;
        if (ticking) setImmediate(tick);
    };
    setImmediate(tick);
    last = performance.now();
    const value = await work();
    ticking = false;
    longestMs = Math.max(longestMs, performance.now() - last);
    return { value, longestMs };
}

const TASK_START_TAG = (id: string) => new RegExp(`(<bpmn:serviceTask id="${id}"[^>]*)>`);

const rename = (text: string, id: string, name: string) =>
    text.replace(TASK_START_TAG(id), (_tag, open: string) =>
        `${open.replace(/name="[^"]*"/, `name="${name}"`)}>`,
    );
const setJobPriority = (text: string, id: string) =>
    text.replace(TASK_START_TAG(id), (_tag, open: string) => `${open} camunda:jobPriority="5">`);
const addDocumentation = (text: string, id: string) =>
    text.replace(
        TASK_START_TAG(id),
        (_tag, open: string) => `${open}><bpmn:documentation>Look twice</bpmn:documentation>`,
    );
const moveShape = (text: string, id: string, dx: number) =>
    text.replace(
        new RegExp(`(<bpmndi:BPMNShape id="${id}_di"[^>]*><dc:Bounds x=")([^"]+)"`),
        (_match, open: string, x: string) => `${open}${Number(x) + dx}"`,
    );

interface PairKind {
    readonly name: string;
    readonly set: "D" | "S";
    readonly theirs: (text: string, id: string) => string;
    readonly ours: (text: string, id: string) => string;
    readonly keepsBoth?: (merged: string) => boolean;
    /** After an undo of `ours`: the peer's change is there and the page's is gone. */
    readonly undone?: (text: string) => boolean;
}

const PAIR_KINDS: readonly PairKind[] = [
    {
        name: "rename/attribute",
        set: "D",
        theirs: (text, id) => rename(text, id, "Peer name"),
        ours: setJobPriority,
        keepsBoth: (merged) => /name="Peer name" [^>]*camunda:jobPriority="5"/.test(merged),
        undone: (text) => text.includes('name="Peer name"') && !text.includes('camunda:jobPriority="5"'),
    },
    {
        name: "rename/documentation",
        set: "D",
        theirs: (text, id) => rename(text, id, "Peer name"),
        ours: addDocumentation,
        keepsBoth: (merged) =>
            merged.includes('name="Peer name"') && merged.includes("Look twice"),
        undone: (text) => text.includes('name="Peer name"') && !text.includes("Look twice"),
    },
    {
        name: "rename/rename",
        set: "S",
        theirs: (text, id) => rename(text, id, "Peer name"),
        ours: (text, id) => rename(text, id, "Page name"),
    },
    {
        name: "move/move",
        set: "S",
        theirs: (text, id) => moveShape(text, id, 30),
        ours: (text, id) => moveShape(text, id, 60),
    },
];

const nearestRank = (values: readonly number[], fraction: number) =>
    [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1] as number;
const rounded = (value: number) => Math.round(value * 10) / 10;

function churnLines(theirs: string, merged: string): number {
    const kept = new Set(merged.split("\n"));
    return theirs.split("\n").filter((line) => !kept.has(line)).length;
}

describe.skipIf(process.env.ELEMENT_MERGE_COST !== "1")("the cost of Way 1 on the host", () => {
    it.each([500, 2000] as const)("on the %s-node model", { timeout: 1_200_000 }, async (nodes) => {
        await instrumentModdle();
        const { xml: base } = generateLargeC7Model(largeModelPresets[nodes]);
        const rows = largeModelPresets[nodes].rows;
        const id = `svc_${rows / 2}_21`;
        expect(base).toContain(`id="${id}"`);
        const rules = new BpmnCrossingEditRules(new ModdleBpmnTextParser());

        for (const kind of PAIR_KINDS) {
            const sides = { base, theirs: kind.theirs(base, id), ours: kind.ours(base, id) };
            expect(sides.theirs).not.toBe(base);
            expect(sides.ours).not.toBe(base);
            const samples: {
                mergeMs: number;
                gateMs: number;
                longestMs: number;
                counts: ModdleCounts;
                gateParses: number;
                layoutRepairMs: number;
                saxScans: { count: number; ms: number };
            }[] = [];
            let lastOutcome: Awaited<ReturnType<typeof mergeCrossingEditByElement>> | undefined;
            for (let run = 0; run < WARM_UPS + RUNS; run++) {
                Object.assign(counts, emptyCounts());
                layoutRepair.ms = 0;
                saxScans.count = 0;
                saxScans.ms = 0;
                const startedAt = performance.now();
                const { value: outcome, longestMs: mergeLongestMs } = await withLongestStretch(() =>
                    mergeCrossingEditByElement(sides),
                );
                const mergeMs = performance.now() - startedAt;
                const mergeCounts = { ...counts };
                const repairMs = layoutRepair.ms;
                const scans = { ...saxScans };
                let gateMs = 0;
                let gateLongestMs = 0;
                const parsesBeforeGate = counts.documentParses;
                if (outcome.kind === "merged") {
                    const gateStart = performance.now();
                    const gate = await withLongestStretch(() => rules.admitMerged(outcome.text, sides));
                    gateMs = performance.now() - gateStart;
                    gateLongestMs = gate.longestMs;
                    expect(gate.value).toBe("admitted");
                }
                lastOutcome = outcome;
                if (run >= WARM_UPS) {
                    samples.push({
                        mergeMs,
                        gateMs,
                        longestMs: Math.max(mergeLongestMs, gateLongestMs),
                        counts: mergeCounts,
                        gateParses: counts.documentParses - parsesBeforeGate,
                        layoutRepairMs: repairMs,
                        saxScans: scans,
                    });
                }
            }
            const totals = samples.map(({ mergeMs, gateMs }) => mergeMs + gateMs);
            const mean = (pick: (sample: (typeof samples)[number]) => number) =>
                rounded(samples.reduce((sum, sample) => sum + pick(sample), 0) / samples.length);
            const outcome = lastOutcome!;
            console.log(
                `ELEMENT_MERGE_COST ${JSON.stringify({
                    nodes,
                    characters: base.length,
                    kind: kind.name,
                    set: kind.set,
                    outcome: outcome.kind,
                    fallback: outcome.fallback,
                    peerWon: outcome.peerWon,
                    keepsBoth:
                        kind.keepsBoth && outcome.kind === "merged"
                            ? kind.keepsBoth(outcome.text)
                            : undefined,
                    churnLines:
                        outcome.kind === "merged" ? churnLines(sides.theirs, outcome.text) : undefined,
                    runs: samples.length,
                    totalMedianMs: rounded(nearestRank(totals, 0.5)),
                    totalP95Ms: rounded(nearestRank(totals, 0.95)),
                    mergeMedianMs: rounded(nearestRank(samples.map((s) => s.mergeMs), 0.5)),
                    gateMedianMs: rounded(nearestRank(samples.map((s) => s.gateMs), 0.5)),
                    longestSyncMedianMs: rounded(nearestRank(samples.map((s) => s.longestMs), 0.5)),
                    longestSyncMaxMs: rounded(Math.max(...samples.map((s) => s.longestMs))),
                    documentParsesPerMerge: samples[0]!.counts.documentParses,
                    elementParsesPerMerge: samples[0]!.counts.elementParses,
                    gateParses: samples[0]!.gateParses,
                    unitWritesPerMerge: samples[0]!.counts.unitWrites,
                    documentWritesPerMerge: samples[0]!.counts.documentWrites,
                    namespaceScansPerMerge: samples[0]!.saxScans.count,
                    meanSplitMs: {
                        documentParses: mean((s) => s.counts.documentParseMs),
                        elementParses: mean((s) => s.counts.elementParseMs),
                        unitWrites: mean((s) => s.counts.unitWriteMs),
                        documentWrites: mean((s) => s.counts.documentWriteMs),
                        layoutRepairs: mean((s) => s.layoutRepairMs),
                        namespaceScans: mean((s) => s.saxScans.ms),
                        restOfMerge: mean(
                            (s) =>
                                s.mergeMs -
                                s.saxScans.ms -
                                s.counts.documentParseMs -
                                s.counts.elementParseMs -
                                s.counts.unitWriteMs -
                                s.counts.documentWriteMs -
                                s.layoutRepairMs,
                        ),
                        gate: mean((s) => s.gateMs),
                    },
                })}`,
            );
        }
    });

    it.each([500, 2000] as const)(
        "churn on our own serialisation of the %s-node model (no timing)",
        { timeout: 600_000 },
        async (nodes) => {
            const { xml } = generateLargeC7Model(largeModelPresets[nodes]);
            const { prefix, descriptor } = await loadExecutionPackage("camunda");
            const moddle = (await loadBpmnModdle())({ [prefix]: descriptor });
            const { rootElement } = await moddle.fromXML(xml);
            const base = (await moddle.toXML(rootElement, { format: true })).xml;
            const id = `svc_${largeModelPresets[nodes].rows / 2}_21`;
            for (const kind of PAIR_KINDS.filter(({ set }) => set === "D")) {
                const sides = { base, theirs: kind.theirs(base, id), ours: kind.ours(base, id) };
                const outcome = await mergeCrossingEditByElement(sides);
                const lost =
                    outcome.kind === "merged"
                        ? sides.theirs.split("\n").filter((line) => !outcome.text.split("\n").includes(line))
                        : [];
                console.log(
                    `ELEMENT_MERGE_CHURN ${JSON.stringify({
                        nodes,
                        kind: kind.name,
                        outcome: outcome.kind,
                        fallback: outcome.fallback,
                        keepsBoth:
                            kind.keepsBoth && outcome.kind === "merged" ? kind.keepsBoth(outcome.text) : undefined,
                        churnLines: lost.length,
                        churnSample: lost.slice(0, 3).map((line) => line.trim()),
                    })}`,
                );
            }
        },
    );
    // Q5, Way 1b: the page undoes its own edit after the peer's crossed it and Way 1 merged both.
    const UNDO_MERGES = {
        line: async (sides: Parameters<typeof mergeCrossingEdit>[0]) => mergeCrossingEdit(sides),
        way1: mergeCrossingEditByElement,
    } as const;

    it.each([
        [500, "generator"],
        [2000, "generator"],
        [500, "ours"],
        [2000, "ours"],
    ] as const)(
        "undo as a revert merge on the %s-node model (%s serialisation)",
        { timeout: 1_200_000 },
        async (nodes, serialisation) => {
            const generated = generateLargeC7Model(largeModelPresets[nodes]).xml;
            let base = generated;
            if (serialisation === "ours") {
                const { prefix, descriptor } = await loadExecutionPackage("camunda");
                const moddle = (await loadBpmnModdle())({ [prefix]: descriptor });
                const { rootElement } = await moddle.fromXML(generated);
                base = (await moddle.toXML(rootElement, { format: true })).xml;
            }
            const id = `svc_${largeModelPresets[nodes].rows / 2}_21`;
            const rules = new BpmnCrossingEditRules(new ModdleBpmnTextParser());
            for (const kind of PAIR_KINDS.filter(({ undone }) => undone)) {
                const after = kind.ours(base, id);
                const crossing = await mergeCrossingEditByElement({
                    base,
                    theirs: kind.theirs(base, id),
                    ours: after,
                });
                expect(crossing.kind).toBe("merged");
                if (crossing.kind !== "merged") continue;
                const current = crossing.text;
                const undoSides = { base: after, ours: base, theirs: current };
                for (const [mergeName, merge] of Object.entries(UNDO_MERGES)) {
                    const totals: number[] = [];
                    const longest: number[] = [];
                    let last: Awaited<ReturnType<typeof merge>> | undefined;
                    let gate: string | undefined;
                    for (let run = 0; run < WARM_UPS + RUNS; run++) {
                        const startedAt = performance.now();
                        const { value: undone, longestMs } = await withLongestStretch(async () => {
                            const merged = await merge(undoSides);
                            if (merged.kind === "merged") gate = await rules.admitMerged(merged.text, undoSides);
                            return merged;
                        });
                        if (run >= WARM_UPS) {
                            totals.push(performance.now() - startedAt);
                            longest.push(longestMs);
                        }
                        last = undone;
                    }
                    const undone = last!;
                    const text = undone.kind === "merged" ? undone.text : undone.kind === "alreadyMerged" ? current : undefined;
                    console.log(
                        `ELEMENT_MERGE_UNDO ${JSON.stringify({
                            nodes,
                            serialisation,
                            kind: kind.name,
                            crossingOutcome: crossing.kind,
                            undoMerge: mergeName,
                            outcome: undone.kind,
                            fallback: (undone as { fallback?: string }).fallback,
                            gate,
                            verdict:
                                text === undefined
                                    ? "refused"
                                    : !text.includes('name="Peer name"')
                                      ? "peerReverted"
                                      : kind.undone!(text)
                                        ? "applied"
                                        : "partial",
                            runs: totals.length,
                            totalMedianMs: rounded(nearestRank(totals, 0.5)),
                            totalP95Ms: rounded(nearestRank(totals, 0.95)),
                            longestSyncMedianMs: rounded(nearestRank(longest, 0.5)),
                            longestSyncMaxMs: rounded(Math.max(...longest)),
                        })}`,
                    );
                }
            }
        },
    );
});
