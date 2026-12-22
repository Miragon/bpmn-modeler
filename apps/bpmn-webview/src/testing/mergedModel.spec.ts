import { describe, expect, it } from "vitest";

import {
    edgesTouchTheirShapes,
    elementTexts,
    misplacedElements,
    withoutLabels,
} from "./mergedModel";

const NS = `xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0"`;

function model(process: readonly string[], plane: readonly string[]): string {
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<bpmn:definitions ${NS} id="Definitions_1">`,
        '  <bpmn:process id="Process_1">',
        ...process.map((line) => `    ${line}`),
        "  </bpmn:process>",
        '  <bpmndi:BPMNDiagram id="Diagram_1">',
        '    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">',
        ...plane.map((line) => `      ${line}`),
        "    </bpmndi:BPMNPlane>",
        "  </bpmndi:BPMNDiagram>",
        "</bpmn:definitions>",
        "",
    ].join("\n");
}

const START = [
    '<bpmn:startEvent id="Start_1">',
    "  <bpmn:outgoing>Flow_1</bpmn:outgoing>",
    "</bpmn:startEvent>",
];
const TASK_1 = [
    '<bpmn:task id="Task_1">',
    "  <bpmn:incoming>Flow_1</bpmn:incoming>",
    "</bpmn:task>",
];
const TASK_1_TO_2 = [
    '<bpmn:task id="Task_1">',
    "  <bpmn:incoming>Flow_1</bpmn:incoming>",
    "  <bpmn:outgoing>Flow_2</bpmn:outgoing>",
    "</bpmn:task>",
];
const TASK_2 = [
    '<bpmn:task id="Task_2">',
    "  <bpmn:incoming>Flow_2</bpmn:incoming>",
    "</bpmn:task>",
];
const FLOW_1 = '<bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_1" />';
const FLOW_1_NAMED =
    '<bpmn:sequenceFlow id="Flow_1" name="yes" sourceRef="Start_1" targetRef="Task_1" />';
const FLOW_2 = '<bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Task_2" />';

const SHAPES = [
    '<bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1">',
    '  <dc:Bounds x="152" y="182" width="36" height="36" />',
    "</bpmndi:BPMNShape>",
    '<bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">',
    '  <dc:Bounds x="240" y="160" width="100" height="80" />',
    "</bpmndi:BPMNShape>",
];
const EDGE_1_OPEN = '<bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">';
const EDGE_1_WAYPOINTS = ['  <di:waypoint x="188" y="200" />', '  <di:waypoint x="240" y="200" />'];
const EDGE_CLOSE = "</bpmndi:BPMNEdge>";
const LABEL_1 = [
    "  <bpmndi:BPMNLabel>",
    '    <dc:Bounds x="205" y="182" width="18" height="14" />',
    "  </bpmndi:BPMNLabel>",
];
const BEND_1 = ['  <di:waypoint x="240" y="240" />'];
const TASK_2_AND_EDGE_2_OPEN = [
    '<bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2">',
    '  <dc:Bounds x="400" y="160" width="100" height="80" />',
    "</bpmndi:BPMNShape>",
    '<bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2">',
    '  <di:waypoint x="340" y="200" />',
    '  <di:waypoint x="400" y="200" />',
];

const BASE = model(
    [...START, ...TASK_1, FLOW_1],
    [...SHAPES, EDGE_1_OPEN, ...EDGE_1_WAYPOINTS, EDGE_CLOSE],
);
const PEER_APPENDS_TASK_2 = model(
    [...START, ...TASK_1_TO_2, FLOW_1, ...TASK_2, FLOW_2],
    [
        ...SHAPES,
        EDGE_1_OPEN,
        ...EDGE_1_WAYPOINTS,
        EDGE_CLOSE,
        ...TASK_2_AND_EDGE_2_OPEN,
        EDGE_CLOSE,
    ],
);

/** Our edit of `Flow_1_di` merged where it belongs, and into `Flow_2_di`, the edge the peer appended after it. */
function flow1Edit(process: readonly string[], ownLines: readonly string[]) {
    const local = model(process, [
        ...SHAPES,
        EDGE_1_OPEN,
        ...EDGE_1_WAYPOINTS,
        ...ownLines,
        EDGE_CLOSE,
    ]);
    const mergedProcess = process.includes(FLOW_1_NAMED)
        ? [...START, ...TASK_1_TO_2, FLOW_1_NAMED, ...TASK_2, FLOW_2]
        : [...START, ...TASK_1_TO_2, FLOW_1, ...TASK_2, FLOW_2];
    const placed = model(mergedProcess, [
        ...SHAPES,
        EDGE_1_OPEN,
        ...EDGE_1_WAYPOINTS,
        ...ownLines,
        EDGE_CLOSE,
        ...TASK_2_AND_EDGE_2_OPEN,
        EDGE_CLOSE,
    ]);
    const intoPeersEdge = model(mergedProcess, [
        ...SHAPES,
        EDGE_1_OPEN,
        ...EDGE_1_WAYPOINTS,
        EDGE_CLOSE,
        ...TASK_2_AND_EDGE_2_OPEN,
        ...ownLines,
        EDGE_CLOSE,
    ]);
    return { local, placed, intoPeersEdge };
}

const LABEL = flow1Edit([...START, ...TASK_1, FLOW_1_NAMED], LABEL_1);
const BEND = flow1Edit([...START, ...TASK_1, FLOW_1], BEND_1);

function serviceTask(children: readonly string[]): string {
    return model(
        [
            ...START,
            '<bpmn:serviceTask id="Task_1">',
            ...children.map((line) => `  ${line}`),
            "  <bpmn:incoming>Flow_1</bpmn:incoming>",
            "</bpmn:serviceTask>",
            FLOW_1,
        ],
        [...SHAPES, EDGE_1_OPEN, ...EDGE_1_WAYPOINTS, EDGE_CLOSE],
    );
}

const TASK_DEFINITION = [
    "<bpmn:extensionElements>",
    '  <zeebe:taskDefinition type="ours" />',
    "</bpmn:extensionElements>",
];
const IO_MAPPING = [
    "<bpmn:extensionElements>",
    "  <zeebe:ioMapping>",
    '    <zeebe:input source="=a" target="a" />',
    "  </zeebe:ioMapping>",
    "</bpmn:extensionElements>",
];

function properties(names: readonly string[]): string[] {
    return names.length === 0
        ? []
        : [
              "<bpmn:extensionElements>",
              "  <zeebe:properties>",
              ...names.map((name) => `    <zeebe:property name="${name}" value="1" />`),
              "  </zeebe:properties>",
              "</bpmn:extensionElements>",
          ];
}

describe("misplacedElements", () => {
    it.each([
        ["a flow's label", LABEL],
        ["a flow's bend point", BEND],
    ])(
        "flags %s merged into the edge a peer appended after it",
        (_edit, { local, intoPeersEdge }) => {
            expect(misplacedElements(BASE, local, PEER_APPENDS_TASK_2, intoPeersEdge)).toEqual([
                "Flow_1_di",
                "Flow_2_di",
            ]);
        },
    );

    it.each([
        ["a flow's label", LABEL],
        ["a flow's bend point", BEND],
    ])("passes %s kept in its own edge beside the peer's", (_edit, { local, placed }) => {
        expect(misplacedElements(BASE, local, PEER_APPENDS_TASK_2, placed)).toEqual([]);
    });

    it("passes a rename of one element merged with a peer's new elements", () => {
        const renamed = (text: string) =>
            text.replace(
                '<bpmn:startEvent id="Start_1">',
                '<bpmn:startEvent id="Start_1" name="go">',
            );

        expect(
            misplacedElements(
                BASE,
                renamed(BASE),
                PEER_APPENDS_TASK_2,
                renamed(PEER_APPENDS_TASK_2),
            ),
        ).toEqual([]);
    });

    it("passes one element both changed in different parts, each part kept", () => {
        const named = (text: string) =>
            text.replace('<bpmn:task id="Task_1">', '<bpmn:task id="Task_1" name="Check">');

        expect(
            misplacedElements(BASE, named(BASE), PEER_APPENDS_TASK_2, named(PEER_APPENDS_TASK_2)),
        ).toEqual([]);
    });

    it("flags a combined element that holds neither side's value of an attribute both changed", () => {
        const named = (text: string, name: string) =>
            text.replace('<bpmn:task id="Task_1">', `<bpmn:task id="Task_1" name="${name}">`);

        expect(
            misplacedElements(
                BASE,
                named(BASE, "ours"),
                named(PEER_APPENDS_TASK_2, "theirs"),
                named(PEER_APPENDS_TASK_2, "neither"),
            ),
        ).toEqual(["Task_1"]);
    });

    it("flags a combined element that drops a child one side added", () => {
        const named = (text: string) =>
            text.replace('<bpmn:task id="Task_1">', '<bpmn:task id="Task_1" name="Check">');
        const secondOutgoing = (text: string) =>
            text.replace(
                "  <bpmn:outgoing>Flow_2</bpmn:outgoing>",
                "  <bpmn:outgoing>Flow_2</bpmn:outgoing>\n      <bpmn:outgoing>Flow_3</bpmn:outgoing>",
            );

        expect(
            misplacedElements(
                BASE,
                named(BASE),
                secondOutgoing(PEER_APPENDS_TASK_2),
                named(PEER_APPENDS_TASK_2),
            ),
        ).toEqual(["Task_1"]);
    });

    it("passes a container both added children to, each child once", () => {
        const localTask = model(
            [...START, ...TASK_1, FLOW_1, '<bpmn:task id="Task_L" />'],
            [...SHAPES, EDGE_1_OPEN, ...EDGE_1_WAYPOINTS, EDGE_CLOSE],
        );
        const peerTask = model(
            [...START, ...TASK_1, FLOW_1, '<bpmn:task id="Task_P" />'],
            [...SHAPES, EDGE_1_OPEN, ...EDGE_1_WAYPOINTS, EDGE_CLOSE],
        );
        const both = model(
            [...START, ...TASK_1, FLOW_1, '<bpmn:task id="Task_P" />', '<bpmn:task id="Task_L" />'],
            [...SHAPES, EDGE_1_OPEN, ...EDGE_1_WAYPOINTS, EDGE_CLOSE],
        );

        expect(misplacedElements(BASE, localTask, peerTask, both)).toEqual([]);
    });

    it("flags a task both gave its first extensionElements that ends up with two", () => {
        const base = serviceTask([]);
        const local = serviceTask(TASK_DEFINITION);
        const peer = serviceTask(IO_MAPPING);

        expect(
            misplacedElements(base, local, peer, serviceTask([...IO_MAPPING, ...TASK_DEFINITION])),
        ).toEqual(["Task_1"]);
        expect(misplacedElements(base, local, peer, peer)).toEqual([]);
    });

    it("passes a task both gave its first extensionElements, merged into one that holds both", () => {
        const combined = serviceTask([
            "<bpmn:extensionElements>",
            '  <zeebe:taskDefinition type="ours" />',
            "  <zeebe:ioMapping>",
            '    <zeebe:input source="=a" target="a" />',
            "  </zeebe:ioMapping>",
            "</bpmn:extensionElements>",
        ]);

        expect(
            misplacedElements(
                serviceTask([]),
                serviceTask(TASK_DEFINITION),
                serviceTask(IO_MAPPING),
                combined,
            ),
        ).toEqual([]);
    });

    it.each([
        ["no properties", [], ["L"], ["P"], ["L", "P"]],
        ["a property", ["X"], ["X", "L"], ["X", "P"], ["X", "L", "P"]],
    ])(
        "passes a task whose %s both sides added one to, merged into one list",
        (_base, base, local, peer, merged) => {
            expect(
                misplacedElements(
                    serviceTask(properties(base)),
                    serviceTask(properties(local)),
                    serviceTask(properties(peer)),
                    serviceTask(properties(merged)),
                ),
            ).toEqual([]);
        },
    );

    it("flags a merged list of properties that lost one neither side removed", () => {
        expect(
            misplacedElements(
                serviceTask(properties(["X"])),
                serviceTask(properties(["X", "L"])),
                serviceTask(properties(["X", "P"])),
                serviceTask(properties(["L", "P"])),
            ),
        ).toEqual(["Task_1"]);
    });

    it("passes a task each side connected a different new flow into", () => {
        const process = (flows: ReadonlyArray<readonly [string, string]>) =>
            model(
                [
                    ...START,
                    ...TASK_1,
                    FLOW_1,
                    '<bpmn:task id="Task_3">',
                    ...flows.map(([flow]) => `  <bpmn:incoming>${flow}</bpmn:incoming>`),
                    "</bpmn:task>",
                    ...flows.map(
                        ([flow, source]) =>
                            `<bpmn:sequenceFlow id="${flow}" sourceRef="${source}" targetRef="Task_3" />`,
                    ),
                ],
                [...SHAPES, EDGE_1_OPEN, ...EDGE_1_WAYPOINTS, EDGE_CLOSE],
            );

        expect(
            misplacedElements(
                process([]),
                process([["Flow_L", "Task_1"]]),
                process([["Flow_P", "Start_1"]]),
                process([
                    ["Flow_L", "Task_1"],
                    ["Flow_P", "Start_1"],
                ]),
            ),
        ).toEqual([]);
    });

    it("flags a combined element whose tag neither side gave it", () => {
        const named = (text: string) =>
            text.replace('<bpmn:task id="Task_1">', '<bpmn:task id="Task_1" name="Check">');
        const asUserTask = named(PEER_APPENDS_TASK_2).replace(
            /<bpmn:task (id="Task_1" name="Check">[\s\S]*?)<\/bpmn:task>/,
            "<bpmn:userTask $1</bpmn:userTask>",
        );

        expect(misplacedElements(BASE, named(BASE), PEER_APPENDS_TASK_2, asUserTask)).toEqual([
            "Task_1",
        ]);
    });

    it("flags bend points of one edge that lose the order a side gave them", () => {
        const base = model(
            [...START, ...TASK_1, FLOW_1],
            [EDGE_1_OPEN, ...EDGE_1_WAYPOINTS, EDGE_CLOSE],
        );
        const local = model(
            [...START, ...TASK_1, FLOW_1],
            [
                EDGE_1_OPEN,
                EDGE_1_WAYPOINTS[0],
                '  <di:waypoint x="214" y="240" />',
                EDGE_1_WAYPOINTS[1],
                EDGE_CLOSE,
            ],
        );
        const peer = model(
            [...START, ...TASK_1, FLOW_1],
            [EDGE_1_OPEN, ...EDGE_1_WAYPOINTS, ...BEND_1, EDGE_CLOSE],
        );
        const shuffled = model(
            [...START, ...TASK_1, FLOW_1],
            [
                EDGE_1_OPEN,
                ...EDGE_1_WAYPOINTS,
                ...BEND_1,
                '  <di:waypoint x="214" y="240" />',
                EDGE_CLOSE,
            ],
        );

        expect(misplacedElements(base, local, peer, shuffled)).toEqual(["Flow_1_di"]);
    });

    it("passes an edge both ends re-routed, each side's bend points kept in its order", () => {
        const route = (points: ReadonlyArray<readonly [number, number]>) =>
            model(
                [...START, ...TASK_1, FLOW_1],
                [
                    EDGE_1_OPEN,
                    ...points.map(([x, y]) => `  <di:waypoint x="${x}" y="${y}" />`),
                    EDGE_CLOSE,
                ],
            );
        const sourceMovedDown = route([
            [340, 280],
            [370, 280],
            [370, 200],
            [400, 200],
        ]);
        const targetMovedUp = route([
            [340, 200],
            [370, 200],
            [370, 120],
            [400, 120],
        ]);
        const bothRoutes = route([
            [340, 280],
            [370, 280],
            [370, 200],
            [370, 200],
            [370, 120],
            [400, 120],
        ]);
        const base = route([
            [340, 200],
            [400, 200],
        ]);

        expect(misplacedElements(base, sourceMovedDown, targetMovedUp, bothRoutes)).toEqual([]);
    });

    it("passes a process one side reordered by moving a block while the peer added a child", () => {
        const movedBlock = model(
            [...START, FLOW_1, ...TASK_1],
            [...SHAPES, EDGE_1_OPEN, ...EDGE_1_WAYPOINTS, EDGE_CLOSE],
        );
        const merged = model(
            [...START, FLOW_1, ...TASK_1_TO_2, ...TASK_2, FLOW_2],
            [
                ...SHAPES,
                EDGE_1_OPEN,
                ...EDGE_1_WAYPOINTS,
                EDGE_CLOSE,
                ...TASK_2_AND_EDGE_2_OPEN,
                EDGE_CLOSE,
            ],
        );

        expect(misplacedElements(BASE, movedBlock, PEER_APPENDS_TASK_2, merged)).toEqual([]);
    });

    it("flags a process whose merge undid the order one side gave two of its children", () => {
        const movedBlock = model(
            [...START, FLOW_1, ...TASK_1],
            [...SHAPES, EDGE_1_OPEN, ...EDGE_1_WAYPOINTS, EDGE_CLOSE],
        );
        const merged = model(
            [...START, ...TASK_1_TO_2, ...TASK_2, FLOW_1, FLOW_2],
            [
                ...SHAPES,
                EDGE_1_OPEN,
                ...EDGE_1_WAYPOINTS,
                EDGE_CLOSE,
                ...TASK_2_AND_EDGE_2_OPEN,
                EDGE_CLOSE,
            ],
        );

        expect(misplacedElements(BASE, movedBlock, PEER_APPENDS_TASK_2, merged)).toEqual([
            "Process_1",
        ]);
    });

    describe("where each side moved or added a child of the process", () => {
        const children = (...ids: string[]) =>
            model(
                ids.map((id) => `<bpmn:task id="${id}" />`),
                [],
            );
        const misplaced = (local: string[], peer: string[], merged: string[]) =>
            misplacedElements(
                children("A", "B", "C", "D"),
                children(...local),
                children(...peer),
                children(...merged),
            );
        const aLast = ["B", "C", "D", "A"];

        it.each([
            ["before", ["X", "B", "C", "D", "A"]],
            ["after", ["B", "C", "D", "A", "X"]],
        ])("accepts a block one side moved %s the one the other added", (_side, merged) => {
            // The peer's order holds X to its untouched neighbours only.
            const peer = merged[0] === "X" ? ["A", "X", "B", "C", "D"] : ["A", "B", "C", "D", "X"];

            expect(misplaced(aLast, peer, merged)).toEqual([]);
            expect(misplaced(peer, aLast, merged)).toEqual([]);
        });

        it.each([
            ["the one", ["C", "D", "A", "B"]],
            ["the other", ["C", "D", "B", "A"]],
        ])("accepts two moved blocks, %s first", (_name, merged) => {
            expect(misplaced(aLast, ["A", "C", "D", "B"], merged)).toEqual([]);
        });

        it("flags an added child on the wrong side of one neither side moved", () => {
            expect(misplaced(aLast, ["A", "X", "B", "C", "D"], ["B", "X", "C", "D", "A"])).toEqual([
                "Process_1",
            ]);
        });

        // The side that placed the neighbour too saw both where they are.
        it.each([
            {
                placed: "moved",
                behind: ["B", "C", "D", "A", "X"],
                other: ["Y", "B", "C", "D", "A"],
                merged: ["Y", "B", "C", "D", "X", "A"],
            },
            {
                placed: "added",
                behind: ["A", "B", "C", "D", "X", "Z"],
                other: ["Y", "A", "B", "C", "D", "X"],
                merged: ["Y", "A", "B", "C", "D", "Z", "X"],
            },
        ])(
            "flags a child before one both sides $placed alike, which its side put behind",
            ({ behind, other, merged }) => {
                expect(misplaced(behind, other, merged)).toEqual(["Process_1"]);
                expect(misplaced(other, behind, merged)).toEqual(["Process_1"]);
            },
        );

        // Each side added a child, so the merged text is neither side's.
        it.each([
            ["a moved block back at its old place", ["B", "C", "D", "A", "Y"]],
            ["two children one side swapped, swapped back", ["A", "C", "B", "D", "Y"]],
        ])("flags %s", (_name, local) => {
            const peer = ["A", "B", "C", "D", "X"];

            expect(misplaced(local, peer, ["A", "B", "C", "D", "X", "Y"])).toEqual(["Process_1"]);
        });
    });

    it("flags an element neither side changed that the merge changed", () => {
        const merged = BASE.replace('<bpmn:task id="Task_1">', '<bpmn:task id="Task_1" name="x">');

        expect(misplacedElements(BASE, BASE, BASE, merged)).toEqual(["Task_1"]);
    });

    it("flags an element the merge lost or holds twice", () => {
        const withoutFlow = BASE.replace(`    ${FLOW_1}\n`, "");
        const flowTwice = BASE.replace(FLOW_1, `${FLOW_1}\n    ${FLOW_1}`);

        expect(misplacedElements(BASE, BASE, BASE, withoutFlow)).toEqual(["Flow_1", "Process_1"]);
        expect(misplacedElements(BASE, BASE, BASE, flowTwice)).toEqual(["Flow_1", "Process_1"]);
    });

    it("accepts an element one side removed being gone", () => {
        const withoutFlow = BASE.replace(`    ${FLOW_1}\n`, "");

        expect(misplacedElements(BASE, withoutFlow, BASE, withoutFlow)).toEqual([]);
    });

    it("answers undefined for a merged text that does not parse", () => {
        expect(misplacedElements(BASE, BASE, BASE, BASE.slice(0, -30))).toBeUndefined();
    });
});

describe("elementTexts", () => {
    it("shows an element as each text writes it", () => {
        const texts = elementTexts("Flow_2", { base: BASE, merged: PEER_APPENDS_TASK_2 });

        expect(texts?.base).toBe("(absent)");
        expect(texts?.merged).toMatch(/^<bpmn:sequenceFlow .*targetRef="Task_2"/);
    });

    it.each(["Process_1", "Plane_1"])("shows no text of %s, which holds the whole model", (id) => {
        expect(elementTexts(id, { base: BASE })).toBeUndefined();
    });
});

describe("withoutLabels", () => {
    it("leaves out each external label, written over lines or closed in one tag, and nothing else", () => {
        const shape = (label: readonly string[]) =>
            model(START, [
                '<bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1">',
                '  <dc:Bounds x="152" y="182" width="36" height="36" />',
                ...label,
                "</bpmndi:BPMNShape>",
            ]);

        expect(
            withoutLabels(
                shape([
                    "  <bpmndi:BPMNLabel>",
                    '    <dc:Bounds x="146" y="225" width="48" height="14" />',
                    "  </bpmndi:BPMNLabel>",
                ]),
            ),
        ).toBe(shape([]));
        expect(withoutLabels(shape(["  <bpmndi:BPMNLabel />"]))).toBe(shape([]));
        expect(withoutLabels(shape([]))).toBe(shape([]));
    });
});

describe("edgesTouchTheirShapes", () => {
    const NOTE = '<bpmn:textAnnotation id="Note_1" />';
    const NOTE_SHAPE = [
        '<bpmndi:BPMNShape id="Note_1_di" bpmnElement="Note_1">',
        '  <dc:Bounds x="240" y="60" width="100" height="30" />',
        "</bpmndi:BPMNShape>",
    ];
    const ASSOCIATION =
        '<bpmn:association id="Association_1" sourceRef="Task_1" targetRef="Note_1" />';
    const associationEdge = (fromY: number) => [
        '<bpmndi:BPMNEdge id="Association_1_di" bpmnElement="Association_1">',
        `  <di:waypoint x="290" y="${fromY}" />`,
        '  <di:waypoint x="290" y="90" />',
        EDGE_CLOSE,
    ];
    const withAssociation = (fromY: number) =>
        model(
            [...START, ...TASK_1, FLOW_1, NOTE, ASSOCIATION],
            [
                ...SHAPES,
                ...NOTE_SHAPE,
                EDGE_1_OPEN,
                ...EDGE_1_WAYPOINTS,
                EDGE_CLOSE,
                ...associationEdge(fromY),
            ],
        );

    it("passes a sequence flow drawn on both its shapes", () => {
        expect(edgesTouchTheirShapes(BASE)).toBe(true);
    });

    it("flags a sequence flow that starts off its source", () => {
        expect(edgesTouchTheirShapes(BASE.replace('x="188" y="200"', 'x="120" y="200"'))).toBe(
            false,
        );
    });

    it("counts every flow with a sourceRef and a targetRef, not only sequence flows", () => {
        expect(edgesTouchTheirShapes(withAssociation(160))).toBe(true);
        expect(edgesTouchTheirShapes(withAssociation(300))).toBe(false);
    });

    it("skips an edge whose element names its ends as children, as a data association does", () => {
        const dataAssociationEdge = [
            '<bpmndi:BPMNEdge id="DataAssociation_1_di" bpmnElement="DataAssociation_1">',
            '  <di:waypoint x="0" y="0" />',
            '  <di:waypoint x="10" y="10" />',
            EDGE_CLOSE,
        ];

        expect(
            edgesTouchTheirShapes(
                model(
                    [...START, ...TASK_1, FLOW_1],
                    [
                        ...SHAPES,
                        EDGE_1_OPEN,
                        ...EDGE_1_WAYPOINTS,
                        EDGE_CLOSE,
                        ...dataAssociationEdge,
                    ],
                ),
            ),
        ).toBe(true);
    });
});
