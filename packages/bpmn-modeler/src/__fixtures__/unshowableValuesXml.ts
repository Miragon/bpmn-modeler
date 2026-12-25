/**
 * Values the panel's controls cannot show as they are stored: line breaks in a
 * single-line input, CRLF and edge whitespace in any text control, a text in a
 * number input or a checkbox.
 */
import { tagAsCamunda7, tagAsCamunda8 } from "./bpmnXml";

function serviceTask(attributes: string, extensions: string): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" name="Order&#10;process " isExecutable="true">
    <bpmn:serviceTask id="Task_1" name="Load&#10;users " ${attributes}>
      <bpmn:documentation>Reads the active users.
</bpmn:documentation>
      <bpmn:extensionElements>${extensions}</bpmn:extensionElements>
    </bpmn:serviceTask>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">
        <dc:Bounds x="200" y="120" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}

export const DESIGN_UNSHOWABLE_XML = serviceTask("", "");

export const C7_UNSHOWABLE_XML = tagAsCamunda7(
    serviceTask(
        'camunda:expression="${users.find(status,&#10;  \'active\')}" camunda:resultVariable="users "',
        `
        <camunda:inputOutput>
          <camunda:inputParameter name="query">SELECT id
FROM users
</camunda:inputParameter>
          <camunda:inputParameter name="script"><camunda:script scriptFormat="groovy">
return 1
</camunda:script></camunda:inputParameter>
        </camunda:inputOutput>
        <camunda:properties><camunda:property name="note" value="first&#10;second" /></camunda:properties>`,
    ),
);

export const C8_UNSHOWABLE_XML = tagAsCamunda8(
    serviceTask(
        "",
        `
        <zeebe:taskDefinition type="load&#10;users" retries=" 3 " />
        <zeebe:ioMapping>
          <zeebe:input source="SELECT id&#10;FROM users" target="query" />
          <zeebe:output source="=a&#10;+ b" target="sum " />
        </zeebe:ioMapping>
        <zeebe:taskHeaders><zeebe:header key="note&#10;1" value="first&#13;&#10;second" /></zeebe:taskHeaders>`,
    ),
);

export const C8_TEMPLATE_UNSHOWABLE_XML = tagAsCamunda8(
    serviceTask(
        'zeebe:modelerTemplate="example.query" zeebe:modelerTemplateVersion="1"',
        `
        <zeebe:taskDefinition type="example:query" />
        <zeebe:ioMapping>
          <zeebe:input source="SELECT id&#10;FROM users" target="string" />
          <zeebe:input source="SELECT id&#10;FROM users" target="stringOrFeel" />
          <zeebe:input source=" first&#13;&#10;second&#10;" target="text" />
          <zeebe:input source=" first&#13;&#10;second&#10;" target="textOrFeel" />
          <zeebe:input source="5" target="number" />
          <zeebe:input source="\${secrets.limit}" target="numberText" />
          <zeebe:input source="\${secrets.enabled}" target="boolean" />
        </zeebe:ioMapping>`,
    ),
);

function inputProperty(name: string, type: string, feel?: "optional"): object {
    return { label: name, type, feel, binding: { type: "zeebe:input", name } };
}

export const C8_QUERY_TEMPLATE = {
    $schema: "https://unpkg.com/@camunda/zeebe-element-templates-json-schema/resources/schema.json",
    id: "example.query",
    name: "Query",
    version: 1,
    appliesTo: ["bpmn:ServiceTask"],
    properties: [
        {
            type: "Hidden",
            value: "example:query",
            binding: { type: "zeebe:taskDefinition", property: "type" },
        },
        inputProperty("string", "String"),
        inputProperty("stringOrFeel", "String", "optional"),
        inputProperty("text", "Text"),
        inputProperty("textOrFeel", "Text", "optional"),
        inputProperty("number", "Number", "optional"),
        inputProperty("numberText", "Number", "optional"),
        inputProperty("boolean", "Boolean", "optional"),
    ],
};
