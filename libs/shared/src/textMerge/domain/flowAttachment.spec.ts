import { describe, expect, it } from "vitest";
import { expectLinearTime, LINEAR_TIME_TIMEOUT } from "../../testing/linearTime";

import { flowsDetachedByMerge } from "./flowAttachment";

type Point = readonly [x: number, y: number];

interface Diagram {
    readonly shapes: Readonly<
        Record<string, readonly [x: number, y: number, w: number, h: number]>
    >;
    readonly flows: Readonly<Record<string, readonly [source: string, target: string, ...Point[]]>>;
    readonly flowTag?: string;
    readonly extraPlane?: string;
}

function bpmn({ shapes, flows, flowTag = "sequenceFlow", extraPlane = "" }: Diagram): string {
    const flowLines = Object.entries(flows).map(
        ([id, [source, target]]) =>
            `<bpmn:${flowTag} id="${id}" sourceRef="${source}" targetRef="${target}" />`,
    );
    const shapeLines = Object.entries(shapes).map(
        ([id, [x, y, width, height]]) =>
            `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"><dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}" /></bpmndi:BPMNShape>`,
    );
    const edgeLines = Object.entries(flows).map(([id, [, , ...points]]) => {
        const waypoints = points.map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`).join("");
        return `<bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${waypoints}</bpmndi:BPMNEdge>`;
    });
    return [
        `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL">`,
        `<bpmn:process id="Process_1">`,
        ...flowLines,
        `</bpmn:process>`,
        `<bpmndi:BPMNDiagram id="Diagram_1"><bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">`,
        ...shapeLines,
        extraPlane,
        ...edgeLines,
        `</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>`,
        `</bpmn:definitions>`,
    ].join("\n");
}

const TASK_AT_HOME = [240, 80, 100, 80] as const;
const TASK_MOVED_DOWN = [240, 180, 100, 80] as const;
const NEXT_TASK = [400, 80, 100, 80] as const;
const ATTACHED_FLOW = ["Task_1", "Task_2", [340, 120], [400, 120]] as const;

const moved = bpmn({ shapes: { Task_1: TASK_MOVED_DOWN }, flows: {} });
const appended = bpmn({
    shapes: { Task_1: TASK_AT_HOME, Task_2: NEXT_TASK },
    flows: { Flow_2: ATTACHED_FLOW },
});
const movedAndAppended = bpmn({
    shapes: { Task_1: TASK_MOVED_DOWN, Task_2: NEXT_TASK },
    flows: { Flow_2: ATTACHED_FLOW },
});

describe("flowsDetachedByMerge", () => {
    it.each([
        {
            case: "a flow the append drew from where the move took its source away",
            merged: movedAndAppended,
            ours: appended,
            theirs: moved,
            detached: ["Flow_2"],
        },
        {
            case: "that flow where the peer appended and we moved",
            merged: movedAndAppended,
            ours: moved,
            theirs: appended,
            detached: ["Flow_2"],
        },
        {
            case: "a flow whose target the move took away",
            merged: bpmn({
                shapes: { Task_1: TASK_AT_HOME, Task_2: [400, 280, 100, 80] },
                flows: { Flow_2: ATTACHED_FLOW },
            }),
            ours: appended,
            theirs: moved,
            detached: ["Flow_2"],
        },
        {
            case: "no flow where every flow touches its shapes",
            merged: appended,
            ours: appended,
            theirs: moved,
            detached: [],
        },
        {
            case: "no flow that both sides already drew detached",
            merged: movedAndAppended,
            ours: movedAndAppended,
            theirs: movedAndAppended,
            detached: [],
        },
        {
            case: "no flow one side holds and drew detached",
            merged: movedAndAppended,
            ours: movedAndAppended,
            theirs: moved,
            detached: [],
        },
        {
            case: "no flow both sides hold where one drew it detached",
            merged: movedAndAppended,
            ours: appended,
            theirs: movedAndAppended,
            detached: [],
        },
        {
            case: "a message flow too",
            merged: bpmn({
                shapes: { Task_1: TASK_MOVED_DOWN, Task_2: NEXT_TASK },
                flows: { Message_1: ATTACHED_FLOW },
                flowTag: "messageFlow",
            }),
            ours: bpmn({
                shapes: { Task_1: TASK_AT_HOME, Task_2: NEXT_TASK },
                flows: { Message_1: ATTACHED_FLOW },
                flowTag: "messageFlow",
            }),
            theirs: moved,
            detached: ["Message_1"],
        },
    ])("finds $case", ({ merged, ours, theirs, detached }) => {
        expect(flowsDetachedByMerge(merged, { ours, theirs })).toEqual(detached);
    });

    it.each([
        { case: "on the shape's edge", end: [340, 120], detached: [] },
        { case: "inside the shape", end: [300, 100], detached: [] },
        { case: "2 right of the shape", end: [342, 120], detached: [] },
        { case: "3 right of the shape", end: [343, 120], detached: ["Flow_2"] },
        { case: "2 left of the shape", end: [238, 120], detached: [] },
        { case: "3 left of the shape", end: [237, 120], detached: ["Flow_2"] },
        { case: "2 above the shape", end: [300, 78], detached: [] },
        { case: "3 above the shape", end: [300, 77], detached: ["Flow_2"] },
        { case: "2 below the shape", end: [300, 162], detached: [] },
        { case: "3 below the shape", end: [300, 163], detached: ["Flow_2"] },
    ] as const)("reads a waypoint $case as touching it or not", ({ end, detached }) => {
        const flowFrom = (start: Point) =>
            bpmn({
                shapes: { Task_1: TASK_AT_HOME, Task_2: NEXT_TASK },
                flows: { Flow_2: ["Task_1", "Task_2", start, [400, 120]] },
            });

        expect(
            flowsDetachedByMerge(flowFrom(end), { ours: flowFrom([340, 120]), theirs: moved }),
        ).toEqual(detached);
    });

    it("reads a waypoint at the source's label, not at the source, as detached", () => {
        const withLabel = (taskY: number) =>
            bpmn({
                shapes: {},
                flows: { Flow_2: ["Task_1", "Task_2", [340, 120], [400, 120]] },
                extraPlane: [
                    `<bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">`,
                    `  <dc:Bounds x="240" y="${taskY}" width="100" height="80" />`,
                    `  <bpmndi:BPMNLabel><dc:Bounds x="300" y="100" width="60" height="40" /></bpmndi:BPMNLabel>`,
                    `</bpmndi:BPMNShape>`,
                    `<bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2">`,
                    `  <dc:Bounds x="400" y="80" width="100" height="80" />`,
                    `</bpmndi:BPMNShape>`,
                ].join("\n"),
            });

        expect(
            flowsDetachedByMerge(withLabel(180), { ours: withLabel(80), theirs: moved }),
        ).toEqual(["Flow_2"]);
    });

    it("reads no shape in a comment", () => {
        const commentedOldPlace = `<!-- <bpmndi:BPMNShape id="Old_di" bpmnElement="Task_1"><dc:Bounds x="240" y="80" width="100" height="80" /></bpmndi:BPMNShape> -->`;
        const merged = bpmn({
            shapes: { Task_2: NEXT_TASK, Task_1: TASK_MOVED_DOWN },
            flows: { Flow_2: ATTACHED_FLOW },
            extraPlane: commentedOldPlace,
        });

        expect(flowsDetachedByMerge(merged, { ours: appended, theirs: moved })).toEqual(["Flow_2"]);
    });

    it("reads a flow without a drawn shape as detached only where a side drew that shape", () => {
        const withoutSource = bpmn({
            shapes: { Task_2: NEXT_TASK },
            flows: { Flow_2: ATTACHED_FLOW },
        });

        expect(
            flowsDetachedByMerge(withoutSource, { ours: withoutSource, theirs: withoutSource }),
        ).toEqual([]);
        expect(flowsDetachedByMerge(withoutSource, { ours: appended, theirs: moved })).toEqual([
            "Flow_2",
        ]);
    });

    it("leaves a flow no side drew to the other checks", () => {
        expect(flowsDetachedByMerge(movedAndAppended, { ours: moved, theirs: moved })).toEqual([]);
    });

    it("leaves out the edge of a data association, which names its ends in child elements", () => {
        const withAssociation = (storeY: number) =>
            bpmn({
                shapes: { Task_1: TASK_AT_HOME },
                flows: {},
                extraPlane: [
                    `<bpmn:dataOutputAssociation id="Out_1"><bpmn:targetRef>Store_1</bpmn:targetRef></bpmn:dataOutputAssociation>`,
                    `<bpmndi:BPMNShape id="Store_1_di" bpmnElement="Store_1"><dc:Bounds x="400" y="${storeY}" width="50" height="50" /></bpmndi:BPMNShape>`,
                    `<bpmndi:BPMNEdge id="Out_1_di" bpmnElement="Out_1"><di:waypoint x="340" y="120" /><di:waypoint x="400" y="120" /></bpmndi:BPMNEdge>`,
                ].join("\n"),
            });

        expect(
            flowsDetachedByMerge(withAssociation(300), {
                ours: withAssociation(100),
                theirs: withAssociation(100),
            }),
        ).toEqual([]);
    });

    it.each([
        ["a long name", (times: number) => `<-${"--".repeat(times)}`, 50_000],
        ["open tags", (times: number) => "<- ".repeat(times), 30_000],
        ["open tags with a quote", (times: number) => '<- "'.repeat(times), 30_000],
    ])("reads %s that never closes in linear time", LINEAR_TIME_TIMEOUT, (_, textOf, repeat) => {
        expectLinearTime((times) => {
            const unclosed = textOf(times);
            flowsDetachedByMerge(unclosed, { ours: unclosed, theirs: unclosed });
        }, repeat);
    });
});
