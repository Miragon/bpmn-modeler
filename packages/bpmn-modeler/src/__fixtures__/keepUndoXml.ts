/**
 * A C7 diagram in which each kind of local edit has elements of its own, so a
 * peer's change can hit an element no undo step holds, one a step holds, or
 * a neighbour of one.
 *
 *   Start_1 → Task_A → Task_B → Task_C → Task_D → Task_E → End_1 ("End")
 *                                          ↓
 *                                        Task_G → End_2
 *   Task_F → Task_H    Task_K → Task_R    Task_W → Task_X    Task_Z (Boundary_Z on its border)
 *   SubProcess_S [ Task_S1 → Task_S2, Task_S3 ]    Group_1 ("Team")    Task_V
 */

const shape = (id: string, x: number, y: number, width = 100, height = 80, extra = "") =>
    `      <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"${extra}><dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}" /></bpmndi:BPMNShape>`;

const edge = (id: string, points: readonly (readonly [number, number])[]) =>
    `      <bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${points
        .map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`)
        .join("")}</bpmndi:BPMNEdge>`;

const task = (id: string, incoming: readonly string[], outgoing: readonly string[]) =>
    `    <bpmn:task id="${id}" name="${id.replace("Task_", "")}">${[
        ...incoming.map((flow) => `<bpmn:incoming>${flow}</bpmn:incoming>`),
        ...outgoing.map((flow) => `<bpmn:outgoing>${flow}</bpmn:outgoing>`),
    ].join("")}</bpmn:task>`;

const FLOWS: readonly (readonly [string, string, string])[] = [
    ["Flow_SA", "Start_1", "Task_A"],
    ["Flow_AB", "Task_A", "Task_B"],
    ["Flow_BC", "Task_B", "Task_C"],
    ["Flow_CD", "Task_C", "Task_D"],
    ["Flow_DE", "Task_D", "Task_E"],
    ["Flow_EEnd", "Task_E", "End_1"],
    ["Flow_DG", "Task_D", "Task_G"],
    ["Flow_GEnd2", "Task_G", "End_2"],
    ["Flow_FH", "Task_F", "Task_H"],
    ["Flow_KR", "Task_K", "Task_R"],
    ["Flow_WX", "Task_W", "Task_X"],
];

const EDGES: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
    Flow_SA: [
        [136, 120],
        [180, 120],
    ],
    Flow_AB: [
        [280, 120],
        [330, 120],
    ],
    Flow_BC: [
        [430, 120],
        [480, 120],
    ],
    Flow_CD: [
        [580, 120],
        [630, 120],
    ],
    Flow_DE: [
        [730, 120],
        [780, 120],
    ],
    Flow_EEnd: [
        [880, 120],
        [932, 120],
    ],
    Flow_DG: [
        [680, 160],
        [680, 230],
    ],
    Flow_GEnd2: [
        [730, 270],
        [782, 270],
    ],
    Flow_FH: [
        [280, 420],
        [330, 420],
    ],
    Flow_KR: [
        [580, 420],
        [630, 420],
    ],
    Flow_WX: [
        [880, 420],
        [930, 420],
    ],
    Flow_S12: [
        [320, 620],
        [400, 620],
    ],
};

export const KEEP_UNDO_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.24.0">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:startEvent id="Start_1"><bpmn:outgoing>Flow_SA</bpmn:outgoing></bpmn:startEvent>
${task("Task_A", ["Flow_SA"], ["Flow_AB"])}
${task("Task_B", ["Flow_AB"], ["Flow_BC"])}
${task("Task_C", ["Flow_BC"], ["Flow_CD"])}
${task("Task_D", ["Flow_CD"], ["Flow_DE", "Flow_DG"])}
${task("Task_E", ["Flow_DE"], ["Flow_EEnd"])}
    <bpmn:endEvent id="End_1" name="End"><bpmn:incoming>Flow_EEnd</bpmn:incoming></bpmn:endEvent>
${task("Task_G", ["Flow_DG"], ["Flow_GEnd2"])}
    <bpmn:endEvent id="End_2"><bpmn:incoming>Flow_GEnd2</bpmn:incoming></bpmn:endEvent>
${task("Task_F", [], ["Flow_FH"])}
${task("Task_H", ["Flow_FH"], [])}
${task("Task_K", [], ["Flow_KR"])}
${task("Task_R", ["Flow_KR"], [])}
${task("Task_W", [], ["Flow_WX"])}
${task("Task_X", ["Flow_WX"], [])}
${task("Task_Z", [], [])}
    <bpmn:boundaryEvent id="Boundary_Z" attachedToRef="Task_Z" />
${task("Task_V", [], [])}
    <bpmn:subProcess id="SubProcess_S" name="S">
  ${task("Task_S1", [], ["Flow_S12"])}
  ${task("Task_S2", ["Flow_S12"], [])}
  ${task("Task_S3", [], [])}
      <bpmn:sequenceFlow id="Flow_S12" sourceRef="Task_S1" targetRef="Task_S2" />
    </bpmn:subProcess>
${FLOWS.map(([id, source, target]) => `    <bpmn:sequenceFlow id="${id}" sourceRef="${source}" targetRef="${target}" />`).join("\n")}
    <bpmn:group id="Group_1" categoryValueRef="CategoryValue_1" />
  </bpmn:process>
  <bpmn:category id="Category_1">
    <bpmn:categoryValue id="CategoryValue_1" value="Team" />
  </bpmn:category>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
${shape("Start_1", 100, 102, 36, 36)}
${shape("Task_A", 180, 80)}
${shape("Task_B", 330, 80)}
${shape("Task_C", 480, 80)}
${shape("Task_D", 630, 80)}
${shape("Task_E", 780, 80)}
      <bpmndi:BPMNShape id="End_1_di" bpmnElement="End_1"><dc:Bounds x="932" y="102" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="940" y="145" width="20" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
${shape("Task_G", 630, 230)}
${shape("End_2", 782, 252, 36, 36)}
${shape("Task_F", 180, 380)}
${shape("Task_H", 330, 380)}
${shape("Task_K", 480, 380)}
${shape("Task_R", 630, 380)}
${shape("Task_W", 780, 380)}
${shape("Task_X", 930, 380)}
${shape("Task_Z", 1080, 380)}
${shape("Boundary_Z", 1112, 442, 36, 36)}
${shape("Task_V", 1100, 560, 60, 40)}
${shape("SubProcess_S", 180, 520, 400, 200, ' isExpanded="true"')}
${shape("Task_S1", 220, 580)}
${shape("Task_S2", 400, 580)}
${shape("Task_S3", 510, 670, 60, 40)}
      <bpmndi:BPMNShape id="Group_1_di" bpmnElement="Group_1"><dc:Bounds x="660" y="520" width="300" height="200" /><bpmndi:BPMNLabel><dc:Bounds x="795" y="527" width="30" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
${Object.entries(EDGES)
    .map(([id, points]) => edge(id, points))
    .join("\n")}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
