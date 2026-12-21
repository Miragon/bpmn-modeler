import { describe, expect, it } from "vitest";

import { statisticalCases } from "../../../../../vitest.shared";

import { elementsMisplacedByMerge } from "./bpmnElementBlocks";
import { mergeCrossingEdit } from "./crossingEdit";
import { lineMergeOf, patchText } from "./lineMerge";

/*
 * Seeded models of service tasks and one subprocess, crossed by two sides'
 * edits as bpmn-js writes them. `distinct` tasks differ in every line but the
 * structural ones; `twins` differ only in their first line, as pasted copies,
 * and `undrawn twins` have no diagram.
 */

type Kind = "distinct" | "twins" | "undrawn twins";

interface Task {
    readonly id: string;
    readonly diId: string;
    readonly type: string;
    readonly topic: string;
    readonly documentation?: string;
    readonly properties: ReadonlyArray<readonly [string, string]>;
    readonly inSubprocess: boolean;
    readonly x: number;
    readonly y: number;
}

function randomOf(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const blockOf = (task: Task): string[] => {
    const indent = task.inSubprocess ? "      " : "    ";
    return [
        `<bpmn:${task.type} id="${task.id}" name="Send ${task.diId}" camunda:type="external" camunda:topic="${task.topic}">`,
        ...(task.documentation
            ? [`  <bpmn:documentation>${task.documentation}</bpmn:documentation>`]
            : []),
        "  <bpmn:extensionElements>",
        "    <camunda:properties>",
        ...task.properties.map(
            ([name, value]) => `      <camunda:property name="${name}" value="${value}" />`,
        ),
        "    </camunda:properties>",
        "  </bpmn:extensionElements>",
        `</bpmn:${task.type}>`,
    ].map((line) => `${indent}${line}`);
};

const shapeOf = (task: Pick<Task, "id" | "diId" | "x" | "y">): string[] => [
    `      <bpmndi:BPMNShape id="${task.diId}" bpmnElement="${task.id}">`,
    `        <dc:Bounds x="${task.x}" y="${task.y}" width="100" height="80" />`,
    "      </bpmndi:BPMNShape>",
];

const SUBPROCESS = { id: "Sub_1", diId: "Sub_1_di", x: 160, y: 400 };

function documentOf(kind: Kind, tasks: readonly Task[], shapes: readonly Task[]): string {
    const diagram = [
        '  <bpmndi:BPMNDiagram id="Diagram_1">',
        '    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">',
        ...shapeOf(SUBPROCESS),
        ...shapes.flatMap(shapeOf),
        "    </bpmndi:BPMNPlane>",
        "  </bpmndi:BPMNDiagram>",
    ];
    return [
        '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_1">',
        '  <bpmn:process id="Process_1">',
        ...tasks.filter((task) => !task.inSubprocess).flatMap(blockOf),
        '    <bpmn:subProcess id="Sub_1">',
        ...tasks.filter((task) => task.inSubprocess).flatMap(blockOf),
        "    </bpmn:subProcess>",
        "  </bpmn:process>",
        ...(kind === "undrawn twins" ? [] : diagram),
        "</bpmn:definitions>",
        "",
    ].join("\n");
}

const EDITS = [
    "property",
    "addProperty",
    "documentation",
    "topic",
    "type",
    "restore",
    "delete",
    "reparent",
    "rename",
    "move",
] as const;

// Without a diagram, a rename reads as a delete and an add, and no DI node pairs the two.
const UNDRAWN_EDITS = EDITS.filter((edit) => edit !== "rename" && edit !== "move");

/** One side's edits: a replaced or restored task, and its shape, go to the end. */
function edited(base: readonly Task[], kind: Kind, random: () => number, side: string): string {
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
    const own = (task: Task, value: string) =>
        kind === "distinct" ? `${task.diId}-${value}` : value;
    const tasks = [...base];
    const shapes = [...base];
    for (let count = 1 + Math.floor(random() * 3); count > 0 && tasks.length > 0; count--) {
        const index = Math.floor(random() * tasks.length);
        const task = tasks[index];
        const edit = pick(kind === "undrawn twins" ? UNDRAWN_EDITS : EDITS);
        const shapeAt = shapes.findIndex(({ diId }) => diId === task.diId);
        if (edit === "delete") {
            tasks.splice(index, 1);
            shapes.splice(shapeAt, 1);
            continue;
        }
        const [name] = task.properties[0];
        const changed: Task =
            edit === "property"
                ? {
                      ...task,
                      properties: [
                          [name, own(task, pick(["sms", "fax", "push"]))],
                          ...task.properties.slice(1),
                      ],
                  }
                : edit === "addProperty"
                  ? {
                        ...task,
                        properties: [
                            ...task.properties,
                            ["retries", own(task, String(1 + Math.floor(random() * 4)))],
                        ],
                    }
                  : edit === "documentation"
                    ? { ...task, documentation: own(task, pick(["Check first", "Ask legal"])) }
                    : edit === "topic"
                      ? { ...task, topic: own(task, pick(["send-sms", "notify"])) }
                      : edit === "type"
                        ? {
                              ...task,
                              type: task.type === "serviceTask" ? "sendTask" : "serviceTask",
                          }
                        : edit === "rename"
                          ? { ...task, id: `${task.id}_${side}` }
                          : edit === "reparent"
                            ? { ...task, inSubprocess: true, y: SUBPROCESS.y + 60 }
                            : edit === "move"
                              ? {
                                    ...task,
                                    x: task.x + pick([-150, 150, 40]),
                                    y: task.y + pick([0, 120]),
                                }
                              : task;
        if (edit === "type" || edit === "restore" || edit === "reparent") {
            tasks.splice(index, 1);
            tasks.push(changed);
        } else {
            tasks[index] = changed;
        }
        if (edit === "type" || edit === "restore") {
            shapes.splice(shapeAt, 1);
            shapes.push(changed);
        } else {
            shapes[shapeAt] = changed;
        }
    }
    return documentOf(kind, tasks, shapes);
}

function caseOf(kind: Kind, seed: number) {
    const random = randomOf(seed);
    const size = [3, 4, 6, 9][Math.floor(random() * 4)];
    const tasks: Task[] = Array.from({ length: size }, (_, index) => ({
        id: `Task_${index}`,
        diId: `Task_${index}_di`,
        type: "serviceTask",
        topic: kind === "distinct" ? `notify-${index}` : "send-mail",
        properties: [["channel", kind === "distinct" ? `channel-${index}` : "mail"]],
        inSubprocess: false,
        x: 160 + 150 * (index % 3),
        y: 80 + 120 * Math.floor(index / 3),
    }));
    return {
        base: documentOf(kind, tasks, tasks),
        theirs: edited(tasks, kind, random, "theirs"),
        ours: edited(tasks, kind, random, "ours"),
    };
}

/**
 * Each task's node and each shape apart, keyed so that a rename keeps the
 * key: a shape by its id, a node by the id of the shape that draws it, else
 * by its own. A key held twice keeps both blocks.
 */
function partsOf(text: string): Map<string, string> {
    const lines = text.split("\n");
    const drawnBy = new Map(
        [...text.matchAll(/<bpmndi:BPMNShape id="([^"]+)" bpmnElement="([^"]+)"/g)].map(
            ([, diId, id]) => [id, diId],
        ),
    );
    const parts = new Map<string, string>();
    for (let start = 0; start < lines.length; start++) {
        const opened =
            /^( *)<bpmn:(?:serviceTask|sendTask) id="([^"]+)"|^ {6}<bpmndi:BPMNShape id="([^"]+)"/.exec(
                lines[start],
            );
        if (!opened) continue;
        const [, indent, id, diId] = opened;
        const key = diId ? `shape ${diId}` : `node ${drawnBy.get(id) ?? id}`;
        const closing = diId ? /^ {6}<\/bpmndi:BPMNShape>/ : new RegExp(`^${indent}</bpmn:`);
        let end = start;
        while (end < lines.length && !closing.test(lines[end])) end++;
        const block = lines.slice(start, end + 1).join("\n");
        parts.set(key, parts.has(key) ? `${parts.get(key)}\n${block}` : block);
    }
    return parts;
}

/**
 * Whether each part one side changed is as that side made it, each part both
 * changed alike as both made it, and each other part as the document has it.
 * A part both changed otherwise is not judged, unless one side deleted it: then
 * the merge must not hold it.
 */
function placesEachEdit(sides: ReturnType<typeof caseOf>, merged: string): boolean {
    const [base, theirs, ours, result] = [sides.base, sides.theirs, sides.ours, merged].map(
        partsOf,
    );
    const keys = new Set([base, theirs, ours, result].flatMap((parts) => [...parts.keys()]));
    return [...keys].every((key) => {
        const [before, byTheirs, byOurs, after] = [base, theirs, ours, result].map((parts) =>
            parts.get(key),
        );
        const theirsChanged = byTheirs !== before;
        if (byOurs !== before && theirsChanged && byOurs !== byTheirs) {
            return (byOurs !== undefined && byTheirs !== undefined) || after === undefined;
        }
        return after === (theirsChanged ? byTheirs : byOurs);
    });
}

// The gate's reading of a merged text: bpmn-moddle refuses an id held twice and a shape of no element, the element rule the rest.
function gateRefuses(sides: ReturnType<typeof caseOf>, merged: string): boolean {
    const ids = [...merged.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
    const drawsNothing = [...merged.matchAll(/ bpmnElement="([^"]+)"/g)].some(
        ([, id]) => !ids.includes(id),
    );
    return (
        new Set(ids).size < ids.length ||
        drawsNothing ||
        elementsMisplacedByMerge(merged, sides).length > 0
    );
}

/** A merged text for the gate, or the document the merge left as it was, or nothing. */
type Merge = { readonly gated: string } | { readonly unchanged: string } | undefined;

function myersMerge({ base, ours, theirs }: ReturnType<typeof caseOf>): Merge {
    const outcome = lineMergeOf(base, theirs, ours, {
        sameOnce: true,
        slideDown: true,
        sameStartClash: true,
        putBackClash: true,
    });
    if (outcome.kind !== "merged") return undefined;
    const text = patchText(theirs, outcome.hunks);
    return text === theirs ? { unchanged: text } : { gated: text };
}

function anchoredMerge(sides: ReturnType<typeof caseOf>): Merge {
    const merge = mergeCrossingEdit(sides);
    if (merge.kind === "alreadyMerged") return { unchanged: sides.theirs };
    return merge.kind === "merged" ? { gated: merge.text } : undefined;
}

const CASES = statisticalCases(1000);
// Instrumented by Stryker on a CI runner, a thousand cases outlast the 5 s default.
const FUZZ_TIMEOUT = { timeout: 60_000 };

describe.each<Kind>(["distinct", "twins", "undrawn twins"])(
    "the crossing merge's anchored alignment on %s tasks",
    (kind) => {
        it(
            "puts an edit into another part only where the gate refuses the merge",
            FUZZ_TIMEOUT,
            () => {
                for (let seed = 0; seed < CASES; seed++) {
                    const sides = caseOf(kind, seed);
                    const merge = anchoredMerge(sides);
                    if (merge === undefined) continue;
                    if ("unchanged" in merge) {
                        expect(placesEachEdit(sides, merge.unchanged), `seed ${seed}`).toBe(true);
                    } else if (!placesEachEdit(sides, merge.gated)) {
                        expect(gateRefuses(sides, merge.gated), `seed ${seed}`).toBe(true);
                    }
                }
            },
        );

        it("keeps more crossings with each edit in its part than Myers keeps", FUZZ_TIMEOUT, () => {
            const kept = (mergeOf: (sides: ReturnType<typeof caseOf>) => Merge) => {
                let count = 0;
                for (let seed = 0; seed < CASES; seed++) {
                    const sides = caseOf(kind, seed);
                    const merge = mergeOf(sides);
                    if (merge === undefined) continue;
                    const text = "gated" in merge ? merge.gated : merge.unchanged;
                    if ("gated" in merge && gateRefuses(sides, text)) continue;
                    expect(placesEachEdit(sides, text), `seed ${seed}`).toBe(true);
                    count++;
                }
                return count;
            };

            expect(kept(anchoredMerge)).toBeGreaterThan(kept(myersMerge));
        });
    },
);
