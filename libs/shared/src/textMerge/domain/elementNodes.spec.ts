import { describe, expect, it } from "vitest";

import { childLine, elementNodeTree, ROOT_NODE, subtreeLines, textRanges } from "./elementNodes";

const TEXT = `<bpmn:definitions id="Definitions_1">
  <bpmn:process id="Process_1">
    <bpmn:laneSet>
      <bpmn:lane id="Lane_1" name="Sales">
        <bpmn:flowNodeRef>Task_A</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:task id="Task_A" name="Check" />
    <bpmn:subProcess id="Sub_1">
      <bpmn:task id="Task_B" name="Pack" />
    </bpmn:subProcess>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A">
        <dc:Bounds x="240" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

describe("elementNodeTree", () => {
    it("reads each node with an id as its own lines, a child with an id as one placeholder", () => {
        const tree = elementNodeTree(TEXT)!;
        const node = (id: string) => tree.nodes.get(id)?.map((line) => line.trim());

        expect(node("Sub_1")).toEqual([
            '<bpmn:subProcess id="Sub_1">',
            childLine("Task_B"),
            "</bpmn:subProcess>",
        ]);
        expect(node("Lane_1")).toEqual([
            '<bpmn:lane id="Lane_1" name="Sales">',
            "<bpmn:flowNodeRef>Task_A</bpmn:flowNodeRef>",
            "</bpmn:lane>",
        ]);
        expect(node("Process_1")).toContain("<bpmn:laneSet>");
        expect(node(ROOT_NODE)).toHaveLength(1);
    });

    it("keeps a blank line and a line that starts with text as lines of their owner", () => {
        const text = TEXT.replace(
            '      <bpmn:task id="Task_B" name="Pack" />\n',
            '      <bpmn:task id="Task_B" name="Pack" />\n\n      text <bpmn:task id="Task_X" />\n',
        );
        const tree = elementNodeTree(text)!;

        expect(tree.nodes.get("Sub_1")?.map((line) => line.trim())).toEqual([
            '<bpmn:subProcess id="Sub_1">',
            childLine("Task_B"),
            "",
            'text <bpmn:task id="Task_X" />',
            "</bpmn:subProcess>",
        ]);
        expect(tree.nodes.has("Task_X")).toBe(false);
    });

    it("names the element each shape or edge draws", () => {
        expect(elementNodeTree(TEXT)!.drawn).toEqual(new Map([["Task_A_di", "Task_A"]]));
    });

    it("puts the text back together from the tree", () => {
        const tree = elementNodeTree(TEXT)!;

        expect(subtreeLines(tree.nodes, ROOT_NODE)?.join("\n")).toBe(TEXT);
        expect(subtreeLines(tree.nodes, "Sub_1")?.map((line) => line.trim())).toEqual([
            '<bpmn:subProcess id="Sub_1">',
            '<bpmn:task id="Task_B" name="Pack" />',
            "</bpmn:subProcess>",
        ]);
    });

    it("gives no text where a child is missing or placed twice", () => {
        const tree = elementNodeTree(TEXT)!;
        const nodes = new Map(tree.nodes);
        nodes.delete("Task_B");
        const twice = new Map(tree.nodes);
        twice.set("Process_1", [...tree.nodes.get("Process_1")!, childLine("Task_A")]);

        expect(subtreeLines(nodes, ROOT_NODE)).toBeUndefined();
        expect(subtreeLines(twice, ROOT_NODE)).toBeUndefined();
    });

    describe("a text with comments and CDATA sections", () => {
        const COMMENT =
            '    <!-- was <bpmn:task id="Task_B" name="Pack">\n    <bpmn:subProcess id="Sub_Old"> -->\n';
        const SCRIPT = [
            '      <bpmn:task id="Task_B" name="Pack">',
            "        <bpmn:extensionElements>",
            '          <camunda:script scriptFormat="groovy"><![CDATA[if (a < b) {',
            '  out = "<bpmn:task id=\\"Task_A\\">";',
            "}",
            "]]></camunda:script>",
            "",
            "        </bpmn:extensionElements>",
            "      </bpmn:task>",
        ].join("\n");
        const text = TEXT.replace("    <bpmn:task id=", `${COMMENT}    <bpmn:task id=`).replace(
            '      <bpmn:task id="Task_B" name="Pack" />',
            SCRIPT,
        );

        it("reads the elements around them and not the tags inside them", () => {
            const tree = elementNodeTree(text)!;

            expect([...tree.nodes.keys()]).toEqual([...elementNodeTree(TEXT)!.nodes.keys()]);
            expect(tree.nodes.get("Task_B")).toEqual(SCRIPT.split("\n"));
            expect(tree.nodes.get("Process_1")).toContain(
                '    <!-- was <bpmn:task id="Task_B" name="Pack">',
            );
            expect(subtreeLines(tree.nodes, ROOT_NODE)?.join("\n")).toBe(text);
        });

        it("gives the lines it read, with the sections masked, of the nodes that hold one", () => {
            const tree = elementNodeTree(text)!;
            const masked = (line: string) => line.replace(/[^\n]/g, "\u0001");

            expect([...tree.masked.keys()]).toEqual(["Process_1", "Task_B"]);
            expect(tree.masked.get("Task_B")).toEqual([
                '      <bpmn:task id="Task_B" name="Pack">',
                "        <bpmn:extensionElements>",
                `          <camunda:script scriptFormat="groovy">${masked("<![CDATA[if (a < b) {")}`,
                masked('  out = "<bpmn:task id=\\"Task_A\\">";'),
                masked("}"),
                `${masked("]]>")}</camunda:script>`,
                "",
                "        </bpmn:extensionElements>",
                "      </bpmn:task>",
            ]);
            const process = tree.nodes.get("Process_1")!;
            const at = process.indexOf('    <!-- was <bpmn:task id="Task_B" name="Pack">');
            expect(tree.masked.get("Process_1")?.slice(at, at + 2)).toEqual([
                `    ${masked('<!-- was <bpmn:task id="Task_B" name="Pack">')}`,
                masked('    <bpmn:subProcess id="Sub_Old"> -->'),
            ]);
            expect(elementNodeTree(TEXT)!.masked.size).toBe(0);
        });

        it("masks a blank line inside a section", () => {
            const tree = elementNodeTree(
                TEXT.replace(
                    '<bpmn:task id="Task_B" name="Pack" />',
                    '<bpmn:task id="Task_B" name="Pack"><![CDATA[a\n\nb]]></bpmn:task>',
                ),
            )!;

            expect(tree.masked.get("Task_B")).toEqual([
                `      <bpmn:task id="Task_B" name="Pack">${"\u0001".repeat(10)}`,
                "\u0001",
                "\u0001\u0001\u0001\u0001</bpmn:task>",
            ]);
        });

        it("reads an element after a section on its line as a line of the section", () => {
            const tree = elementNodeTree(
                TEXT.replace(
                    '    <bpmn:task id="Task_A" name="Check" />',
                    '    <!-- c --><bpmn:task id="Task_A" name="Check" />',
                ),
            )!;

            expect(tree.nodes.has("Task_A")).toBe(false);
            expect(tree.masked.get("Process_1")).toContain(
                '    \u0001\u0001\u0001\u0001\u0001\u0001\u0001\u0001\u0001\u0001<bpmn:task id="Task_A" name="Check" />',
            );
        });

        it("reads a comment before the document's element as a line of the text's top", () => {
            const tree = elementNodeTree(`<!-- <bpmn:definitions> -->\n${TEXT}`)!;

            expect(tree.masked.get(ROOT_NODE)).toEqual([
                "\u0001".repeat("<!-- <bpmn:definitions> -->".length),
                childLine("Definitions_1"),
            ]);
        });
    });

    it.each([
        ["an id twice", TEXT.replace('id="Task_B"', 'id="Task_A"')],
        [
            "an id twice beside a comment",
            TEXT.replace('id="Task_B"', 'id="Task_A"').replace(
                "  </bpmn:process>",
                "    <!-- note -->\n  </bpmn:process>",
            ),
        ],
        [
            "an element opened after a comment on its line",
            TEXT.replace(
                '    <bpmn:task id="Task_A" name="Check" />',
                '    <!-- note --><bpmn:task id="Task_A" name="Check">\n    </bpmn:task>',
            ),
        ],
        [
            "a comment that runs from an element's own line into its parent",
            TEXT.replace(
                '<bpmn:task id="Task_A" name="Check" />',
                '<bpmn:task id="Task_A" name="Check" /> <!-- retry\n      then escalate -->',
            ),
        ],
        [
            "a comment that runs from an element's closing line into its parent",
            TEXT.replace(
                "    </bpmn:subProcess>\n",
                "    </bpmn:subProcess><!-- note\n      runs first -->\n",
            ),
        ],
        ["an element left open", TEXT.replace("    </bpmn:subProcess>\n", "")],
        [
            "a close without its open",
            TEXT.replace("  </bpmn:process>", "  </bpmn:process>\n  </bpmn:x>"),
        ],
        [
            "two elements opened on one line",
            TEXT.replace("<bpmn:laneSet>", "<bpmn:laneSet><bpmn:x>"),
        ],
    ])("reads no tree from a text with %s", (_case, text) => {
        expect(elementNodeTree(text)).toBeUndefined();
    });
});

describe("textRanges", () => {
    it.each<[string, string[], [number, number][]]>([
        [
            "a script whose text runs over lines",
            [
                '<bpmn:scriptTask id="S" scriptFormat="groovy">',
                "  <bpmn:script>def a = 1",
                "def b = 2",
                "return a + b</bpmn:script>",
                "</bpmn:scriptTask>",
            ],
            [[1, 3]],
        ],
        [
            "a text that starts on the line after its start tag",
            ["<bpmn:documentation>", "first", "second</bpmn:documentation>"],
            [[0, 2]],
        ],
        [
            "a condition held by a flow with an id",
            [
                '<bpmn:sequenceFlow id="F" sourceRef="A" targetRef="B">',
                '  <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${a}',
                "&amp;&amp; ${b}</bpmn:conditionExpression>",
                "</bpmn:sequenceFlow>",
            ],
            [[1, 2]],
        ],
        [
            "two texts of one parameter list",
            [
                "<camunda:inputOutput>",
                '  <camunda:inputParameter name="a">x',
                "y</camunda:inputParameter>",
                '  <camunda:inputParameter name="b">',
                '    <camunda:script scriptFormat="groovy">p',
                "q</camunda:script>",
                "  </camunda:inputParameter>",
                "</camunda:inputOutput>",
            ],
            [
                [1, 2],
                [4, 5],
            ],
        ],
        [
            "no text where a text stays on one line",
            [
                '<bpmn:task id="T">',
                "  <bpmn:documentation>one line</bpmn:documentation>",
                "</bpmn:task>",
            ],
            [],
        ],
        [
            "no text where an element holds children, a child node or nothing",
            [
                '<bpmn:task id="T">',
                "  <bpmn:extensionElements>",
                '    <camunda:property name="a" value="1" />',
                "  </bpmn:extensionElements>",
                "  <bpmn:subProcess>",
                childLine("Task_B"),
                "  </bpmn:subProcess>",
                "  <bpmn:extensionElements>",
                "  </bpmn:extensionElements>",
                "</bpmn:task>",
            ],
            [],
        ],
        [
            "a text that ends on the line before its closing tag",
            ["<bpmn:documentation>note", "</bpmn:documentation>"],
            [[0, 1]],
        ],
        [
            "a text that starts on the line of its closing tag",
            ["<bpmn:documentation>", "note</bpmn:documentation>"],
            [[0, 1]],
        ],
        ["no text where a text is left open", ["<bpmn:documentation>note", "more"], []],
        [
            "a timer in a document's own lines, beside elements that hold children",
            [
                '<bpmn:process id="P">',
                '  <bpmn:startEvent id="S">',
                '    <bpmn:timerEventDefinition id="T">',
                "      <bpmn:timeDate>${dateTime()",
                ".plusDays(1)}</bpmn:timeDate>",
                "    </bpmn:timerEventDefinition>",
                "  </bpmn:startEvent>",
                "</bpmn:process>",
            ],
            [[3, 4]],
        ],
        [
            "no text where tags run over lines between a start tag and its close",
            [
                '<bpmn:process id="P">',
                '  <bpmn:task id="A" name="a',
                '  b" />',
                '  <bpmn:task id="B"',
                '      name="b" />',
                "</bpmn:process>",
            ],
            [],
        ],
        [
            "no text where a section stands between tags over lines",
            [
                '<bpmn:process id="P">',
                "\u0001\u0001\u0001\u0001",
                '  <bpmn:task id="A" name="a',
                '  b" />',
                "</bpmn:process>",
            ],
            [],
        ],
        [
            "no text where a text and an element whose tag runs over lines mix",
            ['<bpmn:documentation>a<x:y b="1"', '  c="2" />', "</bpmn:documentation>"],
            [],
        ],
        [
            "no text where a text and an element mix",
            ["<bpmn:documentation>note", '<x:y a="1" />', "</bpmn:documentation>"],
            [],
        ],
    ])("reads %s", (_case, lines, ranges) => {
        expect(textRanges(lines)).toEqual(ranges);
    });
});
