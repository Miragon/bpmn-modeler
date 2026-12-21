import { describe, expect, it } from "vitest";
import { expectLinearTime, LINEAR_TIME_TIMEOUT } from "../../testing/linearTime";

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

const shape = (id: string, x: number, y: number) =>
    [
        `      <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}">`,
        `        <dc:Bounds x="${x}" y="${y}" width="100" height="80" />`,
        "      </bpmndi:BPMNShape>",
    ].join("\n");

const ROUTE: [number, number][] = [START, [200, 100], END];

/** Flow_1 runs from Task_A to its target, Task_B unless given; Task_C is no end of it. */
const flowBetweenTasks = ({
    source = 60,
    target = 60,
    other = 200,
    route = ROUTE,
    targetId = "Task_B",
}: {
    source?: number;
    target?: number;
    other?: number;
    route?: (readonly [number, number])[];
    targetId?: string;
}) =>
    definitions(
        [
            '    <bpmn:task id="Task_A" />',
            `    <bpmn:task id="${targetId}" />`,
            '    <bpmn:task id="Task_C" />',
            `    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_A" targetRef="${targetId}" />`,
        ].join("\n"),
        [
            shape("Task_A", 0, source),
            shape(targetId, 300, target),
            shape("Task_C", 150, other),
            edge("Flow_1", ...route),
        ].join("\n"),
    );

/** Task_A reads Data_1 through Flow_1, or with `output` writes it. */
const dataFlow = ({
    data = 200,
    task = 60,
    route = ROUTE,
    output = false,
}: {
    data?: number;
    task?: number;
    route?: (readonly [number, number])[];
    output?: boolean;
}) =>
    definitions(
        [
            '    <bpmn:task id="Task_A">',
            '      <bpmn:property id="Property_1" name="__targetRef_placeholder" />',
            output
                ? [
                      '      <bpmn:dataOutputAssociation id="Flow_1">',
                      "        <bpmn:targetRef>Data_1</bpmn:targetRef>",
                      "      </bpmn:dataOutputAssociation>",
                  ].join("\n")
                : [
                      '      <bpmn:dataInputAssociation id="Flow_1">',
                      "        <bpmn:sourceRef>Data_1</bpmn:sourceRef>",
                      "        <bpmn:targetRef>Property_1</bpmn:targetRef>",
                      "      </bpmn:dataInputAssociation>",
                  ].join("\n"),
            "    </bpmn:task>",
            '    <bpmn:dataObjectReference id="Data_1" dataObjectRef="DataObject_1" />',
            '    <bpmn:dataObject id="DataObject_1" />',
        ].join("\n"),
        [shape("Task_A", 300, task), shape("Data_1", 0, data), edge("Flow_1", ...route)].join("\n"),
    );

const drawnTask = (...docs: string[]) =>
    definitions(task("Task_A", ...docs.map(documentation)), shape("Task_A", 0, 60));

const renamed = (text: string, from: string, to: string) =>
    text
        .replace(`id="${from}"`, `id="${to}"`)
        .replace(`bpmnElement="${from}"`, `bpmnElement="${to}"`);

describe("mixedBpmnProperties", () => {
    it.each<
        [
            string,
            {
                merged: string;
                base: string;
                ours: string;
                theirs: string;
                routesOfTheMerge?: readonly string[];
            },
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
            "finds two documentations of an element whose route the merge decided",
            {
                base: process([]),
                ours: process(["Ours"]),
                theirs: process(["Theirs"]),
                merged: process(["Theirs", "Ours"]),
                routesOfTheMerge: ["Task_A"],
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
            "passes a documentation the merge took from the other side whole",
            {
                base: process([]),
                ours: process(["Ours"]),
                theirs: process(["Ours", "More"]),
                merged: process(["Ours", "More"]),
            },
            [],
        ],
        [
            "passes a documentation only one side changed whatever the merged text holds",
            {
                base: process(["Old"]),
                ours: process(["Old"]),
                theirs: process(["New"]),
                merged: process([]),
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
        [
            "passes a route the merge decided, whose source one side moved and whose target the other moved",
            {
                routesOfTheMerge: ["Flow_1"],
                base: flowBetweenTasks({}),
                ours: flowBetweenTasks({ source: 30, route: [[100, 70], [200, 100], END] }),
                theirs: flowBetweenTasks({ target: 90, route: [START, [200, 100], [300, 130]] }),
                merged: flowBetweenTasks({
                    source: 30,
                    target: 90,
                    route: [
                        [100, 70],
                        [200, 100],
                        [300, 130],
                    ],
                }),
            },
            [],
        ],
        [
            "passes a route the merge decided, whose target one side moved and whose bend point the other moved",
            {
                routesOfTheMerge: ["Flow_1"],
                base: flowBetweenTasks({}),
                ours: flowBetweenTasks({ target: 90, route: [START, [200, 100], [300, 130]] }),
                theirs: flowBetweenTasks({ route: [START, [200, 60], END] }),
                merged: flowBetweenTasks({ target: 90, route: [START, [200, 60], [300, 130]] }),
            },
            [],
        ],
        [
            "passes a route the merge decided, whose bend point one side moved and whose target the other moved",
            {
                routesOfTheMerge: ["Flow_1"],
                base: flowBetweenTasks({}),
                ours: flowBetweenTasks({ route: [START, [200, 60], END] }),
                theirs: flowBetweenTasks({ target: 90, route: [START, [200, 100], [300, 130]] }),
                merged: flowBetweenTasks({ target: 90, route: [START, [200, 60], [300, 130]] }),
            },
            [],
        ],
        [
            "finds two bend points of one flow where a side also moved a shape that is no end of it",
            {
                base: flowBetweenTasks({}),
                ours: flowBetweenTasks({ other: 260, route: [START, [150, 60], [200, 100], END] }),
                theirs: flowBetweenTasks({ route: [START, [200, 100], [250, 140], END] }),
                merged: flowBetweenTasks({
                    other: 260,
                    route: [START, [150, 60], [200, 100], [250, 140], END],
                }),
            },
            [{ elementId: "Flow_1", property: "waypoints" }],
        ],
        [
            "finds two bend points of one flow where a side reconnected it to a shape it added",
            {
                base: flowBetweenTasks({}),
                ours: flowBetweenTasks({
                    targetId: "Task_D",
                    target: 90,
                    route: [START, [150, 60], [200, 100], END],
                }),
                theirs: flowBetweenTasks({ route: [START, [200, 100], [250, 140], END] }),
                merged: flowBetweenTasks({
                    targetId: "Task_D",
                    target: 90,
                    route: [START, [150, 60], [200, 100], [250, 140], END],
                }),
            },
            [{ elementId: "Flow_1", property: "waypoints" }],
        ],
        [
            "finds a route whose data object one side moved and whose bend point the other moved, where the merge decided no route",
            {
                base: dataFlow({}),
                ours: dataFlow({ data: 230, route: [[100, 130], [200, 100], END] }),
                theirs: dataFlow({ route: [START, [200, 100], [250, 140], END] }),
                merged: dataFlow({
                    data: 230,
                    route: [[100, 130], [200, 100], [250, 140], END],
                }),
            },
            [{ elementId: "Flow_1", property: "waypoints" }],
        ],
        [
            "finds a route whose writing task one side moved and whose bend point the other moved, where the merge decided no route",
            {
                base: dataFlow({ output: true }),
                ours: dataFlow({ output: true, route: [START, [150, 60], [200, 100], END] }),
                theirs: dataFlow({
                    output: true,
                    task: 90,
                    route: [START, [200, 100], [300, 130]],
                }),
                merged: dataFlow({
                    output: true,
                    task: 90,
                    route: [START, [150, 60], [200, 100], [300, 130]],
                }),
            },
            [{ elementId: "Flow_1", property: "waypoints" }],
        ],
        [
            "finds two bend points of a data association whose ends stayed",
            {
                base: dataFlow({}),
                ours: dataFlow({ route: [START, [150, 60], [200, 100], END] }),
                theirs: dataFlow({ route: [START, [200, 100], [250, 140], END] }),
                merged: dataFlow({ route: [START, [150, 60], [200, 100], [250, 140], END] }),
            },
            [{ elementId: "Flow_1", property: "waypoints" }],
        ],
        [
            "finds two bend points of one flow where a side also renamed it",
            {
                base: routes([START, [200, 60], END], [START, END]),
                ours: renamed(routes([START, [200, 90], END], [START, END]), "Flow_1", "Flow_9"),
                theirs: routes([START, [200, 60], END, [400, 100]], [START, END]),
                merged: renamed(
                    routes([START, [200, 90], END, [400, 100]], [START, END]),
                    "Flow_1",
                    "Flow_9",
                ),
            },
            [{ elementId: "Flow_9", property: "waypoints" }],
        ],
        [
            "finds two documentations of one task where a side also renamed it",
            {
                base: drawnTask(),
                ours: drawnTask("Ours"),
                theirs: renamed(drawnTask("Theirs"), "Task_A", "Task_X"),
                merged: renamed(drawnTask("Theirs", "Ours"), "Task_A", "Task_X"),
            },
            [{ elementId: "Task_X", property: "documentation" }],
        ],
        [
            "finds a route whose source one side renamed and moved and whose bend point the other moved, where the merge decided no route",
            {
                base: flowBetweenTasks({}),
                ours: renamed(
                    flowBetweenTasks({ source: 30, route: [[100, 70], [200, 100], END] }),
                    "Task_A",
                    "Task_X",
                ).replace('sourceRef="Task_A"', 'sourceRef="Task_X"'),
                theirs: flowBetweenTasks({ route: [START, [200, 100], [250, 140], END] }),
                merged: renamed(
                    flowBetweenTasks({
                        source: 30,
                        route: [[100, 70], [200, 100], [250, 140], END],
                    }),
                    "Task_A",
                    "Task_X",
                ).replace('sourceRef="Task_A"', 'sourceRef="Task_X"'),
            },
            [{ elementId: "Flow_1", property: "waypoints" }],
        ],
        [
            "finds a route one side renamed and bent where the other moved its source",
            {
                base: flowBetweenTasks({}),
                ours: flowBetweenTasks({ source: 30, route: [[100, 70], [200, 100], END] }),
                theirs: renamed(
                    flowBetweenTasks({ route: [START, [200, 60], END] }),
                    "Flow_1",
                    "Flow_9",
                ),
                merged: renamed(
                    flowBetweenTasks({ source: 30, route: [[100, 70], [200, 60], END] }),
                    "Flow_1",
                    "Flow_9",
                ),
            },
            [{ elementId: "Flow_9", property: "waypoints" }],
        ],
    ])("%s", (_case, { merged, routesOfTheMerge = [], ...sides }, mixed) => {
        expect(mixedBpmnProperties(merged, sides, routesOfTheMerge)).toEqual(mixed);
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
            mixedBpmnProperties(
                nested("Merged"),
                {
                    base: nested("Base"),
                    ours: nested("Ours"),
                    theirs: nested("Theirs"),
                },
                [],
            ),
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
            mixedBpmnProperties(
                annotated("Merged"),
                {
                    base: annotated("Base"),
                    ours: annotated("Ours"),
                    theirs: annotated("Theirs"),
                },
                [],
            ),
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
            mixedBpmnProperties(
                text("Merged"),
                {
                    base: text("Base"),
                    ours: text("Ours"),
                    theirs: text("Theirs"),
                },
                [],
            ),
        ).toEqual([]);
    });

    it("reads a documentation over several lines alike whatever line endings a side has", () => {
        const multiLine = process(["First line\nsecond line"]);

        expect(
            mixedBpmnProperties(
                multiLine,
                {
                    base: process(["Old"]),
                    ours: multiLine.replace(/\n/g, "\r\n"),
                    theirs: process([]),
                },
                [],
            ),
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
            mixedBpmnProperties(
                conditioned("Merged"),
                {
                    base: conditioned("Base"),
                    ours: conditioned("Ours"),
                    theirs: conditioned("Theirs"),
                },
                [],
            ),
        ).toEqual([{ elementId: "Flow_1", property: "documentation" }]);
    });

    it("reads past markup in a comment or a CDATA section as text", () => {
        const conditioned = (text: string) =>
            definitions(
                [
                    '    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_A" targetRef="Task_B">',
                    "      <bpmn:documentation><![CDATA[Bold</b>]]></bpmn:documentation>",
                    "      <!-- <bpmn:conditionExpression> -->",
                    '      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">',
                    `        <bpmn:documentation>${text}</bpmn:documentation>`,
                    "      </bpmn:conditionExpression>",
                    "    </bpmn:sequenceFlow>",
                ].join("\n"),
            );

        expect(
            mixedBpmnProperties(
                conditioned("Merged"),
                {
                    base: conditioned("Base"),
                    ours: conditioned("Ours"),
                    theirs: conditioned("Theirs"),
                },
                [],
            ),
        ).toEqual([{ elementId: "Flow_1", property: "documentation" }]);
    });

    it("reads a list as the renaming side's alone where the DI node has no id to pair it by", () => {
        const route = (flowId: string, ...points: (readonly [number, number])[]) =>
            definitions(
                "",
                [
                    `      <bpmndi:BPMNEdge bpmnElement="${flowId}">`,
                    ...points.map(([x, y]) => `        <di:waypoint x="${x}" y="${y}" />`),
                    "      </bpmndi:BPMNEdge>",
                    '      <bpmndi:BPMNShape id="Loose_di">',
                    '        <dc:Bounds x="0" y="0" width="10" height="10" />',
                    "      </bpmndi:BPMNShape>",
                ].join("\n"),
            );

        expect(
            mixedBpmnProperties(
                route("Flow_9", START, [200, 90], END, [400, 100]),
                {
                    base: route("Flow_1", START, [200, 60], END),
                    ours: route("Flow_9", START, [200, 90], END),
                    theirs: route("Flow_1", START, [200, 60], END, [400, 100]),
                },
                [],
            ),
        ).toEqual([]);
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
            mixedBpmnProperties(
                routed(60),
                { base: bare, ours: routed(60), theirs: routed(60) },
                [],
            ),
        ).toEqual([]);
        expect(
            mixedBpmnProperties(bare, { base: bare, ours: routed(60), theirs: routed(140) }, []),
        ).toEqual([{ elementId: "Flow_1", property: "waypoints" }]);
    });

    // A tag that never closes, or a documentation, must not make the scan read the text before it again.
    it.each([
        ["DI nodes that never close", (times: number) => "BPMNShape ".repeat(times), 10_000],
        ["waypoints that never close", (times: number) => "<di:waypoint ".repeat(times), 8_000],
        [
            "documentations that never close",
            (times: number) => "<bpmn:documentation>".repeat(times),
            10_000,
        ],
        [
            "unclosed tags before a documentation",
            (times: number) => `${"<a ".repeat(times)}<bpmn:documentation/>`,
            60_000,
        ],
        [
            "documentations apart from each other",
            (times: number) => `<a id="A">${"<bpmn:documentation/>x".repeat(times)}`,
            5_000,
        ],
    ])("reads %s in linear time", LINEAR_TIME_TIMEOUT, (_, textOf, repeat) => {
        expectLinearTime((times) => {
            const text = textOf(times);
            mixedBpmnProperties(text, { base: text, ours: text, theirs: text }, []);
        }, repeat);
    });
});
