import { describe, expect, it } from "vitest";

import { editUnitsOf } from "./editUnits";

type Edit = (text: string) => string;

const shape = (element: string, x: number, y = 100, size = 'width="100" height="80"') =>
    `      <bpmndi:BPMNShape id="${element}_di" bpmnElement="${element}">
        <dc:Bounds x="${x}" y="${y}" ${size} />
      </bpmndi:BPMNShape>
`;
const edge = (flow: string, from: number, to: number, y = 140) =>
    `      <bpmndi:BPMNEdge id="${flow}_di" bpmnElement="${flow}">
        <di:waypoint x="${from}" y="${y}" />
        <di:waypoint x="${to}" y="${y}" />
      </bpmndi:BPMNEdge>
`;

const BASE = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions id="Definitions_1">
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Pool_1" name="Orders" processRef="Process_1" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:laneSet id="LaneSet_1">
      <bpmn:lane id="Lane_1" name="Sales">
        <bpmn:flowNodeRef>Task_A</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_B</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Sub_1</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:task id="Task_A" name="Check">
      <bpmn:outgoing>Flow_1</bpmn:outgoing>
    </bpmn:task>
    <bpmn:task id="Task_B" name="Pack">
      <bpmn:incoming>Flow_1</bpmn:incoming>
    </bpmn:task>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_A" targetRef="Task_B" />
    <bpmn:subProcess id="Sub_1" name="Ship">
      <bpmn:startEvent id="Start_1" name="In">
        <bpmn:timerEventDefinition id="Timer_1" />
      </bpmn:startEvent>
      <bpmn:task id="Task_C" name="Bill" />
    </bpmn:subProcess>
  </bpmn:process>
  <bpmn:message id="Message_1" name="paid" />
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Collaboration_1">
${shape("Pool_1", 100, 50, 'width="900" height="300"')}${shape("Lane_1", 130, 50, 'width="870" height="300"')}${shape("Task_A", 200)}${shape("Task_B", 400)}${shape("Sub_1", 600, 80, 'width="350" height="200"')}${shape("Start_1", 620, 120, 'width="36" height="36"')}${shape("Task_C", 700)}${edge("Flow_1", 300, 400)}    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const edits =
    (...all: Edit[]): Edit =>
    (text) =>
        all.reduce((edited, edit) => edit(edited), text);
const replaced =
    (from: string, to: string): Edit =>
    (text) => {
        if (!text.includes(from)) throw new Error(`The text holds no ${from}`);
        return text.replace(from, () => to);
    };
const before = (anchor: string, added: string) => replaced(anchor, added + anchor);

const renameA = replaced('name="Check"', 'name="Check order"');
const renameB = replaced('name="Pack"', 'name="Pack order"');
const renameC = replaced('name="Bill"', 'name="Bill order"');
const appendToA = edits(
    replaced(
        "<bpmn:outgoing>Flow_1</bpmn:outgoing>\n",
        "<bpmn:outgoing>Flow_1</bpmn:outgoing>\n      <bpmn:outgoing>Flow_2</bpmn:outgoing>\n",
    ),
    before(
        '    <bpmn:subProcess id="Sub_1"',
        '    <bpmn:task id="Task_D">\n      <bpmn:incoming>Flow_2</bpmn:incoming>\n    </bpmn:task>\n    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_A" targetRef="Task_D" />\n',
    ),
    before("    </bpmndi:BPMNPlane>", shape("Task_D", 200, 230) + edge("Flow_2", 300, 400, 180)),
);
const deleteB = edits(
    replaced("      <bpmn:outgoing>Flow_1</bpmn:outgoing>\n", ""),
    replaced(
        '    <bpmn:task id="Task_B" name="Pack">\n      <bpmn:incoming>Flow_1</bpmn:incoming>\n    </bpmn:task>\n    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_A" targetRef="Task_B" />\n',
        "",
    ),
    replaced("        <bpmn:flowNodeRef>Task_B</bpmn:flowNodeRef>\n", ""),
    replaced(shape("Task_B", 400), ""),
    replaced(edge("Flow_1", 300, 400), ""),
);
const moveB = edits(
    replaced(shape("Task_B", 400), shape("Task_B", 400, 130)),
    replaced(
        edge("Flow_1", 300, 400),
        edge("Flow_1", 300, 400).replace('x="400" y="140"', 'x="400" y="170"'),
    ),
);
const moveC = (dx: number) => replaced(shape("Task_C", 700), shape("Task_C", 700 + dx));

function unitsOf(ours: Edit, theirs: Edit = (text) => text) {
    const edit = editUnitsOf({ base: BASE, ours: ours(BASE), theirs: theirs(BASE) });
    const idsOf = (units: readonly { elementIds: ReadonlySet<string> }[]) =>
        units
            .map(({ elementIds }) => [...elementIds].sort())
            .sort((a, b) => a.join().localeCompare(b.join()));
    return edit && { edit, units: idsOf(edit.units), suspects: idsOf(edit.suspects) };
}

describe("editUnitsOf", () => {
    it.each<[string, Edit, string[][]]>([
        ["renames of two elements", edits(renameA, renameC), [["Task_A"], ["Task_C"]]],
        [
            "renames of a flow's both ends, which leave the flow as it was",
            edits(renameA, renameB),
            [["Task_A"], ["Task_B"]],
        ],
        [
            "an appended element with its flow and its source",
            edits(appendToA, renameC),
            [["Flow_2", "Task_A", "Task_D"], ["Task_C"]],
        ],
        [
            "a deleted element with its flow, the flow's other end and its lane",
            edits(deleteB, renameC),
            [["Flow_1", "Lane_1", "Task_A", "Task_B"], ["Task_C"]],
        ],
        [
            "a moved element with its flow's route",
            edits(moveB, renameC),
            [["Flow_1", "Task_B"], ["Task_C"]],
        ],
        [
            "two shapes moved as far as each other",
            edits(
                replaced(shape("Task_A", 200), shape("Task_A", 200, 130)),
                replaced(shape("Task_C", 700), shape("Task_C", 700, 130)),
                renameB,
            ),
            [["Task_A", "Task_C"], ["Task_B"]],
        ],
        [
            "a sub-process that grew with what moved in it",
            edits(moveC(60), replaced('width="350"', 'width="410"'), renameA),
            [["Sub_1", "Task_C"], ["Task_A"]],
        ],
        [
            "a sub-process renamed apart from what was renamed in it",
            edits(replaced('name="Ship"', 'name="Send"'), renameC),
            [["Sub_1"], ["Task_C"]],
        ],
        [
            "a pool and a lane that grew with what moved in their process",
            edits(
                replaced('width="900"', 'width="960"'),
                replaced('width="870"', 'width="930"'),
                moveC(40),
                renameA,
            ),
            [["Lane_1", "Pool_1", "Task_C"], ["Task_A"]],
        ],
        [
            "an added message with the event definition that names it, for its event",
            edits(
                replaced(
                    '<bpmn:timerEventDefinition id="Timer_1" />',
                    '<bpmn:messageEventDefinition id="Definition_1" messageRef="Message_2" />',
                ),
                before('  <bpmn:message id="Message_1"', '  <bpmn:message id="Message_2" />\n'),
                renameA,
            ),
            [["Message_2", "Start_1"], ["Task_A"]],
        ],
        [
            "an element whose id changed with the one it was",
            edits(
                replaced('<bpmn:task id="Task_C"', '<bpmn:task id="Task_X"'),
                replaced('bpmnElement="Task_C"', 'bpmnElement="Task_X"'),
                renameA,
            ),
            [["Task_A"], ["Task_C", "Task_X"]],
        ],
    ])("keeps together %s", (_name, ours, expected) => {
        expect(unitsOf(ours)?.units).toEqual(expected);
    });

    it("writes the base with one unit alone as that edit alone wrote it", () => {
        for (const [one, other] of [
            [appendToA, renameC],
            [deleteB, renameC],
            [moveB, renameC],
            [renameC, moveB],
        ]) {
            const { edit } = unitsOf(edits(one, other))!;
            const texts = edit.units.map((unit) => edit.textWith([unit]));

            expect(new Set(texts)).toEqual(new Set([one(BASE), other(BASE)]));
            expect(edit.textWith(edit.units)).toBe(edits(one, other)(BASE));
            expect(edit.textWith([])).toBe(BASE);
        }
    });

    it("leaves a comment the page's export dropped to no unit, and in every text", () => {
        const comment = "    <!-- agent: keep Task_A first -->\n";
        const base = before('    <bpmn:task id="Task_A"', comment)(BASE);
        const edit = editUnitsOf({ base, ours: edits(renameA, renameC)(BASE), theirs: base })!;

        expect(edit.units).toHaveLength(2);
        expect(edit.textWith(edit.units)).toBe(edits(renameA, renameC)(base));
    });

    it("takes a blank line added to a script beside a comment for an edit", () => {
        const scripted = (script: string, comment = "") =>
            replaced(
                '<bpmn:task id="Task_C" name="Bill" />\n',
                `<bpmn:scriptTask id="Task_C">\n${comment}        <bpmn:script>a\n${script}b</bpmn:script>\n      </bpmn:scriptTask>\n`,
            )(BASE);
        const base = scripted("", "        <!-- agent -->\n");
        const edit = editUnitsOf({ base, ours: renameA(scripted("\n")), theirs: base })!;

        expect(edit.units.map(({ elementIds }) => [...elementIds])).toEqual([
            ["Task_A"],
            ["Task_C"],
        ]);
    });

    it.each<[string, Edit, string[][]]>([
        ["changed one of its elements", renameA, [["Flow_1", "Lane_1", "Task_A", "Task_B"]]],
        [
            "changed what an element names",
            replaced('sourceRef="Task_A"', 'sourceRef="Task_A" name="yes"'),
            [["Flow_1", "Lane_1", "Task_A", "Task_B"]],
        ],
        [
            "changed the container an element lies in, which its lane names",
            replaced('name="Ship"', 'name="Send"'),
            [["Flow_1", "Lane_1", "Task_A", "Task_B"], ["Task_C"]],
        ],
        [
            "names an element of it",
            before(
                '  <bpmn:message id="Message_1"',
                '  <bpmn:textAnnotation id="Note_1" about="Task_C" />\n',
            ),
            [["Task_C"]],
        ],
        ["touched none of it", replaced('name="paid"', 'name="settled"'), []],
    ])("suspects a unit where the document %s", (_name, theirs, expected) => {
        expect(unitsOf(edits(deleteB, renameC), theirs)?.suspects).toEqual(expected);
    });

    it.each<[string, Edit]>([
        ["one unit alone", appendToA],
        [
            "a change of the definitions",
            edits(
                renameA,
                renameC,
                replaced('id="Definitions_1"', 'id="Definitions_1" exporter="x"'),
            ),
        ],
        [
            "a plane that draws another element",
            edits(
                renameA,
                renameC,
                replaced('bpmnElement="Collaboration_1"', 'bpmnElement="Process_1"'),
            ),
        ],
        ["a text that holds an id twice", edits(renameA, replaced('id="Task_C"', 'id="Task_A"'))],
    ])("takes nothing apart for %s", (_name, ours) => {
        expect(unitsOf(ours)).toBeUndefined();
    });
});
