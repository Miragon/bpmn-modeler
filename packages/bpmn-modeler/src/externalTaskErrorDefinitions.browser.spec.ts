import Modeler from "bpmn-js/lib/Modeler";
import CamundaPlatformBehaviorsModule from "camunda-bpmn-js-behaviors/lib/camunda-platform";
import camundaModdle from "camunda-bpmn-moddle/resources/camunda.json";
import type CommandStack from "diagram-js/lib/command/CommandStack";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { ElementLike } from "diagram-js/lib/model/Types";
import type Selection from "diagram-js/lib/features/selection/Selection";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { tagAsCamunda7 } from "./__fixtures__/bpmnXml";
import { createModeler } from "./composition/createModeler";
import type { BpmnModeler } from "./composition/presets/bpmnModeler";
import { afterPaint, mountCanvas, mountWithPanel, removeMounts } from "./testing/surfaceMount";

const ERROR_DEFINITIONS = [
    `<camunda:errorEventDefinition id="Error_1" errorRef="Error_Mail" expression="\${errorCode == 404}" />`,
    `<camunda:errorEventDefinition id="Error_2" errorRef="Error_Mail" expression="\${errorCode == 500}" />`,
];

const EXTERNAL_TASK_XML = tagAsCamunda7(`<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:serviceTask id="Task_Mail" name="Mail" camunda:type="external" camunda:topic="mail">
      <bpmn:extensionElements>
        <camunda:properties>
          <camunda:property name="note" value="kept" />
        </camunda:properties>
        ${ERROR_DEFINITIONS.join("\n")}
      </bpmn:extensionElements>
    </bpmn:serviceTask>
  </bpmn:process>
  <bpmn:error id="Error_Mail" name="Mail failed" errorCode="MAIL" />
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_Mail_di" bpmnElement="Task_Mail">
        <dc:Bounds x="100" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`);

interface Modeling {
    updateProperties(element: ElementLike, properties: Record<string, unknown>): void;
    updateModdleProperties(
        element: ElementLike,
        moddleElement: object,
        properties: Record<string, unknown>,
    ): void;
}

const modelers: BpmnModeler[] = [];

afterEach(async () => {
    await afterPaint();
    modelers.splice(0).forEach((modeler) => modeler.destroy());
    removeMounts();
});

async function openExternalTask() {
    const { container, panel } = mountWithPanel();
    const modeler = await createModeler(container, {
        engine: "c7",
        propertiesPanel: { parent: panel },
        linting: false,
    });
    modelers.push(modeler);
    await modeler.loadDiagram(EXTERNAL_TASK_XML);
    const task = modeler.getService<ElementRegistry>("elementRegistry").get("Task_Mail")!;
    return { modeler, panel, task, modeling: modeler.getService<Modeling>("modeling") };
}

const errorDefinitionsIn = (xml: string): string[] =>
    xml.match(/<camunda:errorEventDefinition [^>]*>/g) ?? [];

const errorDefinitionsOf = async (modeler: BpmnModeler) =>
    errorDefinitionsIn(await modeler.exportDiagram());

async function openPanelGroup(panel: HTMLElement, groupId: string): Promise<HTMLElement> {
    const group = panel.querySelector<HTMLElement>(`[data-group-id="group-${groupId}"]`)!;
    const header = group.querySelector<HTMLElement>(".bio-properties-panel-group-header")!;
    if (!header.classList.contains("open")) {
        header.click();
        await afterPaint();
    }
    return group;
}

describe("the error definitions of a Camunda 7 external task", () => {
    it.each([
        { edit: "its name", properties: { name: "Send mail" } },
        { edit: "its topic", properties: { "camunda:topic": "letter" } },
        { edit: "its type to the same type", properties: { "camunda:type": "external" } },
    ])("stay after an edit of $edit", async ({ properties }) => {
        const { modeler, task, modeling } = await openExternalTask();

        modeling.updateProperties(task, properties);
        expect(await errorDefinitionsOf(modeler)).toEqual(ERROR_DEFINITIONS);

        modeling.updateModdleProperties(task, task.businessObject!, properties);
        expect(await errorDefinitionsOf(modeler)).toEqual(ERROR_DEFINITIONS);
    });

    it("stay after a character typed into the name in the properties panel", async () => {
        const { modeler, panel, task } = await openExternalTask();
        modeler.getService<Selection>("selection").select(task);
        await afterPaint();
        const general = await openPanelGroup(panel, "general");

        general.querySelector<HTMLElement>('[data-entry-id="name"] textarea')!.focus();
        await userEvent.keyboard("{End}s");
        modeler.flushPendingInput();

        expect(await modeler.exportDiagram()).toContain('name="Mails"');
        expect(await errorDefinitionsOf(modeler)).toEqual(ERROR_DEFINITIONS);
    });

    it("go when the properties panel gives the task another implementation", async () => {
        const { modeler, panel, task } = await openExternalTask();
        modeler.getService<Selection>("selection").select(task);
        await afterPaint();
        const before = await modeler.exportDiagram();
        const implementation = await openPanelGroup(panel, "CamundaPlatform__Implementation");

        await userEvent.selectOptions(implementation.querySelector("select")!, "class");

        const xml = await modeler.exportDiagram();
        expect(xml).toContain('camunda:class=""');
        expect(await errorDefinitionsOf(modeler)).toEqual([]);
        expect(xml).toContain('<camunda:property name="note" value="kept" />');

        modeler.getService<CommandStack>("commandStack").undo();
        expect(await modeler.exportDiagram()).toBe(before);
    });

    it.each(["camunda:type", "type"])("go when an edit removes the task's %s", async (name) => {
        const { modeler, task, modeling } = await openExternalTask();

        modeling.updateProperties(task, { [name]: undefined });

        expect(await errorDefinitionsOf(modeler)).toEqual([]);
    });

    it("are lost on a rename with camunda-bpmn-js-behaviors alone, so our behaviour is still needed", async () => {
        const upstream = new Modeler({
            container: mountCanvas(),
            additionalModules: [CamundaPlatformBehaviorsModule],
            moddleExtensions: { camunda: camundaModdle as object },
        });
        await upstream.importXML(EXTERNAL_TASK_XML);
        const task = upstream.get<ElementRegistry>("elementRegistry").get("Task_Mail")!;

        upstream.get<Modeling>("modeling").updateProperties(task, { name: "Send mail" });

        const { xml } = await upstream.saveXML();
        upstream.destroy();
        expect(errorDefinitionsIn(xml!)).toEqual([]);
    });
});
