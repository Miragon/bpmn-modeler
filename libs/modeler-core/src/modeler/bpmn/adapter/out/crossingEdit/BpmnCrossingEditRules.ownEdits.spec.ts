import { describe, expect, it } from "vitest";

import { EditorDocumentSync } from "../../../../../editorSession/service/EditorDocumentSync";
import { createTestHost } from "../../../../../testing";
import { ModdleBpmnTextParser } from "../moddle/ModdleBpmnTextParser";
import { BpmnCrossingEditRules } from "./BpmnCrossingEditRules";
import { BpmnJsFlowRouteLayout } from "./upstreamInternals/BpmnJsFlowRouteLayout";

const T0 = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:modeler="http://camunda.org/schema/modeler/1.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.21.0">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:task id="Task_A" name="A" />
    <bpmn:task id="Task_B" name="B" />
    <bpmn:scriptTask id="Task_S" name="S" scriptFormat="python">
      <bpmn:documentation>line one
line two
line three</bpmn:documentation>
      <bpmn:script>x</bpmn:script>
    </bpmn:scriptTask>
    <bpmn:scriptTask id="Task_M" scriptFormat="python">
      <bpmn:script>l1
abcd
efgh
l4</bpmn:script>
    </bpmn:scriptTask>
    <bpmn:task id="Task_X" name="X" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_A" targetRef="Task_B">
      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression" language="groovy">x &gt; 1</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A">
        <dc:Bounds x="100" y="100" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_B_di" bpmnElement="Task_B">
        <dc:Bounds x="300" y="100" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_S_di" bpmnElement="Task_S">
        <dc:Bounds x="500" y="100" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint x="200" y="140" />
        <di:waypoint x="300" y="140" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNShape id="Task_M_di" bpmnElement="Task_M">
        <dc:Bounds x="500" y="300" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_X_di" bpmnElement="Task_X">
        <dc:Bounds x="700" y="100" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const sub = (text: string, from: string, to: string) => {
    expect(text).toContain(from);
    return text.replace(from, to);
};

/** A peer renamed Task_A. */
const peerOf = (text: string) =>
    sub(text, '<bpmn:task id="Task_A" name="A" />', '<bpmn:task id="Task_A" name="peer" />');
const T1 = peerOf(T0);
/** T0 with a CDATA script, kept apart: the element merge refuses a crossing in a document with it. */
const T0_CDATA = sub(
    T0,
    '    <bpmn:task id="Task_X" name="X" />\n',
    `    <bpmn:task id="Task_C">
      <bpmn:extensionElements>
        <camunda:inputOutput>
          <camunda:inputParameter name="in">
            <camunda:script scriptFormat="groovy"><![CDATA[x]]></camunda:script>
          </camunda:inputParameter>
        </camunda:inputOutput>
      </bpmn:extensionElements>
    </bpmn:task>
    <bpmn:task id="Task_X" name="X" />\n`,
);

/**
 * Opens T0, a peer writes T1, the page's sync A (made at 0 on T0) merges,
 * then the page's sync B (made at 1 on T1, which lacks A) comes in.
 */
async function crossing(a: string, b: string, peer = T1, open = T0) {
    const host = createTestHost();
    const rules = new BpmnCrossingEditRules(new ModdleBpmnTextParser());
    const sync = new EditorDocumentSync(host.store, host.documents, {
        rules,
        routes: new BpmnJsFlowRouteLayout(),
        logger: host.notifier,
    });
    const editor = host.openEditor("/work/review.bpmn", open);
    sync.register(editor.id);
    sync.read(editor.id, false);
    editor.content = peer;
    sync.read(editor.id, true);
    const first = await sync.sync(editor.id, a, 0, open);
    const own = editor.content;
    const outcome = await sync.sync(editor.id, b, 1, peer);
    return { first, own, outcome, content: editor.content };
}

const TASK_B = '<bpmn:task id="Task_B" name="B" />';
const TASK_B_BOUNDS = '<dc:Bounds x="300" y="100" width="100" height="80" />';
const CONDITION = 'language="groovy">x &gt; 1<';

/** Task_B with an outgoing flow `id` to `target`, drawn to `x`. */
const withFlow = (text: string, id: string, target: string, x: number) =>
    sub(
        sub(
            sub(
                text,
                TASK_B,
                `<bpmn:task id="Task_B" name="B">\n      <bpmn:incoming>Flow_1</bpmn:incoming>\n      <bpmn:outgoing>${id}</bpmn:outgoing>\n    </bpmn:task>`,
            ),
            "  </bpmn:process>",
            `    <bpmn:sequenceFlow id="${id}" sourceRef="Task_B" targetRef="${target}" />\n  </bpmn:process>`,
        ),
        "    </bpmndi:BPMNPlane>",
        `      <bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">\n        <di:waypoint x="400" y="140" />\n        <di:waypoint x="${x}" y="140" />\n      </bpmndi:BPMNEdge>\n    </bpmndi:BPMNPlane>`,
    );

const withoutTaskX = (text: string) =>
    sub(
        sub(text, '    <bpmn:task id="Task_X" name="X" />\n', ""),
        `      <bpmndi:BPMNShape id="Task_X_di" bpmnElement="Task_X">
        <dc:Bounds x="700" y="100" width="100" height="80" />
      </bpmndi:BPMNShape>
`,
        "",
    );

describe("a page sync made on a peer's text its own earlier sync was merged into, through the BPMN gate", () => {
    it.each<{
        case: string;
        a: (text: string) => string;
        b: (text: string) => string;
        holds: string[];
        open?: string;
    }>([
        {
            case: "lets the newer script win over the own merged one",
            a: (text) => sub(text, "<bpmn:script>x</bpmn:script>", "<bpmn:script>x1</bpmn:script>"),
            b: (text) =>
                sub(text, "<bpmn:script>x</bpmn:script>", "<bpmn:script>x12</bpmn:script>"),
            holds: ["<bpmn:script>x12</bpmn:script>", 'name="peer"'],
        },
        {
            case: "keeps the own change of another line of the element the newer script wins in",
            a: (text) =>
                sub(
                    sub(text, 'scriptFormat="python"', 'scriptFormat="groovy"'),
                    "<bpmn:script>x</bpmn:script>",
                    "<bpmn:script>x1</bpmn:script>",
                ),
            b: (text) =>
                sub(text, "<bpmn:script>x</bpmn:script>", "<bpmn:script>x12</bpmn:script>"),
            holds: ['scriptFormat="groovy"', "<bpmn:script>x12</bpmn:script>", 'name="peer"'],
        },
        {
            case: "lets the newer name win where the own edit changed only the name",
            a: (text) => sub(text, TASK_B, '<bpmn:task id="Task_B" name="B1" />'),
            b: (text) => sub(text, TASK_B, '<bpmn:task id="Task_B" name="B12" />'),
            holds: ['<bpmn:task id="Task_B" name="B12" />', 'name="peer"'],
        },
        {
            case: "lets the newer move win over the own move",
            a: (text) =>
                sub(text, TASK_B_BOUNDS, '<dc:Bounds x="320" y="140" width="100" height="80" />'),
            b: (text) =>
                sub(text, TASK_B_BOUNDS, '<dc:Bounds x="340" y="160" width="100" height="80" />'),
            holds: ['<dc:Bounds x="340" y="160" width="100" height="80" />', 'name="peer"'],
        },
        {
            case: "merges an edit of another property of the element, as without own edits",
            a: (text) => sub(text, TASK_B, '<bpmn:task id="Task_B" name="B1" />'),
            b: (text) =>
                sub(text, TASK_B, '<bpmn:task id="Task_B" name="B" camunda:asyncBefore="true" />'),
            holds: [
                '<bpmn:task id="Task_B" name="B1" camunda:asyncBefore="true" />',
                'name="peer"',
            ],
        },
        {
            case: "lets a newer edit win that holds the own line break in a script",
            a: (text) => sub(text, "abcd\n", "ab\ncd\n"),
            b: (text) => sub(text, "abcd\n", "ab\ncdX\n"),
            holds: ["ab\ncdX\nefgh", 'name="peer"'],
        },
        {
            case: "lets a newer edit win that holds the own join of two script lines",
            a: (text) => sub(text, "abcd\nefgh\n", "abcdefgh\n"),
            b: (text) => sub(text, "abcd\nefgh\n", "abcdefgh!\n"),
            holds: ["l1\nabcdefgh!\nl4", 'name="peer"'],
        },
        {
            case: "lets the newer script win in a CDATA section",
            a: (text) => sub(text, "<![CDATA[x]]>", "<![CDATA[x1]]>"),
            b: (text) => sub(text, "<![CDATA[x]]>", "<![CDATA[x12]]>"),
            holds: ["<![CDATA[x12]]>", 'name="peer"'],
            open: T0_CDATA,
        },
        {
            case: "lets a newer edit win that holds both own lines of a documentation",
            a: (text) => sub(text, "line one\nline two\n", "line ONE\nline TWO\n"),
            b: (text) => sub(text, "line one\nline two\n", "line ONE!\nline TWO\n"),
            holds: ["line ONE!\nline TWO\nline three", 'name="peer"'],
        },
        {
            case: "keeps the own rename of the task the newer script wins in",
            a: (text) =>
                sub(
                    sub(text, 'id="Task_S" name="S"', 'id="Task_S" name="S1"'),
                    "<bpmn:script>x</bpmn:script>",
                    "<bpmn:script>x1</bpmn:script>",
                ),
            b: (text) =>
                sub(text, "<bpmn:script>x</bpmn:script>", "<bpmn:script>x12</bpmn:script>"),
            holds: ['id="Task_S" name="S1"', "<bpmn:script>x12</bpmn:script>", 'name="peer"'],
        },
    ])("$case", async ({ a, b, holds, open = T0 }) => {
        const { first, outcome, content } = await crossing(
            a(open),
            b(peerOf(open)),
            peerOf(open),
            open,
        );

        expect(first).toBe("merged");
        expect(outcome).toBe("merged");
        for (const text of holds) expect(content).toContain(text);
    });

    it.each<{ case: string; a: (text: string) => string; b: (text: string) => string }>([
        {
            case: "an attribute of the start tag the newer edit did not change",
            a: (text) =>
                sub(text, TASK_B, '<bpmn:task id="Task_B" name="B1" camunda:asyncBefore="true" />'),
            b: (text) => sub(text, TASK_B, '<bpmn:task id="Task_B" name="B12" />'),
        },
        {
            case: "another line of a text over lines",
            a: (text) => sub(text, "line one\n", "line ONE\n"),
            b: (text) => sub(text, "line three<", "line THREE<"),
        },
        {
            case: "the delete of an element the newer edit changed",
            a: withoutTaskX,
            b: (text) =>
                sub(
                    text,
                    '<bpmn:task id="Task_X" name="X" />',
                    '<bpmn:task id="Task_X" name="X2" />',
                ),
        },
        {
            case: "a move of a shape the newer edit resized",
            a: (text) =>
                sub(text, TASK_B_BOUNDS, '<dc:Bounds x="320" y="140" width="100" height="80" />'),
            b: (text) =>
                sub(text, TASK_B_BOUNDS, '<dc:Bounds x="300" y="100" width="150" height="80" />'),
        },
        {
            case: "the language of a condition whose text the newer edit changed",
            a: (text) => sub(text, CONDITION, 'language="javascript">x &gt; 10<'),
            b: (text) => sub(text, CONDITION, 'language="groovy">x &gt; 100<'),
        },
        {
            case: "the own line break in a script line it broke elsewhere",
            a: (text) => sub(text, "abcd\n", "ab\ncd\n"),
            b: (text) => sub(text, "abcd\n", "a\nbcd\n"),
        },
        {
            case: "the own script line inserted where it inserted another",
            a: (text) => sub(text, "efgh\n", "efgh\nNEW_A\n"),
            b: (text) => sub(text, "efgh\n", "efgh\nNEW_B\n"),
        },
        {
            case: "the own keystroke in a script line it changed elsewhere",
            a: (text) => sub(text, "abcd\n", "abcd!\n"),
            b: (text) => sub(text, "abcd\n", "Abcd\n"),
        },
        {
            case: "a flow drawn where the newer edit drew another",
            a: (text) => withFlow(text, "Flow_A", "Task_X", 700),
            b: (text) => withFlow(text, "Flow_B", "Task_S", 500),
        },
    ])("refuses the newer edit and keeps the own one where it lacks $case", async ({ a, b }) => {
        const { first, own, outcome, content } = await crossing(a(T0), b(T1));

        expect(first).toBe("merged");
        expect(outcome).toMatchObject({ refusedMerge: expect.any(String) });
        expect(content).toBe(own);
    });

    it("refuses a newer bend of a flow whose route the own merge derived", async () => {
        const moved = (text: string) =>
            sub(
                text,
                '<dc:Bounds x="100" y="100" width="100" height="80" />',
                '<dc:Bounds x="100" y="300" width="100" height="80" />',
            );
        // The peer moved Task_B up, and bpmn-js re-laid Flow_1 to its new top.
        const peer = sub(
            sub(T0, TASK_B_BOUNDS, '<dc:Bounds x="300" y="20" width="100" height="80" />'),
            '<di:waypoint x="300" y="140" />',
            '<di:waypoint x="300" y="60" />',
        );
        const a = sub(
            moved(T0),
            '<di:waypoint x="200" y="140" />\n        <di:waypoint x="300" y="140" />',
            '<di:waypoint x="200" y="340" />\n        <di:waypoint x="250" y="340" />\n        <di:waypoint x="250" y="140" />\n        <di:waypoint x="300" y="140" />',
        );
        const b = sub(
            peer,
            '<di:waypoint x="200" y="140" />\n        <di:waypoint x="300" y="60" />',
            '<di:waypoint x="200" y="140" />\n        <di:waypoint x="220" y="100" />\n        <di:waypoint x="300" y="60" />',
        );

        const { first, own, outcome, content } = await crossing(a, b, peer);

        expect(first).toBe("merged");
        expect(outcome).toMatchObject({ refusedMerge: expect.any(String) });
        expect(content).toBe(own);
    });
});
