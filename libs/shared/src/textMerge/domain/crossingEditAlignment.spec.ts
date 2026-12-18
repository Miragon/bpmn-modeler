import { describe, expect, it } from "vitest";

import { elementsMisplacedByMerge } from "./bpmnElementBlocks";
import { mergeCrossingEdit } from "./crossingEdit";
import { lineMergeOf, patchText } from "./lineMerge";

/*
 * Seeded models of service tasks, crossed by two sides' edits as bpmn-js
 * writes them. `distinct` tasks differ in every line but the structural ones;
 * `twins` differ only in their first line, as pasted copies, and
 * `undrawn twins` have no diagram, as the lever study's twin fuzz has them.
 */

type Kind = "distinct" | "twins" | "undrawn twins";

interface Task {
    readonly id: string;
    readonly type: string;
    readonly topic: string;
    readonly documentation?: string;
    readonly properties: ReadonlyArray<readonly [string, string]>;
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

const blockOf = (task: Task): string[] => [
    `    <bpmn:${task.type} id="${task.id}" name="Send ${task.id}" camunda:type="external" camunda:topic="${task.topic}">`,
    ...(task.documentation
        ? [`      <bpmn:documentation>${task.documentation}</bpmn:documentation>`]
        : []),
    "      <bpmn:extensionElements>",
    "        <camunda:properties>",
    ...task.properties.map(
        ([name, value]) => `          <camunda:property name="${name}" value="${value}" />`,
    ),
    "        </camunda:properties>",
    "      </bpmn:extensionElements>",
    `    </bpmn:${task.type}>`,
];

const shapeOf = (task: Task): string[] => [
    `      <bpmndi:BPMNShape id="${task.id}_di" bpmnElement="${task.id}">`,
    `        <dc:Bounds x="${task.x}" y="${task.y}" width="100" height="80" />`,
    "      </bpmndi:BPMNShape>",
];

function documentOf(kind: Kind, tasks: readonly Task[], shapes: readonly Task[]): string {
    const diagram = [
        '  <bpmndi:BPMNDiagram id="Diagram_1">',
        '    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">',
        ...shapes.flatMap(shapeOf),
        "    </bpmndi:BPMNPlane>",
        "  </bpmndi:BPMNDiagram>",
    ];
    return [
        '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_1">',
        '  <bpmn:process id="Process_1">',
        ...tasks.flatMap(blockOf),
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
    "move",
] as const;

/** One side's edits: a replaced or restored task, and its shape, go to the end. */
function edited(base: readonly Task[], kind: Kind, random: () => number): string {
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
    const own = (task: Task, value: string) =>
        kind === "distinct" ? `${task.id}-${value}` : value;
    const tasks = [...base];
    const shapes = [...base];
    for (let count = 1 + Math.floor(random() * 3); count > 0; count--) {
        const index = Math.floor(random() * tasks.length);
        const task = tasks[index];
        const edit = pick(kind === "undrawn twins" ? EDITS.slice(0, -1) : EDITS);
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
                        : edit === "move"
                          ? {
                                ...task,
                                x: task.x + pick([-150, 150, 40]),
                                y: task.y + pick([0, 120]),
                            }
                          : task;
        const shapeAt = shapes.findIndex(({ id }) => id === task.id);
        if (edit === "type" || edit === "restore") {
            tasks.splice(index, 1);
            tasks.push(changed);
            shapes.splice(shapeAt, 1);
            shapes.push(changed);
        } else {
            tasks[index] = changed;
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
        type: "serviceTask",
        topic: kind === "distinct" ? `notify-${index}` : "send-mail",
        properties: [["channel", kind === "distinct" ? `channel-${index}` : "mail"]],
        x: 160 + 150 * (index % 3),
        y: 80 + 120 * Math.floor(index / 3),
    }));
    return {
        base: documentOf(kind, tasks, tasks),
        theirs: edited(tasks, kind, random),
        ours: edited(tasks, kind, random),
    };
}

/** Each task's block with its shape's, by id, as the gate reads an element; a twice-held id keeps both. */
function elementsOf(text: string): Map<string, string> {
    const elements = new Map<string, string>();
    const lines = text.split("\n");
    for (let start = 0; start < lines.length; start++) {
        const opened =
            /^ {4}<bpmn:\w+ id="([^"]+)"|^ {6}<bpmndi:BPMNShape id="[^"]+" bpmnElement="([^"]+)"/.exec(
                lines[start],
            );
        if (!opened) continue;
        const key = opened[1] ?? opened[2];
        const closing = opened[1] ? /^ {4}<\/bpmn:/ : /^ {6}<\/bpmndi:BPMNShape>/;
        let end = start;
        while (end < lines.length && !closing.test(lines[end])) end++;
        const block = lines.slice(start, end + 1).join("\n");
        elements.set(key, elements.has(key) ? `${elements.get(key)}\n${block}` : block);
    }
    return elements;
}

function myersMerge({ base, ours, theirs }: ReturnType<typeof caseOf>): string | undefined {
    const outcome = lineMergeOf(base, theirs, ours, {
        sameOnce: true,
        slideDown: true,
        sameStartClash: true,
    });
    return outcome.kind === "merged" ? patchText(theirs, outcome.hunks) : undefined;
}

function anchoredMerge(sides: ReturnType<typeof caseOf>): string | undefined {
    const merge = mergeCrossingEdit(sides);
    if (merge.kind === "alreadyMerged") return sides.theirs;
    return merge.kind === "merged" ? merge.text : undefined;
}

/**
 * Whether each element one side changed is as that side made it, each other
 * one as the document has it, and no element went or came; an element both
 * changed, in its node or its shape, is not judged.
 */
function placesEachEdit(sides: ReturnType<typeof caseOf>, merged: string): boolean {
    const [base, theirs, ours, result] = [sides.base, sides.theirs, sides.ours, merged].map(
        elementsOf,
    );
    for (const [key, block] of base) {
        const byOurs = ours.get(key) !== block;
        if (byOurs && theirs.get(key) !== block) continue;
        if (result.get(key) !== (byOurs ? ours.get(key) : theirs.get(key))) return false;
    }
    return result.size === base.size;
}

// The gate's reading of a merged text: bpmn-moddle refuses an id held twice, the element rule the rest.
function gateRefuses(sides: ReturnType<typeof caseOf>, merged: string): boolean {
    const ids = [...merged.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
    return new Set(ids).size < ids.length || elementsMisplacedByMerge(merged, sides).length > 0;
}

const CASES = 1000;

describe.each<Kind>(["distinct", "twins", "undrawn twins"])(
    "the crossing merge's anchored alignment on %s tasks",
    (kind) => {
        it("puts an edit into another element only where the gate refuses the merge", () => {
            for (let seed = 0; seed < CASES; seed++) {
                const sides = caseOf(kind, seed);
                const merged = anchoredMerge(sides);
                if (merged === undefined || placesEachEdit(sides, merged)) continue;

                expect(gateRefuses(sides, merged), `seed ${seed}`).toBe(true);
            }
        });

        it("keeps more crossings with each edit in its element than Myers keeps", () => {
            const kept = (merge: (sides: ReturnType<typeof caseOf>) => string | undefined) => {
                let count = 0;
                for (let seed = 0; seed < CASES; seed++) {
                    const sides = caseOf(kind, seed);
                    const merged = merge(sides);
                    if (merged !== undefined && !gateRefuses(sides, merged)) {
                        expect(placesEachEdit(sides, merged), `seed ${seed}`).toBe(true);
                        count++;
                    }
                }
                return count;
            };

            expect(kept(anchoredMerge)).toBeGreaterThan(kept(myersMerge));
        });
    },
);
