import { describe, expect, it } from "vitest";

import { lineOwnership } from "./bpmnElementBlocks";
import { bpmnNodeOwnerId } from "./bpmnNodeOwner";
import { childIdOf, elementNodeTree, ROOT_NODE } from "./elementNodes";

/** The element each line belongs to as the element merge's tree reads it, or `"unreadable"`. */
function treeOwners(text: string): readonly (string | undefined)[] | "unreadable" {
    const tree = elementNodeTree(text);
    if (!tree) return "unreadable";
    const owners: (string | undefined)[] = [];
    // A DI node answers to the element it draws, as the gate reads it (`bpmnNodeOwnerId`).
    const elementOf = (key: string) => {
        const opening = tree.nodes.get(key)?.[0] ?? "";
        return key === ROOT_NODE || DEFINITIONS_TAG.test(opening)
            ? undefined
            : bpmnNodeOwnerId(opening);
    };
    const walk = (key: string) => {
        for (const line of tree.nodes.get(key)!) {
            const child = childIdOf(line);
            if (child === undefined) owners.push(elementOf(key));
            else walk(child);
        }
    };
    walk(ROOT_NODE);
    return owners;
}

const DEFINITIONS_TAG = /^\s*<([\w.-]+:)?definitions[\s>]/;

const gateOwners = (text: string) => lineOwnership(text).owners;

const DEFINITIONS =
    '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_1">';

const text = (...lines: string[]) => [DEFINITIONS, ...lines, "</bpmn:definitions>"].join("\n");

const _ = undefined;

type Owners = (string | undefined)[];

/**
 * Which element owns each line, as the gate's element rule (`lineOwnership`)
 * and the element merge's tree (`elementNodeTree`) read it, on one table: the
 * two agree on every text the tree reads, but where the tree reads coarser,
 * as main did, and the gate judges each element it does not key.
 */
const ROWS: [string, string, Owners, "reads" | "unreadable" | { coarser: Owners }][] = [
    [
        "an element owns its lines and its id-less children's",
        text(
            '  <bpmn:process id="P">',
            '    <bpmn:task id="A">',
            "      <bpmn:documentation>doc</bpmn:documentation>",
            "    </bpmn:task>",
            "  </bpmn:process>",
        ),
        [_, "P", "A", "A", "A", "P", _],
        "reads",
    ],
    [
        "a DI node belongs to the element it draws",
        text(
            '  <bpmndi:BPMNDiagram id="D">',
            '    <bpmndi:BPMNPlane id="Plane" bpmnElement="P">',
            '      <bpmndi:BPMNShape id="A_di" bpmnElement="A">',
            '        <dc:Bounds x="1" y="2" width="3" height="4" />',
            "      </bpmndi:BPMNShape>",
            '      <bpmndi:BPMNEdge id="F_di" bpmnElement="F">',
            '        <di:waypoint x="1" y="2" />',
            "      </bpmndi:BPMNEdge>",
            "    </bpmndi:BPMNPlane>",
            "  </bpmndi:BPMNDiagram>",
        ),
        [_, "D", "P", "A", "A", "A", "F", "F", "F", "P", "D", _],
        "reads",
    ],
    [
        "a comment over lines with tags in it is text of the element it stands in",
        text(
            '  <bpmn:process id="P">',
            '    <!-- <bpmn:task id="X">',
            "    </bpmn:process> -->",
            '    <bpmn:task id="A" />',
            "  </bpmn:process>",
        ),
        [_, "P", "P", "P", "A", "P", _],
        "reads",
    ],
    [
        "a CDATA script with lines like tags is text of its element",
        text(
            '  <bpmn:process id="P">',
            '    <bpmn:scriptTask id="S">',
            "      <bpmn:script><![CDATA[out = '<x>'",
            "</y>",
            "]]></bpmn:script>",
            "    </bpmn:scriptTask>",
            '    <bpmn:task id="A" />',
            "  </bpmn:process>",
        ),
        [_, "P", "S", "S", "S", "S", "S", "A", "P", _],
        "reads",
    ],
    [
        "a processing instruction holding a tag opens nothing",
        text(
            '  <bpmn:process id="P">',
            '    <?note <bpmn:task id="X"> ?>',
            '    <bpmn:task id="A" />',
            "  </bpmn:process>",
        ),
        [_, "P", "P", "A", "P", _],
        "reads",
    ],
    [
        "two elements on a line belong to the one that opens it",
        text(
            '  <bpmn:process id="P">',
            '    <bpmn:task id="A" /><bpmn:task id="B" />',
            "  </bpmn:process>",
        ),
        [_, "P", "A", "P", _],
        "reads",
    ],
    [
        "a close with nothing open leaves the top open",
        text(
            '  <bpmn:process id="P">',
            "  </bpmn:process>",
            "  </bpmn:collaboration>",
            '  <bpmn:task id="A" />',
        ),
        [_, "P", "P", _, "A", _],
        "unreadable",
    ],
    [
        "a start tag over lines opens its element on the line it starts on",
        text(
            '  <bpmn:process id="P">',
            '    <bpmn:task id="A"',
            '      name="x">',
            "    </bpmn:task>",
            "  </bpmn:process>",
        ),
        [_, "P", "A", "A", "A", "P", _],
        "unreadable",
    ],
    [
        "a start tag with a quoted value over lines opens its element on the line it starts on",
        text(
            '  <bpmn:process id="P">',
            '    <bpmn:task id="A" name="a',
            '      b" />',
            '    <bpmn:task id="B" />',
            "  </bpmn:process>",
        ),
        [_, "P", "A", "A", "B", "P", _],
        { coarser: [_, "P", "P", "P", "B", "P", _] },
    ],
];

ROWS.push(
    [
        "a self-closing tag over lines is one line of its element with the next",
        text(
            '  <bpmn:process id="P">',
            '    <bpmn:task id="A"',
            '      name="x" />',
            '    <bpmn:task id="B" />',
            "  </bpmn:process>",
        ),
        [_, "P", "A", "A", "B", "P", _],
        { coarser: [_, "P", "P", "P", "B", "P", _] },
    ],
    [
        "a DI node without an id belongs to the element it draws",
        text(
            '  <bpmndi:BPMNDiagram id="D">',
            '    <bpmndi:BPMNPlane id="Plane" bpmnElement="P">',
            '      <bpmndi:BPMNShape bpmnElement="A">',
            '        <dc:Bounds x="1" y="2" width="3" height="4" />',
            "      </bpmndi:BPMNShape>",
            "    </bpmndi:BPMNPlane>",
            "  </bpmndi:BPMNDiagram>",
        ),
        [_, "D", "P", "A", "A", "A", "P", "D", _],
        { coarser: [_, "D", "P", "P", "P", "P", "P", "D", _] },
    ],
);

ROWS.push([
    "a line that opens two elements keeps the second's lines with the first",
    text(
        '  <bpmn:process id="P">',
        '    <bpmn:task id="A"><bpmn:extensionElements>',
        "    </bpmn:extensionElements>",
        "    </bpmn:task>",
        '    <bpmn:task id="B" />',
        "  </bpmn:process>",
    ),
    [_, "P", "A", "A", "A", "B", "P", _],
    "unreadable",
]);

ROWS.push(
    [
        "a comment the parser closes at once hides none of the elements after it",
        text(
            '  <bpmn:process id="P">',
            '    <bpmn:task id="T0" /><!--->',
            '    <bpmn:serviceTask id="A" name="Twin" />',
            '    <bpmn:serviceTask id="B" name="Twin">',
            "      <bpmn:documentation>d</bpmn:documentation>",
            "    </bpmn:serviceTask>",
            "  </bpmn:process>",
        ),
        [_, "P", "T0", "A", "B", "B", "B", "P", _],
        "reads",
    ],
    [
        "a comment opener in a quoted value opens nothing, and the tree reads no such text",
        text(
            '  <bpmn:process id="P">',
            '    <bpmn:task id="T0" name="a <!-- b" />',
            '    <bpmn:serviceTask id="A" name="Twin" />',
            '    <bpmn:serviceTask id="B" name="Twin" />',
            "  </bpmn:process>",
        ),
        [_, "P", "T0", "A", "B", "P", _],
        "unreadable",
    ],
);

describe("which element owns a line, as the gate and the element merge read it", () => {
    it.each(ROWS)("%s", (_rule, source, owners, tree) => {
        expect(gateOwners(source)).toEqual(owners);
        expect(gateOwners(source.replaceAll("\n", "\r\n"))).toEqual(owners);
        const expected = typeof tree === "object" ? tree.coarser : tree === "reads" ? owners : tree;
        expect(treeOwners(source)).toEqual(expected);
    });
});
