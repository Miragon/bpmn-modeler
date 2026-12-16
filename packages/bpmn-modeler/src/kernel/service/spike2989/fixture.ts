/*
 * SPIKE #2989 stage 2 (not for merge): a C7 diagram with a main row, a side
 * branch, an unrelated row and a sub-process, so a peer's change can hit an
 * element no undo entry holds, one an entry holds, or a neighbour or parent.
 *
 *   Start_1 → Task_A → Task_B → Task_C → Task_D → Task_E → End_1 ("End")
 *                                          ↓
 *                                        Task_G → End_2
 *   Task_F → Task_H      Task_K → Task_R
 *   SubProcess_S [ Task_S1 → Task_S2 ]
 */

const shape = (id: string, x: number, y: number, width = 100, height = 80, extra = "") =>
    `      <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"${extra}><dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}" /></bpmndi:BPMNShape>`;

const edge = (id: string, points: [number, number][]) =>
    `      <bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${points
        .map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`)
        .join("")}</bpmndi:BPMNEdge>`;

const task = (id: string, incoming: string[], outgoing: string[]) =>
    `    <bpmn:task id="${id}" name="${id.replace("Task_", "")}">${incoming
        .map((flow) => `<bpmn:incoming>${flow}</bpmn:incoming>`)
        .join(
            "",
        )}${outgoing.map((flow) => `<bpmn:outgoing>${flow}</bpmn:outgoing>`).join("")}</bpmn:task>`;

const flow = (id: string, source: string, target: string) =>
    `    <bpmn:sequenceFlow id="${id}" sourceRef="${source}" targetRef="${target}" />`;

export const FIXTURE_XML = `<?xml version="1.0" encoding="UTF-8"?>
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
    <bpmn:subProcess id="SubProcess_S" name="S">
${task("Task_S1", [], ["Flow_S12"]).replace(/^ {4}/, "      ")}
${task("Task_S2", ["Flow_S12"], []).replace(/^ {4}/, "      ")}
  ${flow("Flow_S12", "Task_S1", "Task_S2")}
    </bpmn:subProcess>
${flow("Flow_SA", "Start_1", "Task_A")}
${flow("Flow_AB", "Task_A", "Task_B")}
${flow("Flow_BC", "Task_B", "Task_C")}
${flow("Flow_CD", "Task_C", "Task_D")}
${flow("Flow_DE", "Task_D", "Task_E")}
${flow("Flow_EEnd", "Task_E", "End_1")}
${flow("Flow_DG", "Task_D", "Task_G")}
${flow("Flow_GEnd2", "Task_G", "End_2")}
${flow("Flow_FH", "Task_F", "Task_H")}
${flow("Flow_KR", "Task_K", "Task_R")}
  </bpmn:process>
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
${shape("SubProcess_S", 180, 520, 400, 200, ' isExpanded="true"')}
${shape("Task_S1", 220, 580)}
${shape("Task_S2", 400, 580)}
${edge("Flow_SA", [
    [136, 120],
    [180, 120],
])}
${edge("Flow_AB", [
    [280, 120],
    [330, 120],
])}
${edge("Flow_BC", [
    [430, 120],
    [480, 120],
])}
${edge("Flow_CD", [
    [580, 120],
    [630, 120],
])}
${edge("Flow_DE", [
    [730, 120],
    [780, 120],
])}
${edge("Flow_EEnd", [
    [880, 120],
    [932, 120],
])}
${edge("Flow_DG", [
    [680, 160],
    [680, 230],
])}
${edge("Flow_GEnd2", [
    [730, 270],
    [782, 270],
])}
${edge("Flow_FH", [
    [280, 420],
    [330, 420],
])}
${edge("Flow_KR", [
    [580, 420],
    [630, 420],
])}
${edge("Flow_S12", [
    [320, 620],
    [400, 620],
])}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
