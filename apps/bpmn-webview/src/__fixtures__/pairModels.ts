/**
 * Models for pairs of edits merged by line: six named flow nodes around a
 * named gateway; four named flow nodes in a pool with two lanes, each tall
 * enough that a move of 80 px keeps a node in its lane; and the gateway's
 * shape with its events, gateway and flows unnamed, so naming one adds its
 * external label. The gateway's detailed model adds a `camunda:properties`
 * list to its first task and names the gateway's two flows, with labels.
 */

const NS = `xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:modeler="http://camunda.org/schema/modeler/1.0"`;
const C7 = `modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.22.0"`;

export const GATEWAY_PAIRS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_Gateway" targetNamespace="http://bpmn.io/schema/bpmn" ${C7}>
  <bpmn:process id="Process_Request" isExecutable="true">
    <bpmn:startEvent id="StartEvent_Received" name="Request received"><bpmn:outgoing>Flow_1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="Task_Review" name="Review request"><bpmn:incoming>Flow_1</bpmn:incoming><bpmn:outgoing>Flow_2</bpmn:outgoing></bpmn:task>
    <bpmn:exclusiveGateway id="Gateway_Approved" name="Approved?"><bpmn:incoming>Flow_2</bpmn:incoming><bpmn:outgoing>Flow_3</bpmn:outgoing><bpmn:outgoing>Flow_5</bpmn:outgoing></bpmn:exclusiveGateway>
    <bpmn:task id="Task_Fulfil" name="Fulfil request"><bpmn:incoming>Flow_3</bpmn:incoming><bpmn:outgoing>Flow_4</bpmn:outgoing></bpmn:task>
    <bpmn:endEvent id="EndEvent_Fulfilled" name="Request fulfilled"><bpmn:incoming>Flow_4</bpmn:incoming></bpmn:endEvent>
    <bpmn:endEvent id="EndEvent_Rejected" name="Request rejected"><bpmn:incoming>Flow_5</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="StartEvent_Received" targetRef="Task_Review" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_Review" targetRef="Gateway_Approved" />
    <bpmn:sequenceFlow id="Flow_3" sourceRef="Gateway_Approved" targetRef="Task_Fulfil" />
    <bpmn:sequenceFlow id="Flow_4" sourceRef="Task_Fulfil" targetRef="EndEvent_Fulfilled" />
    <bpmn:sequenceFlow id="Flow_5" sourceRef="Gateway_Approved" targetRef="EndEvent_Rejected" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Gateway">
    <bpmndi:BPMNPlane id="BPMNPlane_Gateway" bpmnElement="Process_Request">
      <bpmndi:BPMNShape id="StartEvent_Received_di" bpmnElement="StartEvent_Received"><dc:Bounds x="152" y="182" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="127" y="225" width="87" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Review_di" bpmnElement="Task_Review"><dc:Bounds x="240" y="160" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Gateway_Approved_di" bpmnElement="Gateway_Approved" isMarkerVisible="true"><dc:Bounds x="395" y="175" width="50" height="50" /><bpmndi:BPMNLabel><dc:Bounds x="395" y="145" width="51" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Fulfil_di" bpmnElement="Task_Fulfil"><dc:Bounds x="500" y="160" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="EndEvent_Fulfilled_di" bpmnElement="EndEvent_Fulfilled"><dc:Bounds x="662" y="182" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="638" y="225" width="85" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="EndEvent_Rejected_di" bpmnElement="EndEvent_Rejected"><dc:Bounds x="402" y="322" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="377" y="365" width="87" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1"><di:waypoint x="188" y="200" /><di:waypoint x="240" y="200" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2"><di:waypoint x="340" y="200" /><di:waypoint x="395" y="200" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_3_di" bpmnElement="Flow_3"><di:waypoint x="445" y="200" /><di:waypoint x="500" y="200" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_4_di" bpmnElement="Flow_4"><di:waypoint x="600" y="200" /><di:waypoint x="662" y="200" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_5_di" bpmnElement="Flow_5"><di:waypoint x="420" y="225" /><di:waypoint x="420" y="322" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

export const GATEWAY_DETAILED_PAIRS_XML = GATEWAY_PAIRS_XML.replace(
    'xmlns:modeler="http://camunda.org/schema/modeler/1.0"',
    'xmlns:modeler="http://camunda.org/schema/modeler/1.0" xmlns:camunda="http://camunda.org/schema/1.0/bpmn"',
)
    .replace(
        '<bpmn:task id="Task_Review" name="Review request">',
        '<bpmn:task id="Task_Review" name="Review request"><bpmn:extensionElements><camunda:properties><camunda:property name="owner" value="sales" /></camunda:properties></bpmn:extensionElements>',
    )
    .replace('<bpmn:sequenceFlow id="Flow_3" ', '<bpmn:sequenceFlow id="Flow_3" name="yes" ')
    .replace('<bpmn:sequenceFlow id="Flow_5" ', '<bpmn:sequenceFlow id="Flow_5" name="no" ')
    .replace(
        '<di:waypoint x="500" y="200" /></bpmndi:BPMNEdge>',
        '<di:waypoint x="500" y="200" /><bpmndi:BPMNLabel><dc:Bounds x="463" y="182" width="19" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNEdge>',
    )
    .replace(
        '<di:waypoint x="420" y="322" /></bpmndi:BPMNEdge>',
        '<di:waypoint x="420" y="322" /><bpmndi:BPMNLabel><dc:Bounds x="428" y="263" width="13" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNEdge>',
    );

export const LANES_PAIRS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_Lanes" targetNamespace="http://bpmn.io/schema/bpmn" ${C7}>
  <bpmn:collaboration id="Collaboration_Orders">
    <bpmn:participant id="Participant_Orders" name="Orders" processRef="Process_Orders" />
  </bpmn:collaboration>
  <bpmn:process id="Process_Orders" isExecutable="true">
    <bpmn:laneSet id="LaneSet_Orders">
      <bpmn:lane id="Lane_Sales" name="Sales">
        <bpmn:flowNodeRef>StartEvent_Received</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_Check</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_Shipping" name="Shipping">
        <bpmn:flowNodeRef>Task_Ship</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>EndEvent_Shipped</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="StartEvent_Received" name="Order received"><bpmn:outgoing>Flow_1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="Task_Check" name="Check order"><bpmn:incoming>Flow_1</bpmn:incoming><bpmn:outgoing>Flow_2</bpmn:outgoing></bpmn:task>
    <bpmn:task id="Task_Ship" name="Ship order"><bpmn:incoming>Flow_2</bpmn:incoming><bpmn:outgoing>Flow_3</bpmn:outgoing></bpmn:task>
    <bpmn:endEvent id="EndEvent_Shipped" name="Order shipped"><bpmn:incoming>Flow_3</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="StartEvent_Received" targetRef="Task_Check" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_Check" targetRef="Task_Ship" />
    <bpmn:sequenceFlow id="Flow_3" sourceRef="Task_Ship" targetRef="EndEvent_Shipped" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Orders">
    <bpmndi:BPMNPlane id="BPMNPlane_Orders" bpmnElement="Collaboration_Orders">
      <bpmndi:BPMNShape id="Participant_Orders_di" bpmnElement="Participant_Orders" isHorizontal="true"><dc:Bounds x="100" y="60" width="700" height="520" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_Sales_di" bpmnElement="Lane_Sales" isHorizontal="true"><dc:Bounds x="130" y="60" width="670" height="260" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_Shipping_di" bpmnElement="Lane_Shipping" isHorizontal="true"><dc:Bounds x="130" y="320" width="670" height="260" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="StartEvent_Received_di" bpmnElement="StartEvent_Received"><dc:Bounds x="182" y="172" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="164" y="215" width="73" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Check_di" bpmnElement="Task_Check"><dc:Bounds x="260" y="150" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Ship_di" bpmnElement="Task_Ship"><dc:Bounds x="420" y="410" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="EndEvent_Shipped_di" bpmnElement="EndEvent_Shipped"><dc:Bounds x="582" y="432" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="566" y="475" width="69" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1"><di:waypoint x="218" y="190" /><di:waypoint x="260" y="190" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2"><di:waypoint x="310" y="230" /><di:waypoint x="310" y="450" /><di:waypoint x="420" y="450" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_3_di" bpmnElement="Flow_3"><di:waypoint x="520" y="450" /><di:waypoint x="582" y="450" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

export const UNNAMED_PAIRS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_Unnamed" targetNamespace="http://bpmn.io/schema/bpmn" ${C7}>
  <bpmn:process id="Process_Unnamed" isExecutable="true">
    <bpmn:startEvent id="StartEvent_1"><bpmn:outgoing>Flow_1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="Task_Review" name="Review request"><bpmn:incoming>Flow_1</bpmn:incoming><bpmn:outgoing>Flow_2</bpmn:outgoing></bpmn:task>
    <bpmn:exclusiveGateway id="Gateway_1"><bpmn:incoming>Flow_2</bpmn:incoming><bpmn:outgoing>Flow_3</bpmn:outgoing><bpmn:outgoing>Flow_5</bpmn:outgoing></bpmn:exclusiveGateway>
    <bpmn:task id="Task_Fulfil" name="Fulfil request"><bpmn:incoming>Flow_3</bpmn:incoming><bpmn:outgoing>Flow_4</bpmn:outgoing></bpmn:task>
    <bpmn:endEvent id="EndEvent_1"><bpmn:incoming>Flow_4</bpmn:incoming></bpmn:endEvent>
    <bpmn:endEvent id="EndEvent_2"><bpmn:incoming>Flow_5</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="StartEvent_1" targetRef="Task_Review" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_Review" targetRef="Gateway_1" />
    <bpmn:sequenceFlow id="Flow_3" sourceRef="Gateway_1" targetRef="Task_Fulfil" />
    <bpmn:sequenceFlow id="Flow_4" sourceRef="Task_Fulfil" targetRef="EndEvent_1" />
    <bpmn:sequenceFlow id="Flow_5" sourceRef="Gateway_1" targetRef="EndEvent_2" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Unnamed">
    <bpmndi:BPMNPlane id="BPMNPlane_Unnamed" bpmnElement="Process_Unnamed">
      <bpmndi:BPMNShape id="StartEvent_1_di" bpmnElement="StartEvent_1"><dc:Bounds x="152" y="182" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Review_di" bpmnElement="Task_Review"><dc:Bounds x="240" y="160" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Gateway_1_di" bpmnElement="Gateway_1" isMarkerVisible="true"><dc:Bounds x="395" y="175" width="50" height="50" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Fulfil_di" bpmnElement="Task_Fulfil"><dc:Bounds x="500" y="160" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="EndEvent_1_di" bpmnElement="EndEvent_1"><dc:Bounds x="662" y="182" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="EndEvent_2_di" bpmnElement="EndEvent_2"><dc:Bounds x="402" y="322" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1"><di:waypoint x="188" y="200" /><di:waypoint x="240" y="200" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2"><di:waypoint x="340" y="200" /><di:waypoint x="395" y="200" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_3_di" bpmnElement="Flow_3"><di:waypoint x="445" y="200" /><di:waypoint x="500" y="200" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_4_di" bpmnElement="Flow_4"><di:waypoint x="600" y="200" /><di:waypoint x="662" y="200" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_5_di" bpmnElement="Flow_5"><di:waypoint x="420" y="225" /><di:waypoint x="420" y="322" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
