import { describe, expect, it } from "vitest";

import { EditedElement } from "../../../editorSession/domain/documentWrite";
import { bpmnElementsEditedBetween } from "./editedBpmnElements";

// As our modeler exports a model: one element or DI node per line.
const BASE = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" id="Definitions_Order" exporter="Camunda Modeler">
  <bpmn:process id="Process_Order" isExecutable="true">
    <bpmn:task id="Task_Check" name="Check &amp; order">
      <bpmn:extensionElements>
        <camunda:properties>
          <camunda:property name="owner" value="sales" />
        </camunda:properties>
      </bpmn:extensionElements>
      <bpmn:outgoing>Flow_1</bpmn:outgoing>
    </bpmn:task>
    <bpmn:task id="Task_Ship" name="Ship order">
      <bpmn:incoming>Flow_1</bpmn:incoming>
    </bpmn:task>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_Check" targetRef="Task_Ship" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Order">
    <bpmndi:BPMNPlane id="BPMNPlane_Order" bpmnElement="Process_Order">
      <bpmndi:BPMNShape id="Task_Check_di" bpmnElement="Task_Check">
        <dc:Bounds x="160" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Ship_di" bpmnElement="Task_Ship">
        <dc:Bounds x="320" y="80" width="100" height="80" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="330" y="170" width="80" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint x="260" y="120" />
        <di:waypoint x="320" y="120" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const CHECK: EditedElement = { elementId: "Task_Check", elementName: "Check & order" };
const SHIP: EditedElement = { elementId: "Task_Ship", elementName: "Ship order" };

function numberedLines(count: number): string {
    return Array.from({ length: count }, (_, index) => `<a id="A${index}" />`).join("\n");
}

describe("bpmnElementsEditedBetween", () => {
    it.each<[string, string, EditedElement[]]>([
        [
            "names a renamed task by the name it had before the edit",
            BASE.replace('name="Ship order"', 'name="Send order"'),
            [SHIP],
        ],
        [
            "names the task whose shape moved",
            BASE.replace('<dc:Bounds x="320" y="80"', '<dc:Bounds x="320" y="240"'),
            [SHIP],
        ],
        [
            "names the task whose label moved",
            BASE.replace('<dc:Bounds x="330" y="170"', '<dc:Bounds x="330" y="200"'),
            [SHIP],
        ],
        [
            "names a flow whose waypoint moved, by its id",
            BASE.replace('<di:waypoint x="320" y="120" />', '<di:waypoint x="320" y="140" />'),
            [{ elementId: "Flow_1" }],
        ],
        [
            "names the owner of a changed extension property",
            BASE.replace('value="sales"', 'value="shipping"'),
            [CHECK],
        ],
        [
            "names an added element from the edited text",
            BASE.replace(
                "  </bpmn:process>",
                '    <bpmn:task id="Task_New" name="Bill order" />\n  </bpmn:process>',
            ),
            [{ elementId: "Task_New", elementName: "Bill order" }],
        ],
        [
            "names a removed element from the text it was made on",
            BASE.replace(
                '    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_Check" targetRef="Task_Ship" />\n',
                "",
            ),
            [{ elementId: "Flow_1" }],
        ],
        [
            "names each element of one edit once",
            BASE.replace('name="Ship order"', 'name="Send order"').replace(
                '<dc:Bounds x="320" y="80"',
                '<dc:Bounds x="320" y="240"',
            ),
            [SHIP],
        ],
        [
            "names nothing for a change of the definitions",
            BASE.replace('exporter="Camunda Modeler"', 'exporter="Miragon"'),
            [],
        ],
        ["names nothing where nothing changed", BASE, []],
    ])("%s", (_case, edited, elements) => {
        expect(bpmnElementsEditedBetween(BASE, edited)).toEqual(elements);
    });

    it("names nothing past the line diff's bound", () => {
        const base = numberedLines(2000);
        const edited = base.replace(/A(\d+)"/g, (match, index) =>
            Number(index) < 600 ? `B${index}"` : match,
        );

        expect(bpmnElementsEditedBetween(base, edited)).toEqual([]);
    });

    it("reads Windows line breaks on either side", () => {
        const edited = BASE.replace('name="Ship order"', 'name="Send order"').replace(
            /\n/g,
            "\r\n",
        );

        expect(bpmnElementsEditedBetween(BASE, edited)).toEqual([SHIP]);
    });
});
