import { afterEach, describe, expect, it } from "vitest";

import "./styles/themes.css";

import { createModeler } from "./composition/createModeler";
import type { BpmnModeler } from "./composition/presets/bpmnModeler";
import { mountWithPanel, removeMounts } from "./testing/surfaceMount";

// Default paint, a user's colours, an external label, a flow with its marker, a filled throw marker,
// an unfilled group and an annotation: every kind of paint the dark sheets recolour or must leave alone.
const FIXTURE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:bioc="http://bpmn.io/schema/bpmn/biocolor/1.0" xmlns:color="http://www.omg.org/spec/BPMN/non-normative/color/1.0" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:startEvent id="Start" name="Order received" />
    <bpmn:task id="Plain" name="Check order" />
    <bpmn:task id="Coloured" name="Ship order" />
    <bpmn:intermediateThrowEvent id="Throw" name="Shipped">
      <bpmn:messageEventDefinition id="Message_1" />
    </bpmn:intermediateThrowEvent>
    <bpmn:endEvent id="End" />
    <bpmn:textAnnotation id="Note"><bpmn:text>Only paid orders</bpmn:text></bpmn:textAnnotation>
    <bpmn:association id="Note_Link" sourceRef="Plain" targetRef="Note" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start" targetRef="Plain" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Plain" targetRef="Coloured" />
    <bpmn:sequenceFlow id="Flow_3" sourceRef="Coloured" targetRef="Throw" />
    <bpmn:sequenceFlow id="Flow_4" sourceRef="Throw" targetRef="End" />
  </bpmn:process>
  <bpmn:group id="Group_1" />
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Start_di" bpmnElement="Start"><dc:Bounds x="152" y="182" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="131" y="225" width="78" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Plain_di" bpmnElement="Plain"><dc:Bounds x="250" y="160" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Coloured_di" bpmnElement="Coloured" bioc:stroke="#1e88e5" bioc:fill="#bbdefb" color:background-color="#bbdefb" color:border-color="#1e88e5"><dc:Bounds x="410" y="160" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Throw_di" bpmnElement="Throw"><dc:Bounds x="572" y="182" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="568" y="225" width="44" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="End_di" bpmnElement="End"><dc:Bounds x="672" y="182" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Note_di" bpmnElement="Note"><dc:Bounds x="350" y="60" width="120" height="40" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Group_1_di" bpmnElement="Group_1"><dc:Bounds x="230" y="140" width="300" height="120" /></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Note_Link_di" bpmnElement="Note_Link"><di:waypoint x="330" y="160" /><di:waypoint x="380" y="100" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1"><di:waypoint x="188" y="200" /><di:waypoint x="250" y="200" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2"><di:waypoint x="350" y="200" /><di:waypoint x="410" y="200" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_3_di" bpmnElement="Flow_3"><di:waypoint x="510" y="200" /><di:waypoint x="572" y="200" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_4_di" bpmnElement="Flow_4"><di:waypoint x="608" y="200" /><di:waypoint x="672" y="200" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

interface ToggleMode {
    toggleMode(active: boolean): void;
}

const handles: BpmnModeler[] = [];

/** `svg` with the random marker and grid ids numbered in order, so two instances compare. */
function withStableIds(svg: string): string {
    const numbers = new Map<string, number>();
    return svg.replace(/(marker|djs-grid-pattern)-[0-9a-z]+/g, (id, kind: string) => {
        if (!numbers.has(id)) numbers.set(id, numbers.size);
        return `${kind}-${numbers.get(id)}`;
    });
}

const exportedSvg = async (handle: BpmnModeler) => withStableIds(await handle.getDiagramSvg());

afterEach(() => {
    handles.splice(0).forEach((handle) => handle.destroy());
    removeMounts();
});

async function openIn(theme: "light" | "dark"): Promise<BpmnModeler> {
    const { container, panel } = mountWithPanel(1000, 600);
    const handle = await createModeler(container, {
        engine: "c7",
        propertiesPanel: { parent: panel },
        theme,
    });
    handles.push(handle);
    await handle.loadDiagram(FIXTURE_XML);
    return handle;
}

// The design system's acceptance test: the mode lives in CSS only, so an export never changes with it.
describe("an exported diagram", () => {
    it("is byte-identical whether the modeler draws light or dark", async () => {
        const [light, dark] = await Promise.all([openIn("light"), openIn("dark")]);

        const [lightSvg, darkSvg] = await Promise.all([exportedSvg(light), exportedSvg(dark)]);

        expect(darkSvg).toBe(lightSvg);
        expect(lightSvg).not.toMatch(/var\(|--modeler-|data-bpmn-/);
    });

    // Token simulation reads its element colours from CSS once and writes them into the diagram.
    it("stays byte-identical while token simulation repaints a modeler created dark", async () => {
        const [light, dark] = await Promise.all([openIn("light"), openIn("dark")]);
        for (const handle of [light, dark]) {
            handle.getService<ToggleMode>("toggleMode").toggleMode(true);
        }

        expect(await exportedSvg(dark)).toBe(await exportedSvg(light));
        expect(await dark.exportDiagram()).toBe(await light.exportDiagram());
    });
});
