import { describe, expect, it } from "vitest";

import { labelsFarFromTheirShapes, labelsNearTheirShapes } from "./mergedModel";
import { churnOutsideMergedElements, propertyOutcomes } from "./propertyOutcomes";

const NS = `xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:camunda="http://camunda.org/schema/1.0/bpmn"`;

interface Parts {
    readonly startName?: string;
    readonly taskAttributes?: string;
    readonly taskChildren?: readonly string[];
    readonly appended?: boolean;
    readonly startBounds?: string;
    readonly startLabel?: string;
    readonly flowWaypoints?: readonly string[];
    readonly flowLabel?: string;
    readonly flowName?: string;
}

const START_BOUNDS = 'x="152" y="182" width="36" height="36"';
const START_LABEL = 'x="134" y="225" width="73" height="14"';
const WAYPOINTS = ['<di:waypoint x="188" y="200" />', '<di:waypoint x="240" y="200" />'];

function model(parts: Parts = {}): string {
    const outgoing = parts.appended ? ["    <bpmn:outgoing>Flow_2</bpmn:outgoing>"] : [];
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<bpmn:definitions ${NS} id="Definitions_1">`,
        '  <bpmn:process id="Process_1">',
        `    <bpmn:startEvent id="Start_1" name="${parts.startName ?? "Start"}">`,
        "      <bpmn:outgoing>Flow_1</bpmn:outgoing>",
        "    </bpmn:startEvent>",
        `    <bpmn:task id="Task_1" name="Check"${parts.taskAttributes ?? ""}>`,
        ...(parts.taskChildren ?? []).map((line) => `      ${line}`),
        "      <bpmn:incoming>Flow_1</bpmn:incoming>",
        ...outgoing,
        "    </bpmn:task>",
        `    <bpmn:sequenceFlow id="Flow_1"${parts.flowName ? ` name="${parts.flowName}"` : ""} sourceRef="Start_1" targetRef="Task_1" />`,
        ...(parts.appended
            ? [
                  '    <bpmn:task id="Task_2">',
                  "      <bpmn:incoming>Flow_2</bpmn:incoming>",
                  "    </bpmn:task>",
                  '    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Task_2" />',
              ]
            : []),
        "  </bpmn:process>",
        '  <bpmndi:BPMNDiagram id="Diagram_1">',
        '    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">',
        '      <bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1">',
        `        <dc:Bounds ${parts.startBounds ?? START_BOUNDS} />`,
        "        <bpmndi:BPMNLabel>",
        `          <dc:Bounds ${parts.startLabel ?? START_LABEL} />`,
        "        </bpmndi:BPMNLabel>",
        "      </bpmndi:BPMNShape>",
        '      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">',
        '        <dc:Bounds x="240" y="160" width="100" height="80" />',
        "      </bpmndi:BPMNShape>",
        '      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">',
        ...(parts.flowWaypoints ?? WAYPOINTS).map((line) => `        ${line}`),
        ...(parts.flowLabel
            ? [
                  "        <bpmndi:BPMNLabel>",
                  `          <dc:Bounds ${parts.flowLabel} />`,
                  "        </bpmndi:BPMNLabel>",
              ]
            : []),
        "      </bpmndi:BPMNEdge>",
        ...(parts.appended
            ? [
                  '      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2">',
                  '        <dc:Bounds x="400" y="160" width="100" height="80" />',
                  "      </bpmndi:BPMNShape>",
                  '      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2">',
                  '        <di:waypoint x="340" y="200" />',
                  '        <di:waypoint x="400" y="200" />',
                  "      </bpmndi:BPMNEdge>",
              ]
            : []),
        "    </bpmndi:BPMNPlane>",
        "  </bpmndi:BPMNDiagram>",
        "</bpmn:definitions>",
        "",
    ].join("\n");
}

const BASE = model();
const PRIORITY = ' camunda:jobPriority="[P]"';
const MOVED_DOWN = 'x="152" y="262" width="36" height="36"';
const LABEL_MOVED_DOWN = 'x="134" y="305" width="73" height="14"';

function propertyList(names: readonly string[]): string[] {
    return [
        "<bpmn:extensionElements>",
        "  <camunda:properties>",
        ...names.map((name) => `    <camunda:property name="${name}" value="1" />`),
        "  </camunda:properties>",
        "</bpmn:extensionElements>",
    ];
}

describe("propertyOutcomes", () => {
    it("keeps both when one side renames a task and the other sets an attribute on it", () => {
        const local = model({ startName: "Go" });
        const peer = model({ taskAttributes: PRIORITY });
        const merged = model({ startName: "Go", taskAttributes: PRIORITY });

        expect(propertyOutcomes(BASE, local, peer, merged)).toEqual({ lost: [], clash: [] });
    });

    it("names the rename lost when the merge takes the peer's whole element", () => {
        const local = model({ taskAttributes: ' camunda:asyncBefore="true"' });
        const peer = model({ taskAttributes: PRIORITY });

        expect(propertyOutcomes(BASE, local, peer, peer)?.lost).toEqual([
            "local:Task_1.camunda:asyncBefore",
        ]);
    });

    it.each([
        ["peer", model({ startName: "Theirs" })],
        ["local", model({ startName: "Ours" })],
        ["neither", model({ startName: "Ours Theirs" })],
    ] as const)("names %s the winner of a name both changed", (winner, merged) => {
        const local = model({ startName: "Ours" });
        const peer = model({ startName: "Theirs" });

        expect(propertyOutcomes(BASE, local, peer, merged)).toEqual({
            lost: [],
            clash: [{ id: "Start_1", property: "name", winner }],
        });
    });

    it("reports a shape's bounds under the model element it shows", () => {
        const local = model({ startBounds: MOVED_DOWN, startLabel: LABEL_MOVED_DOWN });
        const peer = model({ startName: "Theirs" });

        expect(propertyOutcomes(BASE, local, peer, peer)?.lost).toEqual([
            "local:Start_1.di.Bounds",
        ]);
    });

    it("leaves a label that followed a rename and a move to the geometric check", () => {
        const local = model({
            startName: "Ours",
            startLabel: 'x="130" y="225" width="80" height="14"',
        });
        const peer = model({ startBounds: MOVED_DOWN, startLabel: LABEL_MOVED_DOWN });
        const merged = model({
            startName: "Ours",
            startBounds: MOVED_DOWN,
            startLabel: 'x="130" y="305" width="80" height="14"',
        });

        expect(propertyOutcomes(BASE, local, peer, merged)).toEqual({ lost: [], clash: [] });
    });

    it("keeps a label moved on its own where it keeps its offset from the moved shape", () => {
        const local = model({ startLabel: 'x="159" y="225" width="73" height="14"' });
        const peer = model({ startBounds: MOVED_DOWN, startLabel: LABEL_MOVED_DOWN });
        const both = model({
            startBounds: MOVED_DOWN,
            startLabel: 'x="159" y="305" width="73" height="14"',
        });

        expect(propertyOutcomes(BASE, local, peer, both)).toEqual({ lost: [], clash: [] });
        expect(propertyOutcomes(BASE, local, peer, peer)?.lost).toEqual(["local:Start_1.di.label"]);
    });

    it("names the winner of a label both moved on its own", () => {
        const local = model({ startLabel: 'x="159" y="225" width="73" height="14"' });
        const peer = model({ startLabel: 'x="109" y="225" width="73" height="14"' });

        expect(propertyOutcomes(BASE, local, peer, peer)?.clash).toEqual([
            { id: "Start_1", property: "di.label", winner: "peer" },
        ]);
    });

    it("compares bend points as one list in order", () => {
        const bent = [WAYPOINTS[0], '<di:waypoint x="214" y="230" />', WAYPOINTS[1]];
        const local = model({ flowWaypoints: bent });
        const peer = model({
            flowName: "yes",
            flowLabel: 'x="205" y="182" width="18" height="14"',
        });
        const both = model({
            flowWaypoints: bent,
            flowName: "yes",
            flowLabel: 'x="205" y="182" width="18" height="14"',
        });

        expect(propertyOutcomes(BASE, local, peer, both)).toEqual({ lost: [], clash: [] });
        expect(propertyOutcomes(BASE, local, peer, peer)?.lost).toEqual([
            "local:Flow_1.di.waypoint[]",
        ]);
    });

    it("keys list items by name, so each side's added property counts on its own", () => {
        const base = model({ taskChildren: propertyList(["a"]) });
        const local = model({ taskChildren: propertyList(["a", "L"]) });
        const peer = model({ taskChildren: propertyList(["a", "P"]) });

        expect(
            propertyOutcomes(
                base,
                local,
                peer,
                model({ taskChildren: propertyList(["a", "L", "P"]) }),
            ),
        ).toEqual({ lost: [], clash: [] });
        expect(propertyOutcomes(base, local, peer, local)?.lost).toEqual([
            "peer:Task_1.extensionElements.camunda:properties.camunda:property[P]",
        ]);
    });

    it("counts a documentation child as one property", () => {
        const local = model({ taskChildren: ["<bpmn:documentation>[L]</bpmn:documentation>"] });
        const peer = model({ taskChildren: ["<bpmn:documentation>[P]</bpmn:documentation>"] });

        expect(propertyOutcomes(BASE, local, peer, peer)).toEqual({
            lost: [],
            clash: [{ id: "Task_1", property: "documentation", winner: "peer" }],
        });
    });

    it("names neither side the winner where the merge holds both sides' documentation", () => {
        const local = model({ taskChildren: ["<bpmn:documentation>[L]</bpmn:documentation>"] });
        const peer = model({ taskChildren: ["<bpmn:documentation>[P]</bpmn:documentation>"] });
        const doubled = model({
            taskChildren: [
                "<bpmn:documentation>[L]</bpmn:documentation>",
                "<bpmn:documentation>[P]</bpmn:documentation>",
            ],
        });

        expect(propertyOutcomes(BASE, local, peer, doubled)?.clash).toEqual([
            { id: "Task_1", property: "documentation", winner: "neither" },
        ]);
    });

    it("names the elements and references a merge left out of a peer's append", () => {
        const local = model({ startName: "Ours" });
        const peer = model({ appended: true });

        expect(
            propertyOutcomes(BASE, local, peer, model({ startName: "Ours", appended: true })),
        ).toEqual({ lost: [], clash: [] });
        expect(propertyOutcomes(BASE, local, peer, local)?.lost).toEqual([
            "peer:Flow_2.di.exists",
            "peer:Flow_2.exists",
            "peer:Process_1.child{Flow_2}",
            "peer:Process_1.child{Task_2}",
            "peer:Process_1.di.child{Flow_2_di}",
            "peer:Process_1.di.child{Task_2_di}",
            "peer:Task_1.outgoing",
            "peer:Task_2.di.exists",
            "peer:Task_2.exists",
        ]);
    });

    it("answers undefined for a text that does not parse", () => {
        expect(propertyOutcomes(BASE, BASE, BASE, "<bpmn:definitions")).toBeUndefined();
    });
});

describe("churnOutsideMergedElements", () => {
    const local = model({ startName: "Ours" });
    const peer = model({ taskAttributes: PRIORITY });

    it("is zero for a merge that holds only lines a side wrote", () => {
        expect(
            churnOutsideMergedElements(
                BASE,
                local,
                peer,
                model({ startName: "Ours", taskAttributes: PRIORITY }),
            ),
        ).toBe(0);
    });

    it("counts a line neither side wrote outside the elements both changed", () => {
        const reformatted = model({ startName: "Ours", taskAttributes: PRIORITY }).replace(
            '<dc:Bounds x="240" y="160" width="100" height="80" />',
            '<dc:Bounds x="240" y="160" height="80" width="100" />',
        );

        expect(churnOutsideMergedElements(BASE, local, peer, reformatted)).toBe(1);
    });

    it("leaves out a new line inside an element both changed", () => {
        const peerOnStart = model({ startBounds: MOVED_DOWN });
        const combined = model({ startName: "Ours", startBounds: MOVED_DOWN }).replace(
            `<dc:Bounds ${START_LABEL} />`,
            '<dc:Bounds x="134" y="305" width="73" height="14" />',
        );

        expect(churnOutsideMergedElements(BASE, local, peerOnStart, combined)).toBe(0);
    });
});

describe("labelsNearTheirShapes", () => {
    it("passes an event's label just below it", () => {
        expect(labelsNearTheirShapes(BASE)).toBe(true);
    });

    it("flags an event moved away from its label", () => {
        const moved = model({ startBounds: 'x="152" y="102" width="36" height="36"' });

        expect(labelsFarFromTheirShapes(moved)).toEqual(["Start_1_di"]);
    });

    it("measures a flow's label against the nearest segment", () => {
        const near = model({
            flowName: "yes",
            flowLabel: 'x="205" y="182" width="18" height="14"',
        });
        const far = model({ flowName: "yes", flowLabel: 'x="205" y="282" width="18" height="14"' });

        expect(labelsNearTheirShapes(near)).toBe(true);
        expect(labelsFarFromTheirShapes(far)).toEqual(["Flow_1_di"]);
    });
});
