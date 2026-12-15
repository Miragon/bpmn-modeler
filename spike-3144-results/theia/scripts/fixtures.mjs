// Fixture diagrams for the Theia hidden-page spike: v0 is what the page shows first,
// v1 the outside change written while it is hidden (long names, a new element, a moved one).
const HEAD = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn" exporter="Camunda Modeler" exporterVersion="5.30.0" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.6.0">`;

const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function v0(prefix = "H") {
    return `${HEAD}
  <bpmn:process id="Process_${prefix}" isExecutable="true">
    <bpmn:startEvent id="Start_${prefix}" name="Start">
      <bpmn:outgoing>Flow_1</bpmn:outgoing>
    </bpmn:startEvent>
    <bpmn:task id="Task_A" name="Check">
      <bpmn:incoming>Flow_1</bpmn:incoming>
      <bpmn:outgoing>Flow_2</bpmn:outgoing>
    </bpmn:task>
    <bpmn:exclusiveGateway id="Gw_1" name="OK?">
      <bpmn:incoming>Flow_2</bpmn:incoming>
      <bpmn:outgoing>Flow_yes</bpmn:outgoing>
    </bpmn:exclusiveGateway>
    <bpmn:task id="Task_B" name="Ship">
      <bpmn:incoming>Flow_yes</bpmn:incoming>
      <bpmn:outgoing>Flow_4</bpmn:outgoing>
    </bpmn:task>
    <bpmn:endEvent id="End_${prefix}" name="Done">
      <bpmn:incoming>Flow_4</bpmn:incoming>
    </bpmn:endEvent>
    <bpmn:task id="Spare" name="Spare" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_${prefix}" targetRef="Task_A" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_A" targetRef="Gw_1" />
    <bpmn:sequenceFlow id="Flow_yes" name="yes" sourceRef="Gw_1" targetRef="Task_B" />
    <bpmn:sequenceFlow id="Flow_4" sourceRef="Task_B" targetRef="End_${prefix}" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_${prefix}">
      <bpmndi:BPMNShape id="Start_${prefix}_di" bpmnElement="Start_${prefix}">
        <dc:Bounds x="182" y="182" width="36" height="36" />
        <bpmndi:BPMNLabel><dc:Bounds x="188" y="225" width="25" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A">
        <dc:Bounds x="270" y="160" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Gw_1_di" bpmnElement="Gw_1" isMarkerVisible="true">
        <dc:Bounds x="425" y="175" width="50" height="50" />
        <bpmndi:BPMNLabel><dc:Bounds x="439" y="145" width="22" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_B_di" bpmnElement="Task_B">
        <dc:Bounds x="530" y="160" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="End_${prefix}_di" bpmnElement="End_${prefix}">
        <dc:Bounds x="692" y="182" width="36" height="36" />
        <bpmndi:BPMNLabel><dc:Bounds x="697" y="225" width="27" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Spare_di" bpmnElement="Spare">
        <dc:Bounds x="530" y="320" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint x="218" y="200" /><di:waypoint x="270" y="200" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2">
        <di:waypoint x="370" y="200" /><di:waypoint x="425" y="200" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_yes_di" bpmnElement="Flow_yes">
        <di:waypoint x="475" y="200" /><di:waypoint x="530" y="200" />
        <bpmndi:BPMNLabel><dc:Bounds x="494" y="182" width="18" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_4_di" bpmnElement="Flow_4">
        <di:waypoint x="630" y="200" /><di:waypoint x="692" y="200" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
}

export const LONG = {
    start: "Customer order received through the web shop portal",
    taskA: "Validate the incoming customer order against the credit limit and the payment terms",
    yes: "yes, the credit check passed without findings",
    end: "Order completely fulfilled and archived",
    evt: "Notify the account manager about the decision",
    taskNew: "Archive the order documents in the document management system",
};

/**
 * The outside change: long names on Start, Task_A, the "yes" flow and End (End's label
 * bounds dropped, as some tools do), Start moved far left and up (so align-to-origin
 * has something to do), plus a new task and a new event with labels.
 * `token` puts a marker into Task_B's name so a burst of changes stays distinguishable.
 */
export function v1(prefix = "H", token = undefined) {
    const taskB = token === undefined ? "Ship" : `PEER-${token}`;
    return `${HEAD}
  <bpmn:process id="Process_${prefix}" isExecutable="true">
    <bpmn:startEvent id="Start_${prefix}" name="${esc(LONG.start)}">
      <bpmn:outgoing>Flow_1</bpmn:outgoing>
    </bpmn:startEvent>
    <bpmn:task id="Task_A" name="${esc(LONG.taskA)}">
      <bpmn:incoming>Flow_1</bpmn:incoming>
      <bpmn:outgoing>Flow_2</bpmn:outgoing>
    </bpmn:task>
    <bpmn:exclusiveGateway id="Gw_1" name="OK?">
      <bpmn:incoming>Flow_2</bpmn:incoming>
      <bpmn:outgoing>Flow_yes</bpmn:outgoing>
    </bpmn:exclusiveGateway>
    <bpmn:task id="Task_B" name="${esc(taskB)}">
      <bpmn:incoming>Flow_yes</bpmn:incoming>
      <bpmn:outgoing>Flow_4</bpmn:outgoing>
    </bpmn:task>
    <bpmn:intermediateThrowEvent id="Evt_New" name="${esc(LONG.evt)}">
      <bpmn:incoming>Flow_4</bpmn:incoming>
      <bpmn:outgoing>Flow_5</bpmn:outgoing>
    </bpmn:intermediateThrowEvent>
    <bpmn:task id="Task_New" name="${esc(LONG.taskNew)}">
      <bpmn:incoming>Flow_5</bpmn:incoming>
      <bpmn:outgoing>Flow_6</bpmn:outgoing>
    </bpmn:task>
    <bpmn:endEvent id="End_${prefix}" name="${esc(LONG.end)}">
      <bpmn:incoming>Flow_6</bpmn:incoming>
    </bpmn:endEvent>
    <bpmn:task id="Spare" name="Spare" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_${prefix}" targetRef="Task_A" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_A" targetRef="Gw_1" />
    <bpmn:sequenceFlow id="Flow_yes" name="${esc(LONG.yes)}" sourceRef="Gw_1" targetRef="Task_B" />
    <bpmn:sequenceFlow id="Flow_4" sourceRef="Task_B" targetRef="Evt_New" />
    <bpmn:sequenceFlow id="Flow_5" sourceRef="Evt_New" targetRef="Task_New" />
    <bpmn:sequenceFlow id="Flow_6" sourceRef="Task_New" targetRef="End_${prefix}" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_${prefix}">
      <bpmndi:BPMNShape id="Start_${prefix}_di" bpmnElement="Start_${prefix}">
        <dc:Bounds x="-252" y="-18" width="36" height="36" />
        <bpmndi:BPMNLabel><dc:Bounds x="-246" y="25" width="25" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A">
        <dc:Bounds x="270" y="160" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Gw_1_di" bpmnElement="Gw_1" isMarkerVisible="true">
        <dc:Bounds x="425" y="175" width="50" height="50" />
        <bpmndi:BPMNLabel><dc:Bounds x="439" y="145" width="22" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_B_di" bpmnElement="Task_B">
        <dc:Bounds x="530" y="160" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Evt_New_di" bpmnElement="Evt_New">
        <dc:Bounds x="692" y="182" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_New_di" bpmnElement="Task_New">
        <dc:Bounds x="790" y="160" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="End_${prefix}_di" bpmnElement="End_${prefix}">
        <dc:Bounds x="952" y="182" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Spare_di" bpmnElement="Spare">
        <dc:Bounds x="530" y="320" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint x="-216" y="0" /><di:waypoint x="240" y="0" /><di:waypoint x="240" y="200" /><di:waypoint x="270" y="200" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2">
        <di:waypoint x="370" y="200" /><di:waypoint x="425" y="200" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_yes_di" bpmnElement="Flow_yes">
        <di:waypoint x="475" y="200" /><di:waypoint x="530" y="200" />
        <bpmndi:BPMNLabel><dc:Bounds x="494" y="182" width="18" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_4_di" bpmnElement="Flow_4">
        <di:waypoint x="630" y="200" /><di:waypoint x="692" y="200" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_5_di" bpmnElement="Flow_5">
        <di:waypoint x="728" y="200" /><di:waypoint x="790" y="200" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_6_di" bpmnElement="Flow_6">
        <di:waypoint x="890" y="200" /><di:waypoint x="952" y="200" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
}

export function other() {
    return v0("O");
}
