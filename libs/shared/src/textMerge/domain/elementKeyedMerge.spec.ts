import { describe, expect, it } from "vitest";

import { type ElementKeyedMerge, elementKeyedMerge } from "./elementKeyedMerge";

// Formatted as our modeler exports a model: one element or DI node per line.
const BASE = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" id="Definitions_1">
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Participant_1" name="Orders" processRef="Process_1" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:laneSet id="LaneSet_1">
      <bpmn:lane id="Lane_1" name="Sales">
        <bpmn:flowNodeRef>Start_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_A</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Sub_1</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Start_1" name="Order in">
      <bpmn:outgoing>Flow_1</bpmn:outgoing>
    </bpmn:startEvent>
    <bpmn:task id="Task_A" name="Check" camunda:jobPriority="1">
      <bpmn:incoming>Flow_1</bpmn:incoming>
      <bpmn:outgoing>Flow_2</bpmn:outgoing>
    </bpmn:task>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_A" />
    <bpmn:subProcess id="Sub_1">
      <bpmn:incoming>Flow_2</bpmn:incoming>
      <bpmn:task id="Task_B" name="Pack" />
      <bpmn:task id="Task_C" name="Ship" />
    </bpmn:subProcess>
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_A" targetRef="Sub_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Collaboration_1">
      <bpmndi:BPMNShape id="Participant_1_di" bpmnElement="Participant_1" isHorizontal="true">
        <dc:Bounds x="100" y="50" width="900" height="300" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_1_di" bpmnElement="Lane_1" isHorizontal="true">
        <dc:Bounds x="130" y="50" width="870" height="300" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1">
        <dc:Bounds x="152" y="102" width="36" height="36" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="146" y="145" width="48" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A">
        <dc:Bounds x="240" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_1_di" bpmnElement="Sub_1" isExpanded="true">
        <dc:Bounds x="400" y="60" width="500" height="200" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_B_di" bpmnElement="Task_B">
        <dc:Bounds x="440" y="100" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_C_di" bpmnElement="Task_C">
        <dc:Bounds x="600" y="100" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint x="188" y="120" />
        <di:waypoint x="240" y="120" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2">
        <di:waypoint x="340" y="120" />
        <di:waypoint x="400" y="120" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

type Edit = (text: string) => string;

const edits =
    (...steps: Edit[]): Edit =>
    (text) =>
        steps.reduce((t, step) => step(t), text);
const replaced =
    (from: string | RegExp, to: string): Edit =>
    (text) => {
        if (!text.match(from)) throw new Error(`not in the text: ${from}`);
        return text.replace(from, to);
    };

const renameTaskA = replaced('name="Check"', 'name="Check [L]"');
const renameTaskAPeer = replaced('name="Check"', 'name="Check [P]"');
const priorityTaskA = replaced('camunda:jobPriority="1"', 'camunda:jobPriority="[P]"');
const renameStart = edits(
    replaced('name="Order in"', 'name="Order received"'),
    replaced(
        '<dc:Bounds x="146" y="145" width="48" height="14" />',
        '<dc:Bounds x="134" y="145" width="72" height="14" />',
    ),
);
// A diagonal move: shape and label shift alike, the flow is re-laid.
const moveStart = edits(
    replaced(
        '<dc:Bounds x="152" y="102" width="36" height="36" />',
        '<dc:Bounds x="182" y="182" width="36" height="36" />',
    ),
    replaced(
        '<dc:Bounds x="146" y="145" width="48" height="14" />',
        '<dc:Bounds x="176" y="225" width="48" height="14" />',
    ),
    replaced(
        '<di:waypoint x="188" y="120" />\n        <di:waypoint x="240" y="120" />',
        '<di:waypoint x="218" y="200" />\n        <di:waypoint x="240" y="140" />',
    ),
);
const documentStart = replaced(
    '<bpmn:startEvent id="Start_1" name="Order in">\n',
    '<bpmn:startEvent id="Start_1" name="Order in">\n      <bpmn:documentation>[P]</bpmn:documentation>\n',
);
const remeasureStart = replaced(
    '<dc:Bounds x="146" y="145" width="48" height="14" />',
    '<dc:Bounds x="146" y="145" width="49" height="14" />',
);
const moveTaskB = replaced(
    '<dc:Bounds x="440" y="100" width="100" height="80" />',
    '<dc:Bounds x="440" y="140" width="100" height="80" />',
);
const renameTaskB = replaced('name="Pack"', 'name="Pack [P]"');
const deleteTaskB = edits(
    replaced('      <bpmn:task id="Task_B" name="Pack" />\n', ""),
    replaced(
        '      <bpmndi:BPMNShape id="Task_B_di" bpmnElement="Task_B">\n        <dc:Bounds x="440" y="100" width="100" height="80" />\n      </bpmndi:BPMNShape>\n',
        "",
    ),
);
const addTaskD = edits(
    replaced(
        '      <bpmn:task id="Task_C" name="Ship" />\n',
        '      <bpmn:task id="Task_C" name="Ship" />\n      <bpmn:task id="Task_D" name="Bill" />\n',
    ),
    replaced(
        "    </bpmndi:BPMNPlane>",
        '      <bpmndi:BPMNShape id="Task_D_di" bpmnElement="Task_D">\n        <dc:Bounds x="760" y="100" width="100" height="80" />\n      </bpmndi:BPMNShape>\n    </bpmndi:BPMNPlane>',
    ),
);
const addTaskE = replaced(
    '      <bpmn:task id="Task_C" name="Ship" />\n',
    '      <bpmn:task id="Task_C" name="Ship" />\n      <bpmn:task id="Task_E" name="Bill" />\n',
);
const laneRefTaskD = replaced(
    "        <bpmn:flowNodeRef>Sub_1</bpmn:flowNodeRef>\n",
    "        <bpmn:flowNodeRef>Sub_1</bpmn:flowNodeRef>\n        <bpmn:flowNodeRef>Task_D</bpmn:flowNodeRef>\n",
);
const reconnectTaskA = (flow: string) =>
    replaced("<bpmn:incoming>Flow_1</bpmn:incoming>", `<bpmn:incoming>${flow}</bpmn:incoming>`);
const documentTaskA = replaced(
    "      <bpmn:incoming>Flow_1</bpmn:incoming>\n      <bpmn:outgoing>Flow_2",
    "      <bpmn:documentation>[L]</bpmn:documentation>\n      <bpmn:incoming>Flow_1</bpmn:incoming>\n      <bpmn:outgoing>Flow_2",
);

function merge(ours: Edit, theirs: Edit): ElementKeyedMerge {
    return elementKeyedMerge({ base: BASE, ours: ours(BASE), theirs: theirs(BASE) });
}

describe("elementKeyedMerge", () => {
    it.each<[string, Edit, Edit, Edit]>([
        [
            "keeps a rename and an attribute of one task",
            renameTaskA,
            priorityTaskA,
            edits(renameTaskA, priorityTaskA),
        ],
        [
            "keeps a rename and a diagonal move of an event, the label moved with its owner",
            renameStart,
            moveStart,
            edits(
                moveStart,
                replaced('name="Order in"', 'name="Order received"'),
                replaced(
                    '<dc:Bounds x="176" y="225" width="48" height="14" />',
                    '<dc:Bounds x="164" y="225" width="72" height="14" />',
                ),
            ),
        ],
        [
            "keeps a rename's label against a documentation whose label bpmn-js re-measured",
            renameStart,
            edits(documentStart, remeasureStart),
            edits(documentStart, renameStart),
        ],
        [
            "keeps a task added to a sub-process and its lane next to a rename in it",
            edits(addTaskD, laneRefTaskD),
            renameTaskB,
            edits(addTaskD, laneRefTaskD, renameTaskB),
        ],
        [
            "keeps a documentation and a rename of one task",
            documentTaskA,
            renameTaskAPeer,
            edits(documentTaskA, renameTaskAPeer),
        ],
        [
            "keeps a delete beside a change of another element",
            deleteTaskB,
            renameTaskAPeer,
            edits(deleteTaskB, renameTaskAPeer),
        ],
        [
            "keeps two tasks both sides added at one point, the peer's first",
            addTaskD,
            addTaskE,
            edits(
                addTaskE,
                replaced(
                    '      <bpmn:task id="Task_E" name="Bill" />\n',
                    '      <bpmn:task id="Task_E" name="Bill" />\n      <bpmn:task id="Task_D" name="Bill" />\n',
                ),
                replaced(
                    "    </bpmndi:BPMNPlane>",
                    '      <bpmndi:BPMNShape id="Task_D_di" bpmnElement="Task_D">\n        <dc:Bounds x="760" y="100" width="100" height="80" />\n      </bpmndi:BPMNShape>\n    </bpmndi:BPMNPlane>',
                ),
            ),
        ],
        [
            "keeps a documentation whose label bpmn-js re-measured against a move, at the moved place",
            edits(documentStart, remeasureStart),
            moveStart,
            edits(
                moveStart,
                documentStart,
                replaced(
                    '<dc:Bounds x="176" y="225" width="48" height="14" />',
                    '<dc:Bounds x="176" y="225" width="49" height="14" />',
                ),
            ),
        ],
        [
            "keeps the peer's rename against our move, its label at the moved place",
            moveStart,
            renameStart,
            edits(
                moveStart,
                replaced('name="Order in"', 'name="Order received"'),
                replaced(
                    '<dc:Bounds x="176" y="225" width="48" height="14" />',
                    '<dc:Bounds x="164" y="225" width="72" height="14" />',
                ),
            ),
        ],
        [
            "keeps the peer's rename's size against our documentation, re-measure and move",
            edits(
                documentStart,
                moveStart,
                replaced(
                    '<dc:Bounds x="176" y="225" width="48" height="14" />',
                    '<dc:Bounds x="176" y="225" width="49" height="14" />',
                ),
            ),
            renameStart,
            edits(
                documentStart,
                moveStart,
                replaced('name="Order in"', 'name="Order received"'),
                replaced(
                    '<dc:Bounds x="176" y="225" width="48" height="14" />',
                    '<dc:Bounds x="164" y="225" width="72" height="14" />',
                ),
            ),
        ],
        [
            "leaves the peer's text where our side changed nothing",
            (text) => text,
            renameTaskB,
            renameTaskB,
        ],
    ])("%s", (_name, ours, theirs, expected) => {
        expect(merge(ours, theirs)).toEqual({ kind: "merged", text: expected(BASE) });
    });

    it.each<[string, Edit, Edit, ElementKeyedMerge]>([
        [
            "refuses a property both sides changed differently",
            renameTaskA,
            renameTaskAPeer,
            { kind: "conflict", reason: "sameProperty", elementIds: ["Task_A"] },
        ],
        [
            "refuses our delete of an element the peer renamed",
            deleteTaskB,
            renameTaskB,
            { kind: "conflict", reason: "deleteModify", elementIds: ["Task_B"] },
        ],
        [
            "refuses our delete of an element the peer moved",
            deleteTaskB,
            moveTaskB,
            { kind: "conflict", reason: "deleteModify", elementIds: ["Task_B_di"] },
        ],
        [
            "refuses the peer's delete of an element we renamed",
            renameTaskB,
            deleteTaskB,
            { kind: "conflict", reason: "deleteModify", elementIds: ["Task_B"] },
        ],
        [
            "refuses our delete of a sub-process the peer changed a child of",
            edits(
                replaced(/ {4}<bpmn:subProcess id="Sub_1">[^]*?<\/bpmn:subProcess>\n/, ""),
                replaced(/ {6}<bpmndi:BPMNShape id="Sub_1_di"[^]*?<\/bpmndi:BPMNShape>\n/, ""),
            ),
            renameTaskB,
            { kind: "conflict", reason: "deleteModify", elementIds: ["Sub_1", "Task_B"] },
        ],
        [
            "refuses a side that holds an id twice",
            replaced('<bpmn:task id="Task_C"', '<bpmn:task id="Task_B"'),
            renameTaskB,
            { kind: "conflict", reason: "unreadable", elementIds: [] },
        ],
        [
            "refuses a side that renamed an element's id",
            edits(
                replaced('<bpmn:task id="Task_C"', '<bpmn:task id="Task_X"'),
                replaced('bpmnElement="Task_C"', 'bpmnElement="Task_X"'),
            ),
            renameTaskB,
            { kind: "conflict", reason: "renamedId", elementIds: ["Task_X"] },
        ],
        [
            "refuses a line of one element that one side changed and the other removed",
            replaced(
                "<bpmn:incoming>Flow_2</bpmn:incoming>",
                "<bpmn:incoming>Flow_X</bpmn:incoming>",
            ),
            replaced(
                '      <bpmn:incoming>Flow_2</bpmn:incoming>\n      <bpmn:task id="Task_B"',
                '      <bpmn:task id="Task_B"',
            ),
            { kind: "conflict", reason: "sameLines", elementIds: ["Sub_1"] },
        ],
        [
            "refuses a line both changed differently below the start tag our side changed",
            edits(priorityTaskA, reconnectTaskA("Flow_X")),
            reconnectTaskA("Flow_Y"),
            { kind: "conflict", reason: "sameLines", elementIds: ["Task_A"] },
        ],
        [
            "refuses a route both sides changed differently, one waypoint each",
            replaced('<di:waypoint x="340" y="120" />', '<di:waypoint x="340" y="140" />'),
            replaced('<di:waypoint x="400" y="120" />', '<di:waypoint x="400" y="100" />'),
            { kind: "conflict", reason: "sameProperty", elementIds: ["Flow_2_di"] },
        ],
        [
            "refuses a route both sides changed in one waypoint, x on one side and y on the other",
            replaced('<di:waypoint x="340" y="120" />', '<di:waypoint x="350" y="120" />'),
            replaced('<di:waypoint x="340" y="120" />', '<di:waypoint x="340" y="130" />'),
            { kind: "conflict", reason: "sameProperty", elementIds: ["Flow_2_di"] },
        ],
        [
            "refuses a shape both sides moved, across on one side and down on the other",
            moveTaskB,
            replaced(
                '<dc:Bounds x="440" y="100" width="100" height="80" />',
                '<dc:Bounds x="470" y="100" width="100" height="80" />',
            ),
            { kind: "conflict", reason: "sameProperty", elementIds: ["Task_B_di"] },
        ],
        [
            "refuses a flow's label added on one side to a route the other side re-laid",
            replaced(
                '<di:waypoint x="400" y="120" />\n      </bpmndi:BPMNEdge>',
                '<di:waypoint x="400" y="120" />\n        <bpmndi:BPMNLabel>\n          <dc:Bounds x="360" y="102" width="20" height="14" />\n        </bpmndi:BPMNLabel>\n      </bpmndi:BPMNEdge>',
            ),
            replaced('<di:waypoint x="340" y="120" />', '<di:waypoint x="340" y="140" />'),
            { kind: "conflict", reason: "sameProperty", elementIds: ["Flow_2_di"] },
        ],
        [
            "refuses a shape's label added on one side to a shape the other side moved",
            replaced(
                '<dc:Bounds x="440" y="100" width="100" height="80" />\n      </bpmndi:BPMNShape>',
                '<dc:Bounds x="440" y="100" width="100" height="80" />\n        <bpmndi:BPMNLabel>\n          <dc:Bounds x="470" y="185" width="40" height="14" />\n        </bpmndi:BPMNLabel>\n      </bpmndi:BPMNShape>',
            ),
            moveTaskB,
            { kind: "conflict", reason: "sameProperty", elementIds: ["Task_B_di"] },
        ],
        [
            "refuses a shape's label removed on one side from a shape the other side moved",
            replaced(
                '        <bpmndi:BPMNLabel>\n          <dc:Bounds x="146" y="145" width="48" height="14" />\n        </bpmndi:BPMNLabel>\n',
                "",
            ),
            moveStart,
            { kind: "conflict", reason: "sameProperty", elementIds: ["Start_1_di"] },
        ],
    ])("%s", (_name, ours, theirs, expected) => {
        expect(merge(ours, theirs)).toEqual(expected);
    });

    // Today's limit, not the rule: a start tag both changed should merge tag by tag.
    describe("while the line diff joins a start tag both changed and the line below it into one hunk", () => {
        it.each<[string, Edit, Edit]>([
            [
                "refuses it where the peer also changed that line",
                priorityTaskA,
                edits(renameTaskAPeer, reconnectTaskA("Flow_X")),
            ],
            [
                "refuses it where our side also added a line below it",
                edits(documentTaskA, priorityTaskA),
                renameTaskAPeer,
            ],
            [
                "refuses it where the peer also added a line below it",
                priorityTaskA,
                edits(documentTaskA, renameTaskAPeer),
            ],
        ])("%s", (_name, ours, theirs) => {
            expect(merge(ours, theirs)).toEqual({
                kind: "conflict",
                reason: "sameLines",
                elementIds: ["Task_A"],
            });
        });
    });

    it("refuses two sub-processes that each side moved into the other, leaving neither in the tree", () => {
        // Unindented: a move that re-indents a node changes its lines, which refuses the node
        // before the tree is placed.
        const processOf = (...lines: string[]) =>
            [
                '<bpmn:definitions id="Definitions_1">',
                '<bpmn:process id="Process_1">',
                ...lines,
                "</bpmn:process>",
                "</bpmn:definitions>",
                "",
            ].join("\n");
        const subProcess = (id: string, ...children: string[]) => [
            `<bpmn:subProcess id="${id}">`,
            ...children,
            "</bpmn:subProcess>",
        ];

        expect(
            elementKeyedMerge({
                base: processOf(...subProcess("Sub_1"), ...subProcess("Sub_2")),
                ours: processOf(...subProcess("Sub_1", ...subProcess("Sub_2"))),
                theirs: processOf(...subProcess("Sub_2", ...subProcess("Sub_1"))),
            }),
        ).toEqual({ kind: "conflict", reason: "sameLines", elementIds: [] });
    });

    it("refuses a flow's label both sides moved, across on one side and down on the other", () => {
        const labelled = replaced(
            '<di:waypoint x="400" y="120" />\n      </bpmndi:BPMNEdge>',
            '<di:waypoint x="400" y="120" />\n        <bpmndi:BPMNLabel>\n          <dc:Bounds x="360" y="102" width="20" height="14" />\n        </bpmndi:BPMNLabel>\n      </bpmndi:BPMNEdge>',
        )(BASE);
        expect(
            elementKeyedMerge({
                base: labelled,
                ours: labelled.replace('x="360" y="102"', 'x="380" y="102"'),
                theirs: labelled.replace('x="360" y="102"', 'x="360" y="80"'),
            }),
        ).toEqual({ kind: "conflict", reason: "sameProperty", elementIds: ["Flow_2_di"] });
    });

    describe("entries without an id", () => {
        const withProperties = replaced(
            "      <bpmn:incoming>Flow_1</bpmn:incoming>\n      <bpmn:outgoing>Flow_2",
            '      <bpmn:extensionElements>\n        <camunda:properties>\n          <camunda:property name="a" value="1" />\n          <camunda:property name="b" value="2" />\n        </camunda:properties>\n      </bpmn:extensionElements>\n      <bpmn:incoming>Flow_1</bpmn:incoming>\n      <bpmn:outgoing>Flow_2',
        );
        const base = withProperties(BASE);

        it.each<[string, Edit, Edit]>([
            [
                "refuses an entry one side edited and the other replaced by another",
                replaced('name="a" value="1"', 'name="a" value="2"'),
                replaced('name="a" value="1"', 'name="c" value="1"'),
            ],
            [
                "refuses entries both sides changed line for line, one attribute each",
                edits(
                    replaced('name="a" value="1"', 'name="a" value="1 [L]"'),
                    replaced('name="b" value="2"', 'name="b" value="2 [L]"'),
                ),
                edits(
                    replaced('name="a" value="1"', 'name="a [P]" value="1"'),
                    replaced('name="b" value="2"', 'name="b [P]" value="2"'),
                ),
            ],
        ])("%s", (_name, ours, theirs) => {
            expect(elementKeyedMerge({ base, ours: ours(base), theirs: theirs(base) })).toEqual({
                kind: "conflict",
                reason: "sameLines",
                elementIds: ["Task_A"],
            });
        });

        it("keeps an entry one side changed beside the other side's rename of its element", () => {
            const ours = replaced('name="a" value="1"', 'name="a" value="2"');
            expect(
                elementKeyedMerge({ base, ours: ours(base), theirs: renameTaskAPeer(base) }),
            ).toEqual({
                kind: "merged",
                text: edits(ours, renameTaskAPeer)(base),
            });
        });
    });

    it("refuses an element both sides added with one id and different content", () => {
        expect(
            merge(
                edits(addTaskE, replaced('id="Task_E" name="Bill"', 'id="Task_E" name="Bill [L]"')),
                edits(addTaskE, replaced('id="Task_E" name="Bill"', 'id="Task_E" name="Bill [P]"')),
            ),
        ).toEqual({ kind: "conflict", reason: "sameLines", elementIds: ["Task_E"] });
    });

    it("refuses a message and a timer definition added to one start event", () => {
        const defined = (definition: string) =>
            replaced(
                '<bpmn:startEvent id="Start_1" name="Order in">\n',
                `<bpmn:startEvent id="Start_1" name="Order in">\n      ${definition}\n`,
            );
        expect(
            merge(
                edits(defined('<bpmn:messageEventDefinition id="Def_M" />'), renameTaskA),
                edits(defined('<bpmn:timerEventDefinition id="Def_T" />'), priorityTaskA),
            ),
        ).toEqual({ kind: "conflict", reason: "sameProperty", elementIds: ["Start_1"] });
    });

    describe("a label both sides changed whose bounds cannot all be read", () => {
        const OWNER = '<dc:Bounds x="152" y="102" width="36" height="36" />';
        const withoutHeight = (bounds: string) =>
            replaced(bounds, bounds.replace(/ height="\d+"/, ""));
        const LABEL_BASE = '<dc:Bounds x="146" y="145" width="48" height="14" />';
        const renameAndMeasure = edits(
            replaced('name="Order in"', 'name="Order received"'),
            replaced('x="146" y="145" width="48"', 'x="134" y="145" width="72"'),
        );
        const labelDown = replaced('x="146" y="145" width="48"', 'x="146" y="165" width="48"');
        const none: Edit = (text) => text;

        it.each<[string, Edit, Edit, Edit]>([
            ["the owner's on every side", withoutHeight(OWNER), none, none],
            ["the label's on every side", withoutHeight(LABEL_BASE), none, none],
            ["the owner's on our side", none, withoutHeight(OWNER), none],
            ["the owner's on the peer's side", none, none, withoutHeight(OWNER)],
            [
                "the label's on our side",
                none,
                replaced(' width="72" height="14"', ' width="72"'),
                none,
            ],
            [
                "the label's on the peer's side",
                none,
                none,
                replaced('y="165" width="48" height="14"', 'y="165" width="48"'),
            ],
        ])("refuses it where %s cannot be read", (_name, inBase, inOurs, inTheirs) => {
            const base = inBase(BASE);
            expect(
                elementKeyedMerge({
                    base,
                    ours: inOurs(renameAndMeasure(base)),
                    theirs: inTheirs(labelDown(base)),
                }),
            ).toEqual({ kind: "conflict", reason: "sameProperty", elementIds: ["Start_1_di"] });
        });
    });

    it("refuses a re-measure of a label against the peer's move of it by hand", () => {
        expect(
            merge(
                remeasureStart,
                replaced('x="146" y="145" width="48"', 'x="146" y="165" width="48"'),
            ),
        ).toEqual({ kind: "conflict", reason: "sameProperty", elementIds: ["Start_1_di"] });
    });

    describe("children an element holds once", () => {
        // After the outgoing flow, where bpmn-js writes an event definition.
        const defined = (definition: string) =>
            replaced(
                "      <bpmn:outgoing>Flow_1</bpmn:outgoing>\n    </bpmn:startEvent>",
                `      <bpmn:outgoing>Flow_1</bpmn:outgoing>\n      ${definition}\n    </bpmn:startEvent>`,
            );
        const priorityStart = replaced(
            'id="Start_1" name="Order in"',
            'id="Start_1" name="Order in" camunda:jobPriority="2"',
        );
        const renameStartOnly = replaced('name="Order in"', 'name="Order received"');
        const documented = documentTaskA(BASE);

        it("keeps an event definition both sides added alike beside a rename and an attribute", () => {
            const message = defined('<bpmn:messageEventDefinition id="Def_M" />');
            expect(
                elementKeyedMerge({
                    base: BASE,
                    ours: edits(message, renameStartOnly)(BASE),
                    theirs: edits(message, priorityStart)(BASE),
                }),
            ).toEqual({
                kind: "merged",
                text: edits(message, priorityStart, renameStartOnly)(BASE),
            });
        });

        it("keeps our change of a documentation beside the peer's attribute of its element", () => {
            const changed = replaced(/>\[L\]</, ">[L2]<");
            expect(
                elementKeyedMerge({
                    base: documented,
                    ours: changed(documented),
                    theirs: priorityTaskA(documented),
                }),
            ).toEqual({ kind: "merged", text: edits(changed, priorityTaskA)(documented) });
        });

        it("keeps a line our side added to a documentation over lines beside the peer's attribute", () => {
            const base = replaced(/>\[L\]</, ">first\nsecond<")(documented);
            const added = replaced("first\nsecond", "first\nmiddle\nsecond");
            expect(
                elementKeyedMerge({ base, ours: added(base), theirs: priorityTaskA(base) }),
            ).toEqual({ kind: "merged", text: edits(added, priorityTaskA)(base) });
        });
    });

    describe("a text over several lines", () => {
        const base = replaced(
            '      <bpmn:task id="Task_C" name="Ship" />\n',
            '      <bpmn:scriptTask id="Task_C" name="Ship" scriptFormat="groovy">\n        <bpmn:script>def a = 1\ndef b = 2\ndef c = 3\nreturn a + b + c</bpmn:script>\n      </bpmn:scriptTask>\n',
        )(BASE);
        const renameC = replaced('name="Ship"', 'name="Ship [L]"');
        const resultC = replaced(
            'scriptFormat="groovy"',
            'scriptFormat="groovy" camunda:resultVariable="sum"',
        );
        const lineB = replaced("def b = 2", "def b = 20");
        const lineC = replaced("def c = 3", "def c = 30");
        const lineAdded = replaced("def a = 1\n", "def a = 1\ndef z = 0\n");
        const lineReturn = replaced("c</bpmn:script>", "c * 2</bpmn:script>");
        const addedBeforeReturn = replaced("def c = 3\n", "def c = 3\ndef z = 0\n");
        const mergeOf = (ours: Edit, theirs: Edit) =>
            elementKeyedMerge({ base, ours: ours(base), theirs: theirs(base) });

        it.each<[string, Edit, Edit]>([
            ["two lines changed", edits(renameC, lineB), edits(resultC, lineC)],
            [
                "a line added against a line changed",
                edits(renameC, lineAdded),
                edits(resultC, lineC),
            ],
            [
                "a line changed against the same line changed otherwise",
                edits(renameC, lineB),
                edits(resultC, replaced("def b = 2", "def b = 21")),
            ],
            [
                "its closing line against another line",
                edits(renameC, lineReturn),
                edits(resultC, lineB),
            ],
            [
                "a line added before its closing line against another line",
                edits(renameC, addedBeforeReturn),
                edits(resultC, lineB),
            ],
            [
                "two lines each, one of them alike",
                edits(renameC, lineB, lineReturn),
                edits(resultC, lineB, replaced("c</bpmn:script>", "c * 3</bpmn:script>")),
            ],
        ])(
            "refuses a script both sides changed differently beside both start tags: %s",
            (_name, ours, theirs) => {
                expect(mergeOf(ours, theirs)).toEqual({
                    kind: "conflict",
                    reason: "sameProperty",
                    elementIds: ["Task_C"],
                });
            },
        );

        it("refuses a script both sides changed differently beside a documentation neither changed", () => {
            const documented = replaced(
                'scriptFormat="groovy">\n',
                'scriptFormat="groovy">\n        <bpmn:documentation>first\nsecond</bpmn:documentation>\n',
            )(base);
            expect(
                elementKeyedMerge({
                    base: documented,
                    ours: edits(renameC, lineB)(documented),
                    theirs: edits(resultC, lineC)(documented),
                }),
            ).toEqual({ kind: "conflict", reason: "sameProperty", elementIds: ["Task_C"] });
        });

        it.each<[string, Edit, Edit, Edit]>([
            [
                "both changed it alike",
                edits(renameC, lineB),
                edits(resultC, lineB),
                edits(resultC, renameC, lineB),
            ],
            [
                "only our side changed it",
                edits(renameC, lineB),
                resultC,
                edits(resultC, renameC, lineB),
            ],
            [
                "only the peer changed it",
                renameC,
                edits(resultC, lineB),
                edits(resultC, renameC, lineB),
            ],
            [
                "the peer's change holds ours",
                edits(renameC, lineB),
                edits(resultC, lineB, lineReturn),
                edits(resultC, renameC, lineB, lineReturn),
            ],
        ])("keeps a script beside both start tags where %s", (_name, ours, theirs, expected) => {
            expect(mergeOf(ours, theirs)).toEqual({ kind: "merged", text: expected(base) });
        });

        describe("a parameter's text", () => {
            const base = replaced(
                "      <bpmn:incoming>Flow_1</bpmn:incoming>\n      <bpmn:outgoing>Flow_2",
                '      <bpmn:extensionElements>\n        <camunda:inputOutput>\n          <camunda:inputParameter name="x">one\ntwo</camunda:inputParameter>\n        </camunda:inputOutput>\n      </bpmn:extensionElements>\n      <bpmn:incoming>Flow_1</bpmn:incoming>\n      <bpmn:outgoing>Flow_2',
            )(BASE);
            const changedText = replaced("two</camunda", "three</camunda");

            it.each<[string, Edit]>([
                [
                    "a change after it",
                    replaced("      <bpmn:outgoing>Flow_2</bpmn:outgoing>\n", ""),
                ],
                [
                    "a parameter added before it",
                    replaced(
                        '          <camunda:inputParameter name="x">',
                        '          <camunda:inputParameter name="w">0</camunda:inputParameter>\n          <camunda:inputParameter name="x">',
                    ),
                ],
            ])("keeps it, changed on one side, beside the other side's %s", (_name, peerEdit) => {
                expect(
                    elementKeyedMerge({
                        base,
                        ours: edits(renameTaskA, changedText)(base),
                        theirs: edits(priorityTaskA, peerEdit)(base),
                    }),
                ).toEqual({
                    kind: "merged",
                    text: edits(priorityTaskA, renameTaskA, changedText, peerEdit)(base),
                });
            });
        });
    });

    describe("comments and CDATA sections", () => {
        // A script and a comment that hold text like tags, as hand-written Camunda 7 models and agents leave them.
        const base = edits(
            replaced(
                '      <bpmn:task id="Task_C" name="Ship" />\n',
                [
                    '      <bpmn:task id="Task_C" name="Ship">',
                    "        <bpmn:extensionElements>",
                    "          <camunda:inputOutput>",
                    '            <camunda:inputParameter name="in">',
                    '              <camunda:script scriptFormat="groovy"><![CDATA[if (a < b) {',
                    '  out = "<bpmn:task id=\\"Task_A\\">";',
                    "}",
                    "]]></camunda:script>",
                    "            </camunda:inputParameter>",
                    "          </camunda:inputOutput>",
                    "        </bpmn:extensionElements>",
                    "      </bpmn:task>\n",
                ].join("\n"),
            ),
            replaced(
                '    <bpmn:sequenceFlow id="Flow_1"',
                '    <!-- was <bpmn:task id="Task_B" name="Pack">\n    </bpmn:subProcess> -->\n    <bpmn:sequenceFlow id="Flow_1"',
            ),
        )(BASE);
        const mergeOf = (ours: Edit, theirs: Edit) =>
            elementKeyedMerge({ base, ours: ours(base), theirs: theirs(base) });
        const renameC = replaced('name="Ship"', 'name="Ship [L]"');
        const asyncC = replaced('name="Ship"', 'name="Ship" camunda:asyncBefore="true"');
        // Changes of a section that keep its length, so its masked lines alike.
        const scriptC = replaced("a < b", "a > b");
        const processAttribute = replaced('isExecutable="true"', 'isExecutable="false"');
        const comment = replaced("<!-- was", "<!-- WAS");
        const removeComment = replaced(/ {4}<!-- was[^]*?-->\n/, "");
        const movedComment =
            (before: string): Edit =>
            (text) => {
                const block = / {4}<!-- was[^]*?-->\n/.exec(text)![0];
                return text.replace(block, "").replace(before, `${block}${before}`);
            };
        const taskInProcess = replaced(
            "  </bpmn:process>",
            '    <bpmn:task id="Task_P" />\n  </bpmn:process>',
        );

        it.each<[string, Edit, Edit, Edit]>([
            [
                "keeps a rename and an attribute of a task beside them",
                renameTaskA,
                priorityTaskA,
                edits(renameTaskA, priorityTaskA),
            ],
            [
                "keeps a rename and an attribute of the task whose script is in CDATA",
                renameC,
                asyncC,
                edits(asyncC, renameC),
            ],
            [
                "keeps a script in CDATA one side changed beside the other's rename elsewhere",
                edits(renameTaskA, scriptC),
                priorityTaskA,
                edits(renameTaskA, priorityTaskA, scriptC),
            ],
            [
                "keeps both sides' changes of the element that holds the comment beside it",
                edits(renameTaskA, processAttribute),
                edits(priorityTaskA, taskInProcess),
                edits(renameTaskA, priorityTaskA, processAttribute, taskInProcess),
            ],
            [
                "keeps a comment one side changed beside the other's rename elsewhere",
                edits(renameTaskA, comment),
                priorityTaskA,
                edits(renameTaskA, priorityTaskA, comment),
            ],
        ])("%s", (_name, ours, theirs, expected) => {
            expect(mergeOf(ours, theirs)).toEqual({ kind: "merged", text: expected(base) });
        });

        it.each<[string, Edit, Edit, string]>([
            ["a rename against the script in CDATA", renameC, scriptC, "Task_C"],
            ["the script in CDATA against an attribute", scriptC, asyncC, "Task_C"],
            [
                "the comment against another change of its element",
                comment,
                taskInProcess,
                "Process_1",
            ],
            [
                "another change of its element against the comment",
                processAttribute,
                comment,
                "Process_1",
            ],
            [
                "a comment one side added to an element the other changed",
                replaced("  </bpmn:process>", "    <!-- new -->\n  </bpmn:process>"),
                processAttribute,
                "Process_1",
            ],
            [
                "a comment both sides moved, to different places",
                movedComment('    <bpmn:laneSet id="LaneSet_1"'),
                movedComment("  </bpmn:process>"),
                "Process_1",
            ],
            [
                "a comment both sides removed, each beside another change of its element",
                edits(removeComment, processAttribute),
                edits(removeComment, taskInProcess),
                "Process_1",
            ],
        ])("refuses, in the element both changed, %s", (_name, ours, theirs, elementId) => {
            expect(mergeOf(ours, theirs)).toEqual({
                kind: "conflict",
                reason: "sameLines",
                elementIds: [elementId],
            });
        });

        it("refuses a blank line one side removed from a script in CDATA against a rename", () => {
            const blank = replaced("  out = ", "\n  out = ")(base);

            expect(
                elementKeyedMerge({
                    base: blank,
                    ours: replaced("{\n\n", "{\n")(blank),
                    theirs: renameC(blank),
                }),
            ).toEqual({ kind: "conflict", reason: "sameLines", elementIds: ["Task_C"] });
        });

        it("reads no tree where each side changed one line of a comment that runs from a task's line into its parent", () => {
            const split = replaced(
                '<bpmn:task id="Task_B" name="Pack" />',
                '<bpmn:task id="Task_B" name="Pack" /> <!-- retry 3 times\n        then escalate -->',
            )(BASE);

            expect(
                elementKeyedMerge({
                    base: split,
                    ours: edits(replaced("retry 3", "retry 5"), renameTaskA)(split),
                    theirs: edits(replaced("then escalate", "then cancel"), priorityTaskA)(split),
                }),
            ).toEqual({ kind: "conflict", reason: "unreadable", elementIds: [] });
        });

        it("refuses a text in which each side changed another line around a CDATA section", () => {
            const documented = replaced(
                '<bpmn:task id="Task_B" name="Pack" />',
                '<bpmn:task id="Task_B" name="Pack">\n        <bpmn:documentation>intro\n<![CDATA[a\n<b>\n]]>\nend</bpmn:documentation>\n      </bpmn:task>',
            )(BASE);

            expect(
                elementKeyedMerge({
                    base: documented,
                    ours: replaced("intro", "intro [L]")(documented),
                    theirs: replaced("end</", "end [P]</")(documented),
                }),
            ).toEqual({ kind: "conflict", reason: "sameProperty", elementIds: ["Task_B"] });
        });

        it("reads a drawing's bounds outside a comment that holds bounds", () => {
            const drawn = replaced(
                '      <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A">\n',
                '      <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A">\n        <!-- <dc:Bounds x="0" y="0" width="100" height="80" /> -->\n',
            )(BASE);
            const moved = (y: number) =>
                replaced(
                    '<dc:Bounds x="240" y="80" width="100" height="80" />',
                    `<dc:Bounds x="240" y="${y}" width="100" height="80" />`,
                )(drawn);

            expect(elementKeyedMerge({ base: drawn, ours: moved(90), theirs: moved(100) })).toEqual(
                {
                    kind: "conflict",
                    reason: "sameProperty",
                    elementIds: ["Task_A_di"],
                },
            );
        });
    });

    it("refuses a rename against a move of an event whose label is not below it", () => {
        const base = replaced(
            '<dc:Bounds x="146" y="145" width="48" height="14" />',
            '<dc:Bounds x="146" y="80" width="48" height="14" />',
        )(BASE);
        const ours = edits(
            replaced('name="Order in"', 'name="Order received"'),
            replaced('x="146" y="80" width="48"', 'x="134" y="80" width="72"'),
        )(base);
        const theirs = edits(
            replaced('<dc:Bounds x="152" y="102"', '<dc:Bounds x="182" y="182"'),
            replaced('x="146" y="80" width="48"', 'x="176" y="160" width="48"'),
        )(base);

        expect(elementKeyedMerge({ base, ours, theirs })).toEqual({
            kind: "conflict",
            reason: "sameProperty",
            elementIds: ["Start_1_di"],
        });
    });
});
