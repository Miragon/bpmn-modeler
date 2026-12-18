// Orca's Implement surface on a model whose task carries a template Orca never loads.
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import type { SurfaceHandle } from "@miragon/bpmn-modeler/mode";
import { editingLockOf } from "@miragon/bpmn-modeler/unpublished-editing";

import { type BpmnCanvas, type BpmnCanvasOptions, createBpmnCanvas } from "./bpmnCanvas";

const clipboardWrites = vi.hoisted((): string[] => []);
vi.mock("./memoryClipboard", () => ({
    memoryClipboard: () => ({
        requestClipboard: () => Promise.resolve(clipboardWrites.at(-1) ?? ""),
        writeClipboard: (text: string) => {
            clipboardWrites.push(text);
        },
    }),
}));

const DIAGRAM = `<bpmndi:BPMNDiagram id="Diagram_1"><bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">
    <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="160" y="120" width="100" height="80" /></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>`;

const NAMESPACES =
    'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" ' +
    'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" ' +
    'xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" ' +
    'xmlns:modeler="http://camunda.org/schema/modeler/1.0" ' +
    'id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn"';

const C7_TEMPLATED = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NAMESPACES} xmlns:camunda="http://camunda.org/schema/1.0/bpmn" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.22.0">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:serviceTask id="Task_1" name="Send mail" camunda:modelerTemplate="io.example.mail" camunda:modelerTemplateVersion="1" camunda:class="com.example.Mail" />
  </bpmn:process>
  ${DIAGRAM}
</bpmn:definitions>`;

const TEMPLATE_ICON =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'%3E%3C/svg%3E";

const C8_TEMPLATED = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NAMESPACES} xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.6.0">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:serviceTask id="Task_1" name="Call REST" zeebe:modelerTemplate="io.example.rest" zeebe:modelerTemplateVersion="1" zeebe:modelerTemplateIcon="${TEMPLATE_ICON}">
      <bpmn:extensionElements><zeebe:taskDefinition type="io.camunda:http-json:1" /></bpmn:extensionElements>
    </bpmn:serviceTask>
  </bpmn:process>
  ${DIAGRAM}
</bpmn:definitions>`;

const ENGINES = [
    {
        engine: "c7",
        xml: C7_TEMPLATED,
        prefix: "camunda",
        engineGroups: ["group-CamundaPlatform__Implementation", "group-CamundaPlatform__Input"],
    },
    {
        engine: "c8",
        xml: C8_TEMPLATED,
        prefix: "zeebe",
        engineGroups: ["group-taskDefinition", "group-inputs", "group-headers"],
    },
] as const;

const PLATFORM_ATTRIBUTES = {
    c7: 'xmlns:camunda="http://camunda.org/schema/1.0/bpmn" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.22.0"',
    c8: 'xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.6.0"',
};

function definitions(
    engine: keyof typeof PLATFORM_ATTRIBUTES,
    body: string,
    shapes: string,
): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NAMESPACES} ${PLATFORM_ATTRIBUTES[engine]}>
  ${body}
  <bpmndi:BPMNDiagram id="Diagram_1"><bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">${shapes}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}

const EVENT_SHAPE = (id: string) =>
    `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"><dc:Bounds x="160" y="140" width="36" height="36" /></bpmndi:BPMNShape>`;

const C7_TEMPLATED_START = definitions(
    "c7",
    `<bpmn:process id="Process_1" isExecutable="true">
    <bpmn:startEvent id="Start_1" camunda:modelerTemplate="io.example.start" camunda:modelerTemplateVersion="2" camunda:initiator="starter" />
  </bpmn:process>`,
    EVENT_SHAPE("Start_1"),
);

const C8_WEBHOOK_START = definitions(
    "c8",
    `<bpmn:process id="Process_1" isExecutable="true">
    <bpmn:startEvent id="Start_1" zeebe:modelerTemplate="io.example.webhook" zeebe:modelerTemplateVersion="2" zeebe:modelerTemplateIcon="${TEMPLATE_ICON}">
      <bpmn:messageEventDefinition id="Definition_1" messageRef="Message_1" />
    </bpmn:startEvent>
  </bpmn:process>
  <bpmn:message id="Message_1" name="Webhook" zeebe:modelerTemplate="io.example.webhook" />`,
    EVENT_SHAPE("Start_1"),
);

const C8_SIGNAL_CATCH = definitions(
    "c8",
    `<bpmn:process id="Process_1" isExecutable="true">
    <bpmn:intermediateCatchEvent id="Catch_1" zeebe:modelerTemplate="io.example.signal" zeebe:modelerTemplateVersion="1">
      <bpmn:signalEventDefinition id="Definition_1" signalRef="Signal_1" />
    </bpmn:intermediateCatchEvent>
  </bpmn:process>
  <bpmn:signal id="Signal_1" name="Ready" zeebe:modelerTemplate="io.example.signal" />`,
    EVENT_SHAPE("Catch_1"),
);

const mounted: HTMLElement[] = [];

function mountCanvas(onSurfaceCreated?: BpmnCanvasOptions["onSurfaceCreated"]) {
    const container = document.createElement("div");
    container.style.cssText = "position:absolute;left:0;top:0;width:800px;height:600px";
    const panelParent = document.createElement("div");
    panelParent.style.cssText = "position:absolute;left:820px;top:0;width:320px";
    document.body.append(container, panelParent);
    mounted.push(container, panelParent);
    const canvas = createBpmnCanvas({
        container,
        panelParent,
        readOnly: false,
        theme: "light",
        onSurfaceCreated,
    });
    return { container, panelParent, canvas };
}

function elementGraphics(container: HTMLElement, id = "Task_1"): SVGGElement {
    return container.querySelector<SVGGElement>(`.djs-element[data-element-id="${id}"]`)!;
}

function panelGroups(panelParent: HTMLElement): (string | null)[] {
    return [...panelParent.querySelectorAll(".bio-properties-panel-group")].map((group) =>
        group.getAttribute("data-group-id"),
    );
}

// The bridged clipboard focuses the canvas a frame after each import, which throws once a new
// engine's session destroyed it; Orca's own switches are an agent's edits apart.
function nextFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

async function openTemplated(xml: string, id = "Task_1") {
    const mount = mountCanvas();
    expect(await mount.canvas.importText(xml)).toEqual({ kind: "imported" });
    await userEvent.click(elementGraphics(mount.container, id));
    return mount;
}

async function replaceWith(actionId: string): Promise<HTMLElement> {
    await userEvent.keyboard("r");
    const popup = await vi.waitFor(() => {
        const menu = document.querySelector<HTMLElement>(".djs-popup");
        expect(menu).not.toBeNull();
        return menu!;
    });
    const entry = popup.querySelector<HTMLElement>(`[data-id="${actionId}"]`);
    expect(entry).not.toBeNull();
    await userEvent.click(entry!);
    return popup;
}

async function undo(canvas: BpmnCanvas): Promise<void> {
    canvas.focusCanvas();
    await userEvent.keyboard("{Control>}z{/Control}");
}

afterEach(() => {
    mounted.splice(0).forEach((node) => node.remove());
    clipboardWrites.length = 0;
    vi.restoreAllMocks();
});

describe.each(ENGINES)("Orca's Implement surface on a templated task ($engine)", (case_) => {
    it("shows the engine's own groups, no template group and no error", async () => {
        const errors = vi.spyOn(console, "error");
        const { panelParent } = await openTemplated(case_.xml);

        await vi.waitFor(() =>
            expect(panelGroups(panelParent)).toEqual(
                expect.arrayContaining([...case_.engineGroups]),
            ),
        );
        expect(panelGroups(panelParent)).not.toContain("group-ElementTemplates__Template");
        expect(panelParent.querySelector(".bio-properties-panel-templates-group")).toBeNull();
        expect(errors).not.toHaveBeenCalled();
    });

    it("offers no template entry and unlinks the template when the task becomes a user task", async () => {
        const { canvas } = await openTemplated(case_.xml);
        const before = await canvas.exportText();

        const popup = await replaceWith("replace-with-user-task");

        expect(popup.querySelectorAll('[data-id*="template" i]')).toHaveLength(0);
        expect(popup.textContent).not.toMatch(/template/i);
        const xml = await canvas.exportText();
        expect(xml).toMatch(/<bpmn:userTask id="Task_1"/);
        expect(xml).not.toContain(`${case_.prefix}:modelerTemplate`);

        await undo(canvas);

        expect(await canvas.exportText()).toBe(before);
    });
});

describe.each(ENGINES)("Orca's canvas on a file only its namespace names ($engine)", (case_) => {
    it("opens it on the engine's Implement surface, as the other hosts do", async () => {
        const namespaceOnly = case_.xml.replace(
            / modeler:executionPlatform(Version)?="[^"]*"/g,
            "",
        );
        expect(namespaceOnly).not.toContain("modeler:executionPlatform");

        const { panelParent } = await openTemplated(namespaceOnly);

        await vi.waitFor(() =>
            expect(panelGroups(panelParent)).toEqual(
                expect.arrayContaining([...case_.engineGroups]),
            ),
        );
    });
});

describe("Orca's Implement surface on a templated start event (c7)", () => {
    it("unlinks the template when the start event becomes a timer start event, and undo links it again", async () => {
        const { canvas } = await openTemplated(C7_TEMPLATED_START, "Start_1");
        const before = await canvas.exportText();

        await replaceWith("replace-with-timer-start");

        const xml = await canvas.exportText();
        expect(xml).toMatch(/<bpmn:startEvent id="Start_1"[^>]*>\s*<bpmn:timerEventDefinition/);
        expect(xml).not.toContain("camunda:modelerTemplate");

        await undo(canvas);

        expect(await canvas.exportText()).toBe(before);
    });
});

describe("Orca's Implement surface on a templated message or signal event (c8)", () => {
    it("unlinks the template and drops its message when the start event becomes a timer start event", async () => {
        const { canvas } = await openTemplated(C8_WEBHOOK_START, "Start_1");
        const before = await canvas.exportText();

        await replaceWith("replace-with-timer-start");

        const xml = await canvas.exportText();
        expect(xml).toMatch(/<bpmn:startEvent id="Start_1"[^>]*>\s*<bpmn:timerEventDefinition/);
        expect(xml).not.toContain("zeebe:modelerTemplate");
        expect(xml).not.toContain("<bpmn:message ");

        await undo(canvas);

        expect(await canvas.exportText()).toBe(before);
    });

    it("keeps the signal a replacement still refers to, without the template", async () => {
        const { canvas } = await openTemplated(C8_SIGNAL_CATCH, "Catch_1");
        const before = await canvas.exportText();

        await replaceWith("replace-with-signal-intermediate-throw");

        const xml = await canvas.exportText();
        expect(xml).toMatch(
            /<bpmn:intermediateThrowEvent id="Catch_1">\s*<bpmn:signalEventDefinition id="[^"]+" signalRef="Signal_1" \/>/,
        );
        expect(xml).toContain('<bpmn:signal id="Signal_1" name="Ready" />');
        expect(xml).not.toContain("zeebe:modelerTemplate");

        await undo(canvas);

        expect(await canvas.exportText()).toBe(before);
    });
});

describe("Orca's Implement surface keyboard and template icon (c8)", () => {
    it("copies the selected task with Ctrl+Shift+C as Ctrl+C does", async () => {
        await openTemplated(C8_TEMPLATED);

        await userEvent.keyboard("{Control>}{Shift>}c{/Shift}{/Control}");

        expect(clipboardWrites).toHaveLength(1);
        expect(clipboardWrites[0]).toMatch(/^bpmn-js-clip----.*io\.example\.rest/s);
    });

    it("draws no template icon on the task", async () => {
        const { container } = await openTemplated(C8_TEMPLATED);

        expect(elementGraphics(container).querySelector("image")).toBeNull();
    });
});

describe("Orca's Implement surface without the two features", () => {
    it("keeps every canvas call Orca makes working", async () => {
        const { canvas } = mountCanvas();

        expect(await canvas.importText(C7_TEMPLATED)).toEqual({ kind: "imported" });
        expect(await canvas.importText(C7_TEMPLATED.replace("Send mail", "Send letter"))).toEqual({
            kind: "imported",
        });
        canvas.setTheme("dark");
        await canvas.applyPendingInput();
        canvas.focusCanvas();
        expect(canvas.isCanvasFocused()).toBe(true);
        expect(await canvas.exportText()).toContain('name="Send letter"');

        await nextFrame();
        expect(await canvas.importText(C8_TEMPLATED)).toEqual({ kind: "imported" });
        expect(await canvas.exportText()).toContain('zeebe:modelerTemplate="io.example.rest"');
    });
});

function mountReadOnlyCanvas(onSurfaceCreated?: BpmnCanvasOptions["onSurfaceCreated"]) {
    const container = document.createElement("div");
    container.style.cssText = "position:absolute;left:0;top:0;width:800px;height:600px";
    const panelParent = document.createElement("div");
    document.body.append(container, panelParent);
    mounted.push(container, panelParent);
    const canvas = createBpmnCanvas({
        container,
        panelParent,
        readOnly: true,
        theme: "light",
        onSurfaceCreated,
    });
    return { container, canvas };
}

const EMPTIED = { kind: "unreadable", cause: "emptyDocument" } as const;

describe("Orca's canvas on a blank text", () => {
    it("keeps the last diagram and builds no surface for a document emptied after a model", async () => {
        const built: unknown[] = [];
        const { canvas, container } = mountCanvas((surface) => built.push(surface));
        await nextFrame();
        expect(await canvas.importText(C8_TEMPLATED)).toEqual({ kind: "imported" });
        await nextFrame();

        expect(await canvas.importText("")).toEqual(EMPTIED);
        expect(await canvas.importText("\n")).toEqual(EMPTIED);

        expect(built).toHaveLength(1);
        expect(elementGraphics(container)).not.toBeNull();
        expect(await canvas.exportText()).toContain('zeebe:modelerTemplate="io.example.rest"');

        expect(await canvas.importText(C8_TEMPLATED.replace("Call REST", "Call SOAP"))).toEqual({
            kind: "imported",
        });
        expect(await canvas.exportText()).toContain('name="Call SOAP"');
    });

    it("opens a new file of an editable tab as a new diagram, and keeps it through another blank text", async () => {
        const built: unknown[] = [];
        const { canvas } = mountCanvas((surface) => built.push(surface));
        await nextFrame();

        expect(await canvas.importText("")).toEqual({ kind: "imported" });
        const newModel = await canvas.exportText();
        expect(newModel).toContain("<bpmn:process");
        expect(await canvas.importText("\n")).toEqual({ kind: "imported" });

        expect(built).toHaveLength(1);
        expect(await canvas.exportText()).toBe(newModel);
    });

    it("treats a blank text as emptied once the user edited the new diagram", async () => {
        const surfaces: SurfaceHandle[] = [];
        const { canvas } = mountCanvas((surface) => surfaces.push(surface));
        const edited = new Promise<void>((resolve) => canvas.onEdit(resolve));
        await nextFrame();
        expect(await canvas.importText("")).toEqual({ kind: "imported" });
        const services = surfaces[0];
        services
            .getService<{ updateLabel(element: unknown, text: string): void }>("modeling")
            .updateLabel(
                services
                    .getService<{ get(id: string): unknown }>("elementRegistry")
                    .get("StartEvent_1"),
                "Started",
            );
        await edited;

        expect(await canvas.importText("")).toEqual(EMPTIED);
        expect(await canvas.exportText()).toContain('name="Started"');
    });

    it("treats a blank text as emptied after a first text it could not read", async () => {
        const built: unknown[] = [];
        const { canvas, container } = mountCanvas((surface) => built.push(surface));
        await nextFrame();
        expect(await canvas.importText(C7_TEMPLATED.replace("</bpmn:definitions>", ""))).toEqual({
            kind: "unreadable",
            cause: "unreadableText",
        });

        expect(await canvas.importText("")).toEqual(EMPTIED);
        expect(built).toHaveLength(1);
        expect(container.querySelector(".djs-shape")).toBeNull();
    });

    it("treats a blank text as emptied after a new diagram and a text it could not read", async () => {
        const { canvas } = mountCanvas();
        await nextFrame();
        expect(await canvas.importText("")).toEqual({ kind: "imported" });
        const newModel = await canvas.exportText();
        expect(await canvas.importText(C7_TEMPLATED.replace("</bpmn:definitions>", ""))).toEqual({
            kind: "unreadable",
            cause: "unreadableText",
        });

        expect(await canvas.importText("")).toEqual(EMPTIED);
        expect(await canvas.exportText()).toBe(newModel);
    });

    it("draws nothing for a blank first text of a read-only tab, and draws the next model", async () => {
        const built: unknown[] = [];
        const { canvas, container } = mountReadOnlyCanvas((surface) => built.push(surface));
        await nextFrame();

        expect(await canvas.importText("")).toEqual(EMPTIED);
        expect(built).toHaveLength(1);
        expect(container.querySelector(".djs-shape")).toBeNull();

        expect(await canvas.importText(C7_TEMPLATED)).toEqual({ kind: "imported" });
        expect(elementGraphics(container)).not.toBeNull();
    });
});

describe("Orca's canvas on a text it cannot read", () => {
    it("says the text was at fault", async () => {
        const { canvas } = mountCanvas();
        await nextFrame();
        expect(await canvas.importText(C7_TEMPLATED)).toEqual({ kind: "imported" });

        expect(await canvas.importText(C7_TEMPLATED.replace("</bpmn:definitions>", ""))).toEqual({
            kind: "unreadable",
            cause: "unreadableText",
        });
    });

    it.each([
        {
            name: "names another engine",
            text: C8_TEMPLATED.replace("</bpmn:definitions>", ""),
        },
        {
            name: "names no engine, cut inside its start tag",
            text: C7_TEMPLATED.slice(0, C7_TEMPLATED.indexOf("modeler:executionPlatform=") - 1),
        },
    ])("keeps the session and its diagram for an unreadable text that $name", async ({ text }) => {
        const built: unknown[] = [];
        const { canvas, container } = mountCanvas((surface) => built.push(surface));
        await nextFrame();
        expect(await canvas.importText(C7_TEMPLATED)).toEqual({ kind: "imported" });
        await nextFrame();

        expect(await canvas.importText(text)).toEqual({
            kind: "unreadable",
            cause: "unreadableText",
        });

        expect(built).toHaveLength(1);
        expect(elementGraphics(container)).not.toBeNull();
        expect(await canvas.exportText()).toContain('camunda:modelerTemplate="io.example.mail"');
    });

    it("still switches the session for a readable text of another engine", async () => {
        const built: unknown[] = [];
        const { canvas } = mountCanvas((surface) => built.push(surface));
        await nextFrame();
        expect(await canvas.importText(C7_TEMPLATED)).toEqual({ kind: "imported" });
        await nextFrame();

        expect(await canvas.importText(C8_TEMPLATED)).toEqual({ kind: "imported" });
        await nextFrame();

        expect(built).toHaveLength(2);
        expect(await canvas.exportText()).toContain("zeebe:modelerTemplate");
    });

    it("hands every surface it builds to the hook before it loads, so the hook can lock it", async () => {
        const loadedTask: boolean[] = [];
        const locks: ReturnType<typeof editingLockOf>[] = [];
        const { canvas } = mountCanvas((surface) => {
            const lock = editingLockOf(surface);
            lock?.lock("documentUnreadable");
            locks.push(lock);
            loadedTask.push(
                surface
                    .getService<{ get(id: string): unknown }>("elementRegistry")
                    .get("Task_1") !== undefined,
            );
        });
        await nextFrame();

        expect(await canvas.importText(C7_TEMPLATED)).toEqual({ kind: "imported" });
        await nextFrame();
        expect(await canvas.importText(C8_TEMPLATED)).toEqual({ kind: "imported" });

        expect(loadedTask).toEqual([false, false]);
        expect(locks.map((lock) => lock?.isLocked())).toEqual([true, true]);
    });
});
