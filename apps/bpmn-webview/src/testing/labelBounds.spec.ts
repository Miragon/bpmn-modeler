import { describe, expect, it } from "vitest";

import {
    labelBoxesOf,
    labelOffsetsFromOwners,
    labelsFarFromOwners,
    labelsOffPlay,
    labelsOffPlays,
    newFarLabels,
} from "./labelBounds";

const NS = `xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"`;

interface Box {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

const bounds = ({ x, y, width, height }: Box) =>
    `<dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}" />`;

const labelOf = (box: Box | undefined) =>
    box ? `<bpmndi:BPMNLabel>${bounds(box)}</bpmndi:BPMNLabel>` : "";

interface Point {
    readonly x: number;
    readonly y: number;
}

const waypoint = ({ x, y }: Point) => `<di:waypoint x="${x}" y="${y}" />`;

/** An end event `End_2` with an optional external label, and a flow `Flow_1` into it with an optional label. */
function diagram({
    end = { x: 1062, y: 312, width: 36, height: 36 },
    endLabel,
    flowLabel,
    flowRoute = [
        { x: 900, y: 330 },
        { x: 1062, y: 330 },
    ],
}: {
    end?: Box;
    endLabel?: Box;
    flowLabel?: Box;
    flowRoute?: readonly Point[];
}): string {
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<bpmn:definitions ${NS} id="Definitions_1">`,
        '  <bpmn:process id="Process_1">',
        '    <bpmn:task id="Task_1" />',
        '    <bpmn:endEvent id="End_2" name="Done" />',
        '    <bpmn:sequenceFlow id="Flow_1" name="yes" sourceRef="Task_1" targetRef="End_2" />',
        "  </bpmn:process>",
        '  <bpmndi:BPMNDiagram id="Diagram_1">',
        '    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">',
        `      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">${bounds({ x: 800, y: 290, width: 100, height: 80 })}</bpmndi:BPMNShape>`,
        `      <bpmndi:BPMNShape id="End_2_di" bpmnElement="End_2">${bounds(end)}${labelOf(endLabel)}</bpmndi:BPMNShape>`,
        `      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">${flowRoute.map(waypoint).join("")}`,
        `        ${labelOf(flowLabel)}`,
        "      </bpmndi:BPMNEdge>",
        "    </bpmndi:BPMNPlane>",
        "  </bpmndi:BPMNDiagram>",
        "</bpmn:definitions>",
        "",
    ].join("\n");
}

// bpmn-js's default place: centred 7 px below the event.
const BELOW = { x: 1066.5, y: 355, width: 27, height: 14 };
const FLOW_LABEL = { x: 972, y: 312, width: 18, height: 14 };

describe("labelBoxesOf", () => {
    it("reads each shape's and edge's label bounds by the element they name, not the shape's own", () => {
        const boxes = labelBoxesOf(diagram({ endLabel: BELOW, flowLabel: FLOW_LABEL }));

        expect(Object.fromEntries(boxes)).toEqual({ End_2: BELOW, Flow_1: FLOW_LABEL });
    });

    it("reads none where no element has a label", () => {
        expect(labelBoxesOf(diagram({})).size).toBe(0);
    });
});

describe("labelOffsetsFromOwners", () => {
    it("measures a shape's label from the shape's centre and an edge's from its route's box", () => {
        const offsets = labelOffsetsFromOwners(
            diagram({
                endLabel: BELOW,
                flowLabel: FLOW_LABEL,
                flowRoute: [
                    { x: 900, y: 330 },
                    { x: 980, y: 330 },
                    { x: 980, y: 300 },
                ],
            }),
        );

        expect(Object.fromEntries(offsets)).toEqual({
            End_2: { x: 0, y: 32 },
            Flow_1: { x: 41, y: 4 },
        });
    });

    it("leaves out an edge's label where the edge has no waypoint", () => {
        expect(labelOffsetsFromOwners(diagram({ flowLabel: FLOW_LABEL, flowRoute: [] })).size).toBe(
            0,
        );
    });
});

describe("labelsOffPlays", () => {
    const right = (box: Box) => ({ ...box, x: box.x + 5 });
    const taller = { ...BELOW, height: 40 };
    const merged = diagram({ endLabel: BELOW, flowLabel: FLOW_LABEL });
    const judge = (onTheirs: Box, bentFirst: Box, ids: string[]) =>
        labelsOffPlays(merged, diagram({ endLabel: onTheirs, flowLabel: right(FLOW_LABEL) }), {
            played: diagram({ endLabel: bentFirst }),
            ids: new Set(ids),
        });

    it("judges the place of the named labels by the play that bends first, the others by the other", () => {
        expect(judge(right(BELOW), BELOW, ["End_2"])).toEqual({
            displaced: ["Flow_1"],
            resized: [],
            unmatched: [],
            missing: [],
        });
        expect(judge(BELOW, right(BELOW), ["End_2", "Flow_1"])).toEqual({
            displaced: ["End_2"],
            resized: [],
            unmatched: ["Flow_1"],
            missing: [],
        });
    });

    it("judges every size by the play on the peer's text, which bpmn-js did not measure again", () => {
        expect(judge(BELOW, taller, ["End_2"]).resized).toEqual([]);
        expect(judge(taller, BELOW, ["End_2"]).resized).toEqual(["End_2"]);
        expect(judge(right(taller), BELOW, ["End_2"])).toMatchObject({
            displaced: ["Flow_1"],
            resized: ["End_2"],
        });
        expect(judge(taller, right(BELOW), ["End_2"])).toMatchObject({
            displaced: ["Flow_1", "End_2"],
            resized: [],
        });
    });
});

describe("labelsOffPlay", () => {
    const played = diagram({ endLabel: BELOW, flowLabel: FLOW_LABEL });

    it.each([
        ["the same bounds", BELOW],
        ["a re-measure 1 px wider about the same centre", { ...BELOW, x: 1066, width: 28 }],
        ["a shift of 1 px", { ...BELOW, x: 1067.5, y: 356 }],
    ])("passes %s", (_, endLabel) => {
        expect(labelsOffPlay(diagram({ endLabel, flowLabel: FLOW_LABEL }), played)).toEqual({
            displaced: [],
            resized: [],
            unmatched: [],
            missing: [],
        });
    });

    it.each([
        ["its centre 2 px right", { ...BELOW, x: BELOW.x + 2 }],
        ["its top 2 px lower", { ...BELOW, y: BELOW.y + 2 }],
        ["its top 2 px lower and 2 px taller", { ...BELOW, y: BELOW.y + 2, height: 16 }],
    ])("calls a label below its owner displaced with %s", (_, endLabel) => {
        expect(
            labelsOffPlay(diagram({ endLabel, flowLabel: FLOW_LABEL }), played).displaced,
        ).toEqual(["End_2"]);
    });

    it("calls a label resized whose centre and top stay but whose size does not", () => {
        const wider = { ...BELOW, x: BELOW.x - 3, width: BELOW.width + 6, height: 27 };

        expect(labelsOffPlay(diagram({ endLabel: wider, flowLabel: FLOW_LABEL }), played)).toEqual({
            displaced: [],
            resized: ["End_2"],
            unmatched: [],
            missing: [],
        });
    });

    // A re-measure keeps a label's top, so a label above its owner is judged by its top too.
    describe("a label above its owner", () => {
        const playedAbove = diagram({ endLabel: { x: 1066, y: 288, width: 27, height: 14 } });

        it("is displaced where the merge kept the moved side's top and the other side's height", () => {
            const merged = diagram({ endLabel: { x: 1067, y: 274.5, width: 27, height: 14 } });

            expect(labelsOffPlay(merged, playedAbove).displaced).toEqual(["End_2"]);
        });

        it("is displaced where its bottom stays but its top is 13 px higher", () => {
            const merged = diagram({ endLabel: { x: 1066, y: 275, width: 27, height: 27 } });

            expect(labelsOffPlay(merged, playedAbove)).toEqual({
                displaced: ["End_2"],
                resized: [],
                unmatched: [],
                missing: [],
            });
        });

        it("is resized only where its top stays and the play re-measured it downwards", () => {
            const played = diagram({ endLabel: { x: 1066, y: 270, width: 27, height: 27 } });
            const merged = diagram({ endLabel: { x: 1066, y: 270, width: 27, height: 14 } });

            expect(labelsOffPlay(merged, played)).toEqual({
                displaced: [],
                resized: ["End_2"],
                unmatched: [],
                missing: [],
            });
        });
    });

    it("judges an edge's label against its route's box", () => {
        const merged = diagram({ endLabel: BELOW, flowLabel: { ...FLOW_LABEL, x: 990 } });

        expect(labelsOffPlay(merged, played).displaced).toEqual(["Flow_1"]);
    });

    it("names a merged label the play does not hold apart", () => {
        const merged = diagram({ endLabel: BELOW, flowLabel: FLOW_LABEL });

        expect(labelsOffPlay(merged, diagram({ endLabel: BELOW }))).toEqual({
            displaced: [],
            resized: [],
            unmatched: ["Flow_1"],
            missing: [],
        });
    });

    it("names a played label the merge lacks as missing", () => {
        const merged = diagram({ endLabel: BELOW });

        expect(labelsOffPlay(merged, played)).toEqual({
            displaced: [],
            resized: [],
            unmatched: [],
            missing: ["Flow_1"],
        });
    });

    it("names both ends where the merge gives one element's label to another", () => {
        const merged = diagram({ flowLabel: BELOW });

        expect(labelsOffPlay(merged, diagram({ endLabel: BELOW }))).toEqual({
            displaced: [],
            resized: [],
            unmatched: ["Flow_1"],
            missing: ["End_2"],
        });
    });

    it("takes another tolerance", () => {
        const merged = diagram({ endLabel: { ...BELOW, x: BELOW.x + 2 }, flowLabel: FLOW_LABEL });

        expect(labelsOffPlay(merged, played, 2).displaced).toEqual([]);
    });
});

describe("labelsFarFromOwners", () => {
    it("finds a shape's label more than 20 px from its shape", () => {
        const far = diagram({ endLabel: { ...BELOW, y: 375 } });
        const near = diagram({ endLabel: { ...BELOW, y: 365 } });

        expect(labelsFarFromOwners(far)).toEqual(["End_2"]);
        expect(labelsFarFromOwners(near)).toEqual([]);
    });

    it("finds an edge's label more than 20 px from every segment", () => {
        const far = diagram({ flowLabel: { ...FLOW_LABEL, y: 290 } });

        expect(labelsFarFromOwners(far)).toEqual(["Flow_1"]);
        expect(labelsFarFromOwners(diagram({ flowLabel: FLOW_LABEL }))).toEqual([]);
    });

    it.each([
        ["near its one waypoint", { x: 972, y: 312 }, []],
        ["far from its one waypoint", { x: 972, y: 250 }, ["Flow_1"]],
    ])("measures a flow's label to the flow's one waypoint: %s", (_, point, far) => {
        expect(labelsFarFromOwners(diagram({ flowLabel: FLOW_LABEL, flowRoute: [point] }))).toEqual(
            far,
        );
    });

    it("finds no far label on a flow without waypoints", () => {
        expect(labelsFarFromOwners(diagram({ flowLabel: FLOW_LABEL, flowRoute: [] }))).toEqual([]);
    });

    it("takes another gap", () => {
        expect(labelsFarFromOwners(diagram({ endLabel: { ...BELOW, y: 375 } }), 30)).toEqual([]);
    });
});

describe("newFarLabels", () => {
    const farBelow = { ...BELOW, y: 400 };

    it("names a far label of the merge that neither side had far", () => {
        const sides = { ours: diagram({ endLabel: BELOW }), theirs: diagram({}) };

        expect(newFarLabels(sides, diagram({ endLabel: farBelow }))).toEqual(["End_2"]);
    });

    it("leaves out a label a side already had far", () => {
        const sides = { ours: diagram({ endLabel: farBelow }), theirs: diagram({}) };

        expect(newFarLabels(sides, diagram({ endLabel: farBelow }))).toEqual([]);
    });
});
