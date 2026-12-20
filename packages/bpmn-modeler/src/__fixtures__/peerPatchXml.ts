/**
 * A pool with two lanes, an expanded and a collapsed sub-process, a boundary
 * event and external labels: the containers and labels a peer's rename or
 * move reaches.
 */
export const NESTED_POOL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.21.0">
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Pool_1" name="Pool" processRef="Process_1" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:laneSet id="LaneSet_1">
      <bpmn:lane id="Lane_A" name="Upper">
        <bpmn:flowNodeRef>Start_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Gateway_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Sub_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Boundary_1</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_B" name="Lower">
        <bpmn:flowNodeRef>Task_2</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Collapsed_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>End_1</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Start_1" name="Begin">
      <bpmn:outgoing>Flow_1</bpmn:outgoing>
    </bpmn:startEvent>
    <bpmn:task id="Task_1" name="First">
      <bpmn:incoming>Flow_1</bpmn:incoming>
      <bpmn:outgoing>Flow_2</bpmn:outgoing>
    </bpmn:task>
    <bpmn:exclusiveGateway id="Gateway_1" name="Which?">
      <bpmn:incoming>Flow_2</bpmn:incoming>
      <bpmn:outgoing>Flow_3</bpmn:outgoing>
      <bpmn:outgoing>Flow_4</bpmn:outgoing>
    </bpmn:exclusiveGateway>
    <bpmn:subProcess id="Sub_1" name="Expanded">
      <bpmn:incoming>Flow_3</bpmn:incoming>
      <bpmn:task id="Task_In" name="Inside" />
    </bpmn:subProcess>
    <bpmn:task id="Task_2" name="Second">
      <bpmn:incoming>Flow_4</bpmn:incoming>
      <bpmn:outgoing>Flow_5</bpmn:outgoing>
    </bpmn:task>
    <bpmn:subProcess id="Collapsed_1" name="Collapsed">
      <bpmn:incoming>Flow_5</bpmn:incoming>
      <bpmn:outgoing>Flow_6</bpmn:outgoing>
      <bpmn:task id="Task_C" name="Hidden inside" />
    </bpmn:subProcess>
    <bpmn:endEvent id="End_1" name="Done">
      <bpmn:incoming>Flow_6</bpmn:incoming>
    </bpmn:endEvent>
    <bpmn:boundaryEvent id="Boundary_1" name="Late" attachedToRef="Task_1">
      <bpmn:timerEventDefinition id="Timer_1" />
    </bpmn:boundaryEvent>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_1" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Gateway_1" />
    <bpmn:sequenceFlow id="Flow_3" name="Yes" sourceRef="Gateway_1" targetRef="Sub_1" />
    <bpmn:sequenceFlow id="Flow_4" name="No" sourceRef="Gateway_1" targetRef="Task_2" />
    <bpmn:sequenceFlow id="Flow_5" sourceRef="Task_2" targetRef="Collapsed_1" />
    <bpmn:sequenceFlow id="Flow_6" sourceRef="Collapsed_1" targetRef="End_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Collaboration_1">
      <bpmndi:BPMNShape id="Pool_1_di" bpmnElement="Pool_1" isHorizontal="true">
        <dc:Bounds x="100" y="60" width="1000" height="460" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_A_di" bpmnElement="Lane_A" isHorizontal="true">
        <dc:Bounds x="130" y="60" width="970" height="260" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_B_di" bpmnElement="Lane_B" isHorizontal="true">
        <dc:Bounds x="130" y="320" width="970" height="200" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1">
        <dc:Bounds x="182" y="142" width="36" height="36" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="186" y="185" width="28" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">
        <dc:Bounds x="270" y="120" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Gateway_1_di" bpmnElement="Gateway_1" isMarkerVisible="true">
        <dc:Bounds x="425" y="135" width="50" height="50" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="432" y="111" width="36" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_1_di" bpmnElement="Sub_1" isExpanded="true">
        <dc:Bounds x="560" y="90" width="300" height="180" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_In_di" bpmnElement="Task_In">
        <dc:Bounds x="660" y="140" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2">
        <dc:Bounds x="400" y="380" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Collapsed_1_di" bpmnElement="Collapsed_1">
        <dc:Bounds x="580" y="380" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="End_1_di" bpmnElement="End_1">
        <dc:Bounds x="772" y="402" width="36" height="36" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="777" y="445" width="27" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Boundary_1_di" bpmnElement="Boundary_1">
        <dc:Bounds x="322" y="182" width="36" height="36" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="329" y="225" width="23" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint x="218" y="160" />
        <di:waypoint x="270" y="160" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2">
        <di:waypoint x="370" y="160" />
        <di:waypoint x="425" y="160" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_3_di" bpmnElement="Flow_3">
        <di:waypoint x="475" y="160" />
        <di:waypoint x="560" y="160" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="509" y="142" width="18" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_4_di" bpmnElement="Flow_4">
        <di:waypoint x="450" y="185" />
        <di:waypoint x="450" y="380" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="458" y="280" width="15" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_5_di" bpmnElement="Flow_5">
        <di:waypoint x="500" y="420" />
        <di:waypoint x="580" y="420" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_6_di" bpmnElement="Flow_6">
        <di:waypoint x="680" y="420" />
        <di:waypoint x="772" y="420" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="Diagram_2">
    <bpmndi:BPMNPlane id="Plane_2" bpmnElement="Collapsed_1">
      <bpmndi:BPMNShape id="Task_C_di" bpmnElement="Task_C">
        <dc:Bounds x="180" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

/**
 * NESTED_POOL_XML with what its elements hold but do not draw: a script task
 * with documentation, an extension property and a script, a gateway's flow
 * with a condition, and a timer without a duration.
 */
export const HOLDINGS_XML = NESTED_POOL_XML.replace(
    'xmlns:camunda="',
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:camunda="',
)
    .replace(
        `    <bpmn:task id="Task_2" name="Second">
      <bpmn:incoming>Flow_4</bpmn:incoming>
      <bpmn:outgoing>Flow_5</bpmn:outgoing>
    </bpmn:task>`,
        `    <bpmn:scriptTask id="Task_2" name="Second" scriptFormat="javascript">
      <bpmn:documentation>Runs a script</bpmn:documentation>
      <bpmn:extensionElements>
        <camunda:properties>
          <camunda:property name="owner" value="ops" />
        </camunda:properties>
      </bpmn:extensionElements>
      <bpmn:incoming>Flow_4</bpmn:incoming>
      <bpmn:outgoing>Flow_5</bpmn:outgoing>
      <bpmn:script>return 1;</bpmn:script>
    </bpmn:scriptTask>`,
    )
    .replace(
        '<bpmn:sequenceFlow id="Flow_4" name="No" sourceRef="Gateway_1" targetRef="Task_2" />',
        `<bpmn:sequenceFlow id="Flow_4" name="No" sourceRef="Gateway_1" targetRef="Task_2">
      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">\${!approved}</bpmn:conditionExpression>
    </bpmn:sequenceFlow>`,
    );

/**
 * A pool whose events reference a message, a signal, an error and an
 * escalation, with a data object and a data store outside the pool: elements
 * with a name that nothing on the canvas draws, and the one shape whose canvas
 * parent the import picks by its position.
 */
export const REFERENCES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Definitions_2" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.21.0">
  <bpmn:collaboration id="Collaboration_2">
    <bpmn:participant id="Pool_2" name="Pool" processRef="Process_2" />
  </bpmn:collaboration>
  <bpmn:process id="Process_2" name="Old process" isExecutable="true">
    <bpmn:startEvent id="Start_2" name="Start">
      <bpmn:messageEventDefinition id="MessageDefinition_1" messageRef="Message_1" />
    </bpmn:startEvent>
    <bpmn:intermediateThrowEvent id="Signal_Throw" name="Signal">
      <bpmn:signalEventDefinition id="SignalDefinition_1" signalRef="Signal_1" />
    </bpmn:intermediateThrowEvent>
    <bpmn:intermediateThrowEvent id="Escalation_Throw" name="Escalate">
      <bpmn:escalationEventDefinition id="EscalationDefinition_1" escalationRef="Escalation_1" />
    </bpmn:intermediateThrowEvent>
    <bpmn:endEvent id="Error_End" name="Fail">
      <bpmn:errorEventDefinition id="ErrorDefinition_1" errorRef="Error_1" />
    </bpmn:endEvent>
    <bpmn:dataObjectReference id="DataRef_1" name="Order file" dataObjectRef="DataObject_1" />
    <bpmn:dataObject id="DataObject_1" name="Old data" />
    <bpmn:dataStoreReference id="Store_1" name="Store" />
  </bpmn:process>
  <bpmn:message id="Message_1" name="Old message" />
  <bpmn:signal id="Signal_1" name="Old signal" />
  <bpmn:error id="Error_1" name="Old error" />
  <bpmn:escalation id="Escalation_1" name="Old escalation" />
  <bpmndi:BPMNDiagram id="Diagram_2">
    <bpmndi:BPMNPlane id="Plane_2" bpmnElement="Collaboration_2">
      <bpmndi:BPMNShape id="Pool_2_di" bpmnElement="Pool_2" isHorizontal="true">
        <dc:Bounds x="100" y="50" width="600" height="250" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Start_2_di" bpmnElement="Start_2">
        <dc:Bounds x="182" y="152" width="36" height="36" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="188" y="195" width="24" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Signal_Throw_di" bpmnElement="Signal_Throw">
        <dc:Bounds x="282" y="152" width="36" height="36" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="284" y="195" width="32" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Escalation_Throw_di" bpmnElement="Escalation_Throw">
        <dc:Bounds x="382" y="152" width="36" height="36" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="378" y="195" width="44" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Error_End_di" bpmnElement="Error_End">
        <dc:Bounds x="482" y="152" width="36" height="36" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="490" y="195" width="20" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="DataRef_1_di" bpmnElement="DataRef_1">
        <dc:Bounds x="582" y="145" width="36" height="50" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="575" y="202" width="50" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Store_1_di" bpmnElement="Store_1">
        <dc:Bounds x="805" y="145" width="50" height="50" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="816" y="202" width="28" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const DATA_HEAD = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Definitions_R" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.21.0">`;

/** A pool with two lanes; both tasks read one data object, whose associations the import draws on the root. */
export const DATA_ASSOCIATIONS_XML = `${DATA_HEAD}
  <bpmn:collaboration id="Collaboration_R">
    <bpmn:participant id="Pool_R" name="Pool" processRef="Process_R" />
  </bpmn:collaboration>
  <bpmn:process id="Process_R" isExecutable="true">
    <bpmn:laneSet id="LaneSet_R">
      <bpmn:lane id="Lane_A" name="Upper">
        <bpmn:flowNodeRef>Task_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_2</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_B" name="Lower" />
    </bpmn:laneSet>
    <bpmn:task id="Task_1" name="First">
      <bpmn:property id="Property_1" name="__targetRef_placeholder" />
      <bpmn:dataInputAssociation id="DIA_1">
        <bpmn:sourceRef>DataRef_1</bpmn:sourceRef>
        <bpmn:targetRef>Property_1</bpmn:targetRef>
      </bpmn:dataInputAssociation>
    </bpmn:task>
    <bpmn:task id="Task_2" name="Second">
      <bpmn:property id="Property_2" name="__targetRef_placeholder" />
      <bpmn:dataInputAssociation id="DIA_2">
        <bpmn:sourceRef>DataRef_1</bpmn:sourceRef>
        <bpmn:targetRef>Property_2</bpmn:targetRef>
      </bpmn:dataInputAssociation>
    </bpmn:task>
    <bpmn:dataObjectReference id="DataRef_1" name="File" dataObjectRef="DataObject_1" />
    <bpmn:dataObject id="DataObject_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_R">
    <bpmndi:BPMNPlane id="Plane_R" bpmnElement="Collaboration_R">
      <bpmndi:BPMNShape id="Pool_R_di" bpmnElement="Pool_R" isHorizontal="true">
        <dc:Bounds x="100" y="60" width="700" height="400" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_A_di" bpmnElement="Lane_A" isHorizontal="true">
        <dc:Bounds x="130" y="60" width="670" height="200" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_B_di" bpmnElement="Lane_B" isHorizontal="true">
        <dc:Bounds x="130" y="260" width="670" height="200" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">
        <dc:Bounds x="200" y="120" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2">
        <dc:Bounds x="500" y="120" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="DataRef_1_di" bpmnElement="DataRef_1">
        <dc:Bounds x="382" y="175" width="36" height="50" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="389" y="232" width="21" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="DIA_1_di" bpmnElement="DIA_1">
        <di:waypoint x="382" y="200" />
        <di:waypoint x="300" y="170" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="DIA_2_di" bpmnElement="DIA_2">
        <di:waypoint x="418" y="200" />
        <di:waypoint x="500" y="170" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

/**
 * A process without a pool: a data output association and a sequence flow
 * share the root, and a task's data input is drawn right after the task.
 */
export const PLAIN_DATA_XML = `${DATA_HEAD}
  <bpmn:process id="Process_P" isExecutable="true">
    <bpmn:task id="Task_1" name="First">
      <bpmn:outgoing>Flow_1</bpmn:outgoing>
      <bpmn:dataOutputAssociation id="DOA_1">
        <bpmn:targetRef>DataRef_1</bpmn:targetRef>
      </bpmn:dataOutputAssociation>
    </bpmn:task>
    <bpmn:task id="Task_2" name="Second">
      <bpmn:incoming>Flow_1</bpmn:incoming>
    </bpmn:task>
    <bpmn:task id="Task_3" name="Third">
      <bpmn:ioSpecification id="IoSpec_3">
        <bpmn:dataInput id="Input_3" name="Order" />
      </bpmn:ioSpecification>
    </bpmn:task>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_1" targetRef="Task_2" />
    <bpmn:dataObjectReference id="DataRef_1" name="File" dataObjectRef="DataObject_1" />
    <bpmn:dataObject id="DataObject_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_P">
    <bpmndi:BPMNPlane id="Plane_P" bpmnElement="Process_P">
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">
        <dc:Bounds x="200" y="120" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2">
        <dc:Bounds x="400" y="120" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_3_di" bpmnElement="Task_3">
        <dc:Bounds x="600" y="120" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Input_3_di" bpmnElement="Input_3">
        <dc:Bounds x="632" y="275" width="36" height="50" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="633" y="332" width="34" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="DataRef_1_di" bpmnElement="DataRef_1">
        <dc:Bounds x="232" y="275" width="36" height="50" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="239" y="332" width="21" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint x="300" y="160" />
        <di:waypoint x="400" y="160" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="DOA_1_di" bpmnElement="DOA_1">
        <di:waypoint x="250" y="200" />
        <di:waypoint x="250" y="275" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
