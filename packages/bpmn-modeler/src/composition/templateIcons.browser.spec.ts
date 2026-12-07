import { afterEach, describe, expect, it } from "vitest";

import { openPane, destroyPanes } from "../diff/__fixtures__/diffPane";
import { mountCanvas, mountWithPanel, removeMounts } from "../testing/surfaceMount";
import { createDesigner } from "./createDesigner";
import { createModeler } from "./createModeler";
import { createViewer } from "./createViewer";

const TEMPLATE_ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";

const C8_TEMPLATED_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.6.0">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:serviceTask id="Task_Templated" zeebe:modelerTemplate="io.example.rest" zeebe:modelerTemplateVersion="1" zeebe:modelerTemplateIcon="${TEMPLATE_ICON}" />
    <bpmn:serviceTask id="Task_Plain" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_Templated_di" bpmnElement="Task_Templated">
        <dc:Bounds x="100" y="100" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Plain_di" bpmnElement="Task_Plain">
        <dc:Bounds x="300" y="100" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

const UNTAGGED_XML = C8_TEMPLATED_XML.replace(
    ' modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.6.0"',
    "",
);

interface OpenedSurface {
    container: HTMLElement;
    destroy(): void;
}

const opened: OpenedSurface[] = [];

afterEach(() => {
    opened.splice(0).forEach((surface) => surface.destroy());
    destroyPanes();
    removeMounts();
});

async function viewMode(): Promise<HTMLElement> {
    const container = mountCanvas();
    const viewer = await createViewer(container);
    opened.push({ container, destroy: () => viewer.destroy() });
    await viewer.loadDiagram(C8_TEMPLATED_XML);
    return container;
}

async function designWithoutEngine(): Promise<HTMLElement> {
    const { container, panel } = mountWithPanel();
    const designer = await createDesigner(container, {
        propertiesPanel: { parent: panel },
        linting: false,
    });
    opened.push({ container, destroy: () => designer.destroy() });
    await designer.loadDiagram(UNTAGGED_XML);
    return container;
}

async function camunda8Editor(): Promise<HTMLElement> {
    const { container, panel } = mountWithPanel();
    const modeler = await createModeler(container, {
        engine: "c8",
        propertiesPanel: { parent: panel },
        linting: false,
    });
    opened.push({ container, destroy: () => modeler.destroy() });
    await modeler.loadDiagram(C8_TEMPLATED_XML);
    return container;
}

async function diffPane(): Promise<HTMLElement> {
    const { container, viewer } = openPane();
    await viewer.importXML(C8_TEMPLATED_XML);
    return container;
}

function iconsOf(container: HTMLElement, elementId: string): (string | null)[] {
    return [
        ...container.querySelectorAll(
            `.djs-shape[data-element-id="${elementId}"] .djs-visual image`,
        ),
    ].map((icon) => icon.getAttribute("href"));
}

describe.each([
    ["View mode", viewMode],
    ["Design without an execution platform", designWithoutEngine],
    ["the Camunda 8 editor", camunda8Editor],
    ["a diff pane", diffPane],
])("element template icons in %s", (_surface, open) => {
    it("draws the icon a Camunda 8 model stores on a templated element, once", async () => {
        const container = await open();

        expect(iconsOf(container, "Task_Templated")).toEqual([TEMPLATE_ICON]);
    });

    it("draws no icon on an element without one", async () => {
        const container = await open();

        expect(iconsOf(container, "Task_Plain")).toEqual([]);
    });
});
