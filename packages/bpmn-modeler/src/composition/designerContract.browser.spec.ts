import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClipboardBridge } from "@miragon/bpmn-modeler-clipboard";

import type { DesignerOptions } from "../design/port/publicApi";
import type { LostEditReport } from "../kernel/domain/lostEdit";
import type { SurfaceLossOptions } from "../kernel/port/surfaceLossOptions";
import { createDesigner } from "./createDesigner";
import type { BpmnDesigner } from "./presets/bpmnDesigner";
import { START_EVENT_XML } from "../__fixtures__/bpmnXml";
import { mountWithPanel, removeMounts, trackDocumentListeners } from "../testing/surfaceMount";

const CALL_ACTIVITY_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:callActivity id="Call_1" calledElement="Invoice_Process" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Call_1_di" bpmnElement="Call_1">
        <dc:Bounds x="200" y="100" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

const QNAME_CALL_ACTIVITY_XML = CALL_ACTIVITY_XML.replace(
    'targetNamespace="http://bpmn.io/schema/bpmn">',
    `targetNamespace="urn:example:caller" xmlns:child="urn:example:child">
  <bpmn:import namespace="urn:example:child" location="target.bpmn" importType="http://www.omg.org/spec/BPMN/20100524/MODEL" />`,
).replace('calledElement="Invoice_Process"', 'calledElement="child:Process_Target"');

interface ContextPadService {
    getEntries(
        element: unknown,
    ): Record<string, { action: { click(event: Event, element: unknown): void } }>;
}

interface CopyPasteService {
    copy(elements: unknown[]): unknown;
}

/**
 * The designer's runtime contract — editable services present, Camunda
 * services absent, panel rendered, host ports and clipboard bridge wired.
 * Needs a real bpmn-js instance;
 * the factory's failure paths stay covered by the jsdom
 * `createDesigner.spec.ts`.
 */

let designer: BpmnDesigner | undefined;
afterEach(() => {
    designer?.destroy();
    designer = undefined;
    removeMounts();
});

describe("createDesigner (runtime contract)", () => {
    it("exposes the editable core services (inverse of the viewer's readonly proof)", async () => {
        const { container, panel } = mountWithPanel();
        designer = await createDesigner(container, { propertiesPanel: { parent: panel } });
        // The panel attaches on import, so give it a diagram to render against.
        await designer.newDiagram();

        // Editable: the modelling services a viewer never registers ARE present.
        expect(designer.getService("modeling")).toBeDefined();
        expect(designer.getService("commandStack")).toBeDefined();
        // Engine-neutral: none of the Camunda services are registered.
        expect(() => designer!.getService("elementTemplates")).toThrow();
        expect(() => designer!.getService("transactionBoundaries")).toThrow();
        // The panel renders under the supplied parent.
        expect(panel.querySelector(".bio-properties-panel")).not.toBeNull();

        designer.destroy();
        designer = undefined;
    });

    it("offers model navigation for a call activity when the host supplies the port", async () => {
        const openReference = vi.fn();
        const { container, panel } = mountWithPanel();
        designer = await createDesigner(container, {
            propertiesPanel: { parent: panel },
            linting: false,
            capabilities: { modelNavigation: { openReference } },
        });
        await designer.loadDiagram(CALL_ACTIVITY_XML);
        const callActivity = designer.getService("elementRegistry").get("Call_1");

        const entries = designer
            .getService<ContextPadService>("contextPad")
            .getEntries(callActivity);
        entries["navigate-to-referenced-model"].action.click(new MouseEvent("click"), callActivity);

        expect(openReference).toHaveBeenCalledExactlyOnceWith({
            id: "Invoice_Process",
            kind: "process",
        });
    });

    it("navigates a QName calledElement to its local id in the bound namespace", async () => {
        const openReference = vi.fn();
        const { container, panel } = mountWithPanel();
        designer = await createDesigner(container, {
            propertiesPanel: { parent: panel },
            linting: false,
            capabilities: { modelNavigation: { openReference } },
        });
        await designer.loadDiagram(QNAME_CALL_ACTIVITY_XML);
        const callActivity = designer.getService("elementRegistry").get("Call_1");

        const entries = designer
            .getService<ContextPadService>("contextPad")
            .getEntries(callActivity);
        entries["navigate-to-referenced-model"].action.click(new MouseEvent("click"), callActivity);

        expect(openReference).toHaveBeenCalledExactlyOnceWith({
            id: "Process_Target",
            kind: "process",
            namespace: "urn:example:child",
        });
    });

    it("copies through a host clipboard bridge and releases its document listeners", async () => {
        const tracker = trackDocumentListeners("copy");
        let clipboardText = "";
        const bridge: ClipboardBridge = {
            requestClipboard: () => Promise.resolve(clipboardText),
            writeClipboard: (text) => {
                clipboardText = text;
            },
        };
        const { container, panel } = mountWithPanel();
        designer = await createDesigner(container, {
            propertiesPanel: { parent: panel },
            linting: false,
            clipboard: { bridge },
        });
        await designer.loadDiagram(START_EVENT_XML);

        const startEvent = designer.getService("elementRegistry").get("StartEvent_1");
        designer.getService<CopyPasteService>("copyPaste").copy([startEvent]);
        expect(clipboardText).toContain("bpmn-js-clip----");

        designer.destroy();
        designer = undefined;
        const { added, removed } = tracker.counts();
        tracker.restore();
        expect(added).toBeGreaterThan(0);
        expect(removed).toBe(added);
    });

    it("hands a command that throws to the in-repo lost-edit sink", async () => {
        const { container, panel } = mountWithPanel();
        const lost: LostEditReport[] = [];
        const options: DesignerOptions & SurfaceLossOptions = {
            propertiesPanel: { parent: panel },
            onEditLost: (report) => lost.push(report),
        };
        designer = await createDesigner(container, options);
        await designer.loadDiagram(START_EVENT_XML);
        const commandStack = designer.getService<{
            registerHandler(command: string, handler: new () => object): void;
            execute(command: string, context: object): void;
        }>("commandStack");
        commandStack.registerHandler(
            "test.throw",
            class {
                execute(): never {
                    throw new Error("thrown");
                }
            },
        );

        expect(() => commandStack.execute("test.throw", {})).toThrow("thrown");

        expect(lost.map(({ edit, reason }) => ({ edit, reason }))).toEqual([
            { edit: "command", reason: "commandFailed" },
        ]);
    });
});
