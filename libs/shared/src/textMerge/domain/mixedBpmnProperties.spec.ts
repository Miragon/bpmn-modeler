import { describe, expect, it } from "vitest";

import { type MixedBpmnProperty, mixedBpmnProperties } from "./mixedBpmnProperties";

const definitions = (process: string, plane = ""): string => `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_1">
  <bpmn:process id="Process_1" isExecutable="true">
${process}
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
${plane}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const documentation = (text: string) => `      <bpmn:documentation>${text}</bpmn:documentation>`;

const task = (id: string, ...docs: string[]) =>
    [`    <bpmn:task id="${id}" name="${id}">`, ...docs, "    </bpmn:task>"].join("\n");

const process = (a: readonly string[], b: readonly string[] = []) =>
    definitions(
        `${task("Task_A", ...a.map(documentation))}\n${task("Task_B", ...b.map(documentation))}`,
    );

const edge = (id: string, ...points: (readonly [number, number])[]) =>
    [
        `      <bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">`,
        ...points.map(([x, y]) => `        <di:waypoint x="${x}" y="${y}" />`),
        "        <bpmndi:BPMNLabel>",
        '          <dc:Bounds x="200" y="100" width="20" height="14" />',
        "        </bpmndi:BPMNLabel>",
        "      </bpmndi:BPMNEdge>",
    ].join("\n");

const routes = (flow1: (readonly [number, number])[], flow2: (readonly [number, number])[]) =>
    definitions("", `${edge("Flow_1", ...flow1)}\n${edge("Flow_2", ...flow2)}`);

const START: [number, number] = [100, 100];
const END: [number, number] = [300, 100];
const STRAIGHT = routes([START, END], [START, END]);

const renamed = (text: string, from: string, to: string) =>
    text
        .replace(`id="${from}"`, `id="${to}"`)
        .replace(`bpmnElement="${from}"`, `bpmnElement="${to}"`);

describe("mixedBpmnProperties", () => {
    it.each<
        [
            string,
            { merged: string; base: string; ours: string; theirs: string },
            MixedBpmnProperty[],
        ]
    >([
        [
            "finds two documentations of one task where each side added one",
            {
                base: process([]),
                ours: process(["Ours"]),
                theirs: process(["Theirs"]),
                merged: process(["Theirs", "Ours"]),
            },
            [{ elementId: "Task_A", property: "documentation" }],
        ],
        [
            "finds a documentation that neither side wrote beside one a task had",
            {
                base: process(["Kept"]),
                ours: process(["Kept", "Ours"]),
                theirs: process(["Kept", "Theirs"]),
                merged: process(["Kept", "Theirs", "Ours"]),
            },
            [{ elementId: "Task_A", property: "documentation" }],
        ],
        [
            "passes a documentation each side added to another task",
            {
                base: process([]),
                ours: process(["Ours"]),
                theirs: process([], ["Theirs"]),
                merged: process(["Ours"], ["Theirs"]),
            },
            [],
        ],
        [
            "passes a documentation both sides wrote alike",
            {
                base: process([]),
                ours: process(["Same"]),
                theirs: process(["Same"]),
                merged: process(["Same"]),
            },
            [],
        ],
        [
            "passes a documentation the merge took from one side whole",
            {
                base: process([]),
                ours: process(["Ours", "More"]),
                theirs: process(["Ours"]),
                merged: process(["Ours", "More"]),
            },
            [],
        ],
        [
            "finds a documentation the merge dropped that both sides hold differently",
            {
                base: process([]),
                ours: process(["Ours"]),
                theirs: process(["Theirs"]),
                merged: process([]),
            },
            [{ elementId: "Task_A", property: "documentation" }],
        ],
        [
            "finds two bend points of one flow where each side added one",
            {
                base: STRAIGHT,
                ours: routes([START, [200, 140], END], [START, END]),
                theirs: routes([START, [200, 60], END], [START, END]),
                merged: routes([START, [200, 60], [200, 140], END], [START, END]),
            },
            [{ elementId: "Flow_1", property: "waypoints" }],
        ],
        [
            "finds a route whose ends the two sides moved apart",
            {
                base: STRAIGHT,
                ours: routes([START, [300, 110]], [START, END]),
                theirs: routes([[100, 90], END], [START, END]),
                merged: routes(
                    [
                        [100, 90],
                        [300, 110],
                    ],
                    [START, END],
                ),
            },
            [{ elementId: "Flow_1", property: "waypoints" }],
        ],
        [
            "passes a bend point each side added to another flow",
            {
                base: STRAIGHT,
                ours: routes([START, [200, 140], END], [START, END]),
                theirs: routes([START, END], [START, [200, 60], END]),
                merged: routes([START, [200, 140], END], [START, [200, 60], END]),
            },
            [],
        ],
        [
            "passes a bend point both sides added alike",
            {
                base: STRAIGHT,
                ours: routes([START, [200, 140], END], [START, END]),
                theirs: routes([START, [200, 140], END], [START, END]),
                merged: routes([START, [200, 140], END], [START, END]),
            },
            [],
        ],
        [
            "passes a documentation one side changed on a task the other renamed",
            {
                base: process(["Old"]),
                ours: renamed(process(["Old"]), "Task_A", "Task_X"),
                theirs: process(["New"]),
                merged: renamed(process(["New"]), "Task_A", "Task_X"),
            },
            [],
        ],
        [
            "passes a bend point one side moved on a flow the other renamed",
            {
                base: routes([START, [200, 60], END], [START, END]),
                ours: routes([START, [200, 90], END], [START, END]),
                theirs: renamed(routes([START, [200, 60], END], [START, END]), "Flow_1", "Flow_9"),
                merged: renamed(routes([START, [200, 90], END], [START, END]), "Flow_1", "Flow_9"),
            },
            [],
        ],
    ])("%s", (_case, { merged, ...sides }, mixed) => {
        expect(mixedBpmnProperties(merged, sides)).toEqual(mixed);
    });

    it("reads a documentation after an element's other children as that element's own", () => {
        const nested = (text: string) =>
            definitions(
                [
                    '    <bpmn:subProcess id="Sub_1">',
                    '      <bpmn:task id="Inner_1">',
                    "        <bpmn:documentation>Inner</bpmn:documentation>",
                    "        <bpmn:outgoing>Flow_1</bpmn:outgoing>",
                    "      </bpmn:task>",
                    '      <bpmn:endEvent id="Inner_2" />',
                    `      <bpmn:documentation>${text}</bpmn:documentation>`,
                    "    </bpmn:subProcess>",
                ].join("\n"),
            );

        expect(
            mixedBpmnProperties(nested("Merged"), {
                base: nested("Base"),
                ours: nested("Ours"),
                theirs: nested("Theirs"),
            }),
        ).toEqual([{ elementId: "Sub_1", property: "documentation" }]);
    });

    it("reads a documentation past a comment and a processing instruction before it", () => {
        const annotated = (text: string) =>
            definitions(
                [
                    '    <bpmn:task id="Task_A">',
                    "      <!-- checked by the team -->",
                    "      <?review pending?>",
                    `      <bpmn:documentation>${text}</bpmn:documentation>`,
                    "    </bpmn:task>",
                ].join("\n"),
            );

        expect(
            mixedBpmnProperties(annotated("Merged"), {
                base: annotated("Base"),
                ours: annotated("Ours"),
                theirs: annotated("Theirs"),
            }),
        ).toEqual([{ elementId: "Task_A", property: "documentation" }]);
    });

    it.each([
        ["no element holds", (text: string) => `<bpmn:documentation>${text}</bpmn:documentation>`],
        [
            "its element has no id",
            (text: string) =>
                `<bpmn:definitions>\n  <bpmn:documentation>${text}</bpmn:documentation>\n</bpmn:definitions>`,
        ],
    ])("leaves out a documentation that %s", (_case, text) => {
        expect(
            mixedBpmnProperties(text("Merged"), {
                base: text("Base"),
                ours: text("Ours"),
                theirs: text("Theirs"),
            }),
        ).toEqual([]);
    });

    it("reads a documentation over several lines alike whatever line endings a side has", () => {
        const multiLine = process(["First line\nsecond line"]);

        expect(
            mixedBpmnProperties(multiLine, {
                base: process(["Old"]),
                ours: multiLine.replace(/\n/g, "\r\n"),
                theirs: process([]),
            }),
        ).toEqual([]);
    });

    it("reads the documentation of a child without an id as its owner's", () => {
        const conditioned = (text: string) =>
            definitions(
                [
                    '    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_A" targetRef="Task_B">',
                    '      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">',
                    `        <bpmn:documentation>${text}</bpmn:documentation>`,
                    "      </bpmn:conditionExpression>",
                    "    </bpmn:sequenceFlow>",
                ].join("\n"),
            );

        expect(
            mixedBpmnProperties(conditioned("Merged"), {
                base: conditioned("Base"),
                ours: conditioned("Ours"),
                theirs: conditioned("Theirs"),
            }),
        ).toEqual([{ elementId: "Flow_1", property: "documentation" }]);
    });

    it("reads an edge without waypoints as a route of none", () => {
        const flow2 = edge("Flow_2", START, END);
        const bare = definitions(
            "",
            `      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1" />\n${flow2}`,
        );
        const routed = (y: number) =>
            definitions("", `${edge("Flow_1", START, [200, y])}\n${flow2}`);

        expect(
            mixedBpmnProperties(routed(60), { base: bare, ours: routed(60), theirs: routed(60) }),
        ).toEqual([]);
        expect(
            mixedBpmnProperties(bare, { base: bare, ours: routed(60), theirs: routed(140) }),
        ).toEqual([{ elementId: "Flow_1", property: "waypoints" }]);
    });
});
