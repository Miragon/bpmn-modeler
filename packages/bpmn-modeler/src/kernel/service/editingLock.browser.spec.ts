import "../../styles/default.css";
import "../../styles/themes.css";
import "../../styles/features/properties-panel.css";

import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { createDesigner } from "../../composition/createDesigner";
import { createModeler } from "../../composition/createModeler";
import { createViewer } from "../../composition/createViewer";
import {
    C7_SCRIPTS_XML,
    FAR_FROM_ORIGIN_XML,
    tagAsCamunda8,
    TASK_GATEWAY_SCRIPT_XML,
} from "../../__fixtures__/bpmnXml";
import {
    mountCanvas,
    mountWithPanel,
    removeMounts,
    settleObserver,
} from "../../testing/surfaceMount";
import { classifiesEditorAction } from "../domain/editingLock";
import type { LostEditReport } from "../domain/lostEdit";
import { editingLockOf, type EditingLockAccessor } from "./editingLock";
import { redrawDiagram } from "./diagramReloads";

interface Point {
    readonly x: number;
    readonly y: number;
}

interface CommandStack {
    canUndo(): boolean;
    undo(): void;
    redo(): void;
    execute(command: string, context: object): void;
}

interface EditorActions {
    trigger(action: string, opts?: object): unknown;
    register(action: string, listener: () => void): void;
    _actions: Record<string, unknown>;
}

interface Surface {
    getService<T>(name: string): T;
    loadDiagram(xml: string): Promise<unknown>;
    reloadDiagram(xml: string): Promise<unknown>;
    destroy(): void;
}

const RENAMED_XML = TASK_GATEWAY_SCRIPT_XML.replace('name="A"', 'name="Renamed by a peer"');

const NAMED_END_EVENT_XML = TASK_GATEWAY_SCRIPT_XML.replace(
    '<bpmn:endEvent id="EndEvent_1">',
    '<bpmn:endEvent id="EndEvent_1" name="Done">',
);

const C8_INPUTS_XML = tagAsCamunda8(`<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:serviceTask id="ServiceTask_1" name="Ship">
      <bpmn:extensionElements>
        <zeebe:taskDefinition type="ship" />
        <zeebe:ioMapping>
          <zeebe:input source="=order" target="order" />
        </zeebe:ioMapping>
      </bpmn:extensionElements>
    </bpmn:serviceTask>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="ServiceTask_1_di" bpmnElement="ServiceTask_1">
        <dc:Bounds x="100" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`);

const pointer = {
    press: (at: Point) => userEvent.pointer([{ coords: at, keys: "[MouseLeft>]" }]),
    moveTo: (to: Point) => userEvent.pointer([{ coords: to }]),
    release: (at: Point) => userEvent.pointer([{ coords: at, keys: "[/MouseLeft]" }]),
};

type SurfaceFactory = (
    container: HTMLElement,
    panel: HTMLElement,
    onEditLost: (report: LostEditReport) => void,
) => Promise<Surface>;

const EDITABLE_SURFACES: readonly { name: string; create: SurfaceFactory }[] = [
    {
        name: "the C7 modeler",
        create: (container, panel, onEditLost) =>
            createModeler(container, {
                engine: "c7",
                propertiesPanel: { parent: panel },
                linting: false,
                onEditLost,
            } as Parameters<typeof createModeler>[1]),
    },
    {
        name: "the C8 modeler",
        create: (container, panel, onEditLost) =>
            createModeler(container, {
                engine: "c8",
                propertiesPanel: { parent: panel },
                linting: false,
                onEditLost,
            } as Parameters<typeof createModeler>[1]),
    },
    {
        name: "the designer",
        create: (container, panel, onEditLost) =>
            createDesigner(container, {
                propertiesPanel: { parent: panel },
                onEditLost,
            } as Parameters<typeof createDesigner>[1]),
    },
];

class Session {
    readonly lost: LostEditReport[] = [];

    surface!: Surface;

    lock!: EditingLockAccessor;

    async open(create: SurfaceFactory, xml = TASK_GATEWAY_SCRIPT_XML): Promise<this> {
        const { container, panel } = mountWithPanel(500, 400);
        panel.style.cssText = "position:absolute;top:420px;width:500px";
        this.surface = await create(container, panel, (report) => this.lost.push(report));
        await this.surface.loadDiagram(xml);
        await settleObserver();
        this.service<Canvas>("canvas").viewbox({ x: 0, y: 0, width: 500, height: 400 });
        this.lock = editingLockOf(this.surface)!;
        return this;
    }

    service<S>(name: string): S {
        return this.surface.getService<S>(name);
    }

    element(id: string): Shape {
        return this.service<ElementRegistry>("elementRegistry").get(id) as Shape;
    }

    taskName(): string | undefined {
        return this.element("Task_1").businessObject.name;
    }

    commandStack(): CommandStack {
        return this.service<CommandStack>("commandStack");
    }

    rename(name: string): void {
        this.service<{ updateLabel(element: Shape, text: string): void }>("modeling").updateLabel(
            this.element("Task_1"),
            name,
        );
    }

    select(id: string): void {
        this.service<{ select(element: Shape): void }>("selection").select(this.element(id));
    }

    page(diagram: Point): Point {
        const canvas = this.service<Canvas>("canvas");
        const viewbox = canvas.viewbox();
        const box = canvas.getContainer().getBoundingClientRect();
        return {
            x: box.left + (diagram.x - viewbox.x) * viewbox.scale,
            y: box.top + (diagram.y - viewbox.y) * viewbox.scale,
        };
    }

    centerOf(id: string): Point {
        const shape = this.element(id);
        return this.page({ x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 });
    }

    refusals(): LostEditReport[] {
        return this.lost.filter((report) => report.edit === "refusedEdit");
    }

    panelField(id: string): string | undefined {
        return document.querySelector<HTMLInputElement>(
            `.bio-properties-panel-container #bio-properties-panel-${id}`,
        )?.value;
    }

    editableFields(): HTMLInputElement[] {
        return this.panelFields().filter(
            (field) => !field.disabled && field.closest("[inert]") === null,
        );
    }

    panelFields(): HTMLInputElement[] {
        return [
            ...document.querySelectorAll<HTMLInputElement>(
                ".bio-properties-panel-container input, .bio-properties-panel-container textarea",
            ),
        ];
    }
}

let session: Session | undefined;

afterEach(() => {
    session?.surface.destroy();
    session = undefined;
    removeMounts();
});

describe.each(EDITABLE_SURFACES)("the editing lock on $name", ({ create }) => {
    async function lockedSession(): Promise<Session> {
        session = await new Session().open(create);
        session.lock.lock("documentUnreadable");
        return session;
    }

    it("runs no command a caller executes, and reports the first refusal of the lock only", async () => {
        const locked = await lockedSession();
        let refused = 0;
        locked.lock.onRefused(() => refused++);

        locked.rename("Changed while locked");
        locked.rename("Changed again");

        expect(locked.taskName()).toBe("A");
        expect(refused).toBe(2);
        expect(locked.refusals()).toEqual([
            expect.objectContaining({
                edit: "refusedEdit",
                reason: "documentUnreadable",
                elementId: "Task_1",
                elementName: "A",
            }),
        ]);
    });

    it("names the element of a refused call whose context lists its elements", async () => {
        const locked = await lockedSession();

        locked
            .service<{ removeElements(elements: Shape[]): void }>("modeling")
            .removeElements([locked.element("Task_1")]);

        expect(locked.element("Task_1")).toBeDefined();
        expect(locked.refusals()).toEqual([
            expect.objectContaining({ elementId: "Task_1", elementName: "A" }),
        ]);
    });

    it("refuses the user's entry points to an edit", async () => {
        const locked = await lockedSession();
        locked.select("Task_1");
        const editorActions = locked.service<EditorActions>("editorActions");

        editorActions.trigger("removeSelection");
        const opened = locked
            .service<{ activate(element: Shape): boolean }>("directEditing")
            .activate(locked.element("Task_1"));

        expect(locked.element("Task_1")).toBeDefined();
        expect(opened).toBe(false);
        expect(document.querySelector(".djs-direct-editing-parent")?.checkVisibility()).not.toBe(
            true,
        );
        expect(locked.refusals()).toHaveLength(1);
    });

    it("refuses an editor action that never reaches the command stack", async () => {
        const locked = await lockedSession();
        const editorActions = locked.service<EditorActions>("editorActions");
        let ran = false;
        editorActions.register("toolOfAnAddOn", () => {
            ran = true;
        });

        editorActions.trigger("toolOfAnAddOn");

        expect(ran).toBe(false);
        expect(locked.refusals()).toHaveLength(1);
    });

    it("refuses a move of an element, but a press that only selects passes silently", async () => {
        const locked = await lockedSession();
        const start = locked.centerOf("Task_1");
        const before = { x: locked.element("Task_1").x, y: locked.element("Task_1").y };

        await pointer.press(start);
        await pointer.release(start);
        expect(locked.refusals()).toEqual([]);

        await pointer.press(start);
        await pointer.moveTo({ x: start.x + 20, y: start.y + 40 });
        await pointer.moveTo({ x: start.x + 40, y: start.y + 80 });
        await pointer.release({ x: start.x + 40, y: start.y + 80 });

        expect({ x: locked.element("Task_1").x, y: locked.element("Task_1").y }).toEqual(before);
        expect(locked.refusals()).toEqual([
            expect.objectContaining({ elementId: "Task_1", elementName: "A" }),
        ]);
    });

    it("refuses an undo of a step it holds, and stays silent on an undo of nothing", async () => {
        session = await new Session().open(create);
        session.lock.lock("documentUnreadable");
        session.commandStack().undo();
        expect(session.refusals()).toEqual([]);

        session.lock.unlock();
        session.rename("Edited");
        session.lock.lock("documentUnreadable");
        session.commandStack().undo();

        expect(session.taskName()).toBe("Edited");
        expect(session.refusals()).toHaveLength(1);
    });

    it("keeps selection, the context pad closed, copy, zoom and the hand tool working", async () => {
        const locked = await lockedSession();
        const editorActions = locked.service<EditorActions>("editorActions");

        const copied: unknown[] = [];
        locked
            .service<{ on(event: string, listener: (event: { tree: object }) => void): void }>(
                "eventBus",
            )
            .on("copyPaste.elementsCopied", (event) => copied.push(...Object.values(event.tree)));
        locked.select("Task_1");
        editorActions.trigger("copy");
        editorActions.trigger("stepZoom", { value: 1 });
        editorActions.trigger("handTool");
        editorActions.trigger("selectElements");

        expect(copied).not.toHaveLength(0);
        expect(locked.service<{ isOpen(): boolean }>("contextPad").isOpen()).toBe(false);
        expect(locked.refusals()).toEqual([]);
    });

    async function typeIntoOpenEditor(
        open: Session,
        id: string,
        text: string,
    ): Promise<HTMLElement> {
        open.service<{ activate(element: Shape): boolean }>("directEditing").activate(
            open.element(id),
        );
        const content = document.querySelector<HTMLElement>(".djs-direct-editing-content")!;
        content.focus();
        await userEvent.fill(content, text);
        return content;
    }

    function labelEditorActive(open: Session): boolean {
        return open.service<{ isActive(): boolean }>("directEditing").isActive();
    }

    it("keeps an open label editor and its text when the lock is taken", async () => {
        session = await new Session().open(create);
        const content = await typeIntoOpenEditor(session, "Task_1", "Typed");

        session.lock.lock("documentUnreadable");
        await userEvent.keyboard("!");

        expect(labelEditorActive(session)).toBe(true);
        expect(document.activeElement).toBe(content);
        expect(content.textContent).toBe("Typed!");
        expect(session.taskName()).toBe("A");
        expect(session.lost).toEqual([]);
    });

    it("refuses the commit of a label editor kept under the lock and reports its text", async () => {
        session = await new Session().open(create);
        await typeIntoOpenEditor(session, "Task_1", "Typed");
        session.lock.lock("documentUnreadable");

        await userEvent.keyboard("{Enter}");

        expect(labelEditorActive(session)).toBe(false);
        expect(session.taskName()).toBe("A");
        expect(session.refusals()).toEqual([
            expect.objectContaining({
                edit: "refusedEdit",
                reason: "documentUnreadable",
                elementId: "Task_1",
                elementName: "A",
                text: "Typed",
            }),
        ]);
    });

    it("reports a refused label commit even after an earlier refusal of the lock", async () => {
        session = await new Session().open(create);
        await typeIntoOpenEditor(session, "Task_1", "Typed");
        session.lock.lock("documentUnreadable");
        session.commandStack().execute("element.updateProperties", {
            element: session.element("Gateway_1"),
            properties: { name: "Refused first" },
        });

        session.service<{ complete(): void }>("directEditing").complete();

        expect(session.refusals().map((report) => report.text)).toEqual([undefined, "Typed"]);
    });

    it("cancels a label editor kept under the lock on Escape without a report", async () => {
        session = await new Session().open(create);
        await typeIntoOpenEditor(session, "Task_1", "Typed");
        session.lock.lock("documentUnreadable");

        await userEvent.keyboard("{Escape}");

        expect(labelEditorActive(session)).toBe(false);
        expect(session.lost).toEqual([]);
    });

    it("reports nothing for a label editor kept under the lock that ends with its text unchanged", async () => {
        session = await new Session().open(create, NAMED_END_EVENT_XML);
        session
            .service<{ activate(element: Shape): boolean }>("directEditing")
            .activate(session.element("EndEvent_1_label"));
        session.lock.lock("documentUnreadable");

        // What DirectEditing#complete sends when only the label's bounds changed.
        session
            .service<{ updateLabel(element: Shape, text: string, bounds: object): void }>(
                "modeling",
            )
            .updateLabel(session.element("EndEvent_1_label"), "Done", {
                x: 0,
                y: 0,
                width: 90,
                height: 20,
            });
        await userEvent.click(document.querySelector(".djs-container svg")!, {
            position: { x: 5, y: 5 },
        });

        expect(labelEditorActive(session)).toBe(false);
        expect(session.lost).toEqual([]);
    });

    it("holds across the import of a valid text, which runs its own commands", async () => {
        const locked = await lockedSession();

        await locked.surface.reloadDiagram(RENAMED_XML);
        locked.rename("After the import");

        expect(locked.taskName()).toBe("Renamed by a peer");
        expect(locked.lock.isLocked()).toBe(true);
        expect(locked.refusals()).toHaveLength(1);
    });

    it("lets an add-on's command run in the import of a valid text", async () => {
        const locked = await lockedSession();
        const eventBus = locked.service<{ on(event: string, listener: () => void): void }>(
            "eventBus",
        );
        let ranOnImport = false;
        eventBus.on("import.done", () => {
            if (ranOnImport) return;
            ranOnImport = true;
            locked.rename("Named by an add-on");
        });

        await redrawDiagram(locked.surface, RENAMED_XML);

        expect(locked.taskName()).toBe("Named by an add-on");
        expect(locked.refusals()).toEqual([]);
    });

    it("edits again once released", async () => {
        const locked = await lockedSession();

        locked.lock.unlock();
        locked.rename("Released");

        expect(locked.taskName()).toBe("Released");
        expect(locked.refusals()).toEqual([]);
    });

    it("marks every palette entry but the hand and the lasso disabled while it holds", async () => {
        const locked = await lockedSession();
        const entries = [...document.querySelectorAll<HTMLElement>(".djs-palette .entry")];
        const disabled = (action: string) =>
            entries.find((entry) => entry.dataset.action === action)?.getAttribute("aria-disabled");

        expect(disabled("hand-tool")).toBeNull();
        expect(disabled("lasso-tool")).toBeNull();
        expect(disabled("create.task")).toBe("true");

        locked.lock.unlock();
        expect(disabled("create.task")).toBeNull();
    });

    it("draws the properties panel readonly while it holds", async () => {
        const locked = await lockedSession();
        locked.select("Task_1");
        await settleObserver();

        expect(locked.panelFields().length).toBeGreaterThan(0);
        // The upstream panel's fields ignore `disabled`, so its entries are inert instead.
        expect(
            locked
                .panelFields()
                .filter((field) => !field.disabled && field.closest("[inert]") === null)
                .map((field) => field.name || field.id),
        ).toEqual([]);
        const closedGroup = document.querySelector<HTMLElement>(
            ".bio-properties-panel-group-header:not(.open)",
        )!;
        expect(closedGroup.closest("[inert]")).toBeNull();
        await userEvent.click(closedGroup);
        expect(closedGroup.classList).toContain("open");

        locked.lock.unlock();
        await settleObserver();
        expect(
            locked
                .panelFields()
                .some((field) => !field.disabled && field.closest("[inert]") === null),
        ).toBe(true);
    });

    it("keeps the panel's layout when it holds and once released, and draws its fields disabled", async () => {
        session = await new Session().open(create);
        let generalOpen = false;
        session
            .service<{ on(event: string, listener: (event: { layout: object }) => void): void }>(
                "eventBus",
            )
            .on("propertiesPanel.layoutChanged", ({ layout }) => {
                generalOpen =
                    (layout as { groups?: { general?: { open?: boolean } } }).groups?.general
                        ?.open === true;
            });
        session.select("Task_1");
        const group = '.bio-properties-panel-container [data-group-id="group-general"]';
        const general = () => document.querySelector(group)?.getBoundingClientRect().height;
        await userEvent.click(
            await vi.waitFor(() =>
                document.querySelector<HTMLElement>(`${group} .bio-properties-panel-group-header`)!,
            ),
        );
        // The panel reports a layout change in an effect after the paint; the remount keeps the reported one.
        await vi.waitFor(() => expect(generalOpen).toBe(true));
        const unlocked = general();
        const idFieldLook = () => {
            const look = getComputedStyle(
                document.querySelector(`${group} #bio-properties-panel-id`)!,
            );
            return `${look.borderColor} ${look.backgroundColor} ${look.color}`;
        };
        const editableLook = idFieldLook();

        session.lock.lock("documentUnreadable");
        await vi.waitFor(() => expect(session!.editableFields()).toEqual([]));
        expect(general()).toBe(unlocked);
        expect(idFieldLook()).not.toBe(editableLook);

        session.lock.unlock();
        await vi.waitFor(() => expect(session!.editableFields()).not.toEqual([]));
        expect(general()).toBe(unlocked);
    });

    it("keeps the panel on the selection while it holds and once released", async () => {
        const locked = await lockedSession();

        locked.select("Task_1");
        await vi.waitFor(() => expect(locked.panelField("id")).toBe("Task_1"));
        locked.select("Gateway_1");
        await vi.waitFor(() => expect(locked.panelField("id")).toBe("Gateway_1"));

        locked.lock.unlock();
        locked.select("Task_1");
        await vi.waitFor(() => expect(locked.panelField("id")).toBe("Task_1"));
        locked.rename("Released");
        await vi.waitFor(() => expect(locked.panelField("name")).toBe("Released"));
    });

    it("shows the re-imported diagram in the panel once released, not an element from before", async () => {
        session = await new Session().open(create);
        session.select("Task_1");
        await vi.waitFor(() => expect(session!.panelField("id")).toBe("Task_1"));
        session.lock.lock("documentUnreadable");
        session.lock.unlock();

        await session.surface.reloadDiagram(RENAMED_XML);

        // The kernel selects the re-imported Task_1 again; a panel left on the old one shows "A".
        await vi.waitFor(() => expect(session!.panelField("name")).toBe("Renamed by a peer"));
    });

    it("keeps the panel on a selected label's element, and still marks the palette, when it holds and once released", async () => {
        session = await new Session().open(create, NAMED_END_EVENT_XML);
        session
            .service<{ select(element: unknown): void }>("selection")
            .select(session.element("EndEvent_1").label);
        await vi.waitFor(() => expect(session!.panelField("id")).toBe("EndEvent_1"));
        const createTaskDisabled = () =>
            document
                .querySelector('.djs-palette .entry[data-action="create.task"]')
                ?.getAttribute("aria-disabled");

        session.lock.lock("documentUnreadable");
        expect(session.panelField("id")).toBe("EndEvent_1");
        expect(session.editableFields()).toEqual([]);
        expect(createTaskDisabled()).toBe("true");

        session.lock.unlock();
        expect(session.panelField("id")).toBe("EndEvent_1");
        expect(session.editableFields()).not.toEqual([]);
        expect(createTaskDisabled()).toBeNull();
    });

    it("moves the focus from a panel field to its section toggle when it holds, and keeps it there once released", async () => {
        session = await new Session().open(create);
        session.select("Task_1");
        const group = '.bio-properties-panel-container [data-group-id="group-general"]';
        const toggle = () =>
            document.querySelector<HTMLElement>(
                `${group} > .bio-properties-panel-group-header .bio-properties-panel-arrow`,
            );
        const header = await vi.waitFor(() => {
            const found = document.querySelector<HTMLElement>(
                `${group} > .bio-properties-panel-group-header`,
            );
            expect(found).not.toBeNull();
            return found!;
        });
        if (!header.classList.contains("open")) await userEvent.click(header);
        const nameField = await vi.waitFor(() => {
            const field = document.querySelector<HTMLInputElement>(
                `${group} #bio-properties-panel-name`,
            );
            expect(field?.checkVisibility()).toBe(true);
            return field!;
        });
        nameField.focus();
        expect(document.activeElement).toBe(nameField);

        session.lock.lock("documentUnreadable");
        expect(session.editableFields()).toEqual([]);
        expect(nameField.isConnected).toBe(false);
        expect(document.activeElement).toBe(toggle());

        session.lock.unlock();
        expect(session.editableFields()).not.toEqual([]);
        expect(document.activeElement).toBe(toggle());
    });

    it("decides every editor action the surface registers", async () => {
        session = await new Session().open(create);
        const actions = Object.keys(session.service<EditorActions>("editorActions")._actions);

        expect(actions.filter((action) => !classifiesEditorAction(action))).toEqual([]);
    });
});

const TEMPLATE_ENGINES = [
    {
        engine: "c7",
        schema: "https://unpkg.com/@camunda/element-templates-json-schema/resources/schema.json",
    },
    {
        engine: "c8",
        schema: "https://unpkg.com/@camunda/zeebe-element-templates-json-schema/resources/schema.json",
    },
] as const;

/** Whether a pointer at the control's centre reaches it, which an inert control never does. */
function reachable(control: HTMLElement): boolean {
    control.scrollIntoView({ block: "center", inline: "center" });
    const box = control.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return hit !== null && control.contains(hit);
}

describe.each(TEMPLATE_ENGINES)(
    "the editing lock on the $engine modeler's template group header",
    ({ engine, schema }) => {
        it("leaves its template actions out of reach while it holds, and the section toggle usable", async () => {
            const template = {
                $schema: schema,
                id: "com.example.audit",
                name: "Audit task",
                appliesTo: ["bpmn:Task"],
                properties: [],
            };
            session = await new Session().open((container, panel, onEditLost) =>
                createModeler(container, {
                    engine,
                    propertiesPanel: { parent: panel },
                    linting: false,
                    elementTemplates: [template],
                    onEditLost,
                } as Parameters<typeof createModeler>[1]),
            );
            const selectButton = () =>
                document.querySelector<HTMLElement>(
                    ".bio-properties-panel-container .bio-properties-panel-select-template-button",
                );
            session.lock.lock("documentUnreadable");
            session.select("Task_1");

            await vi.waitFor(() => expect(selectButton()).not.toBeNull());
            expect(reachable(selectButton()!)).toBe(false);
            const toggles = [
                ...document.querySelectorAll<HTMLElement>(
                    ".bio-properties-panel-container .bio-properties-panel-group-header-buttons .bio-properties-panel-arrow",
                ),
            ];
            expect(toggles.length).toBeGreaterThan(0);
            expect(toggles.filter((toggle) => toggle.closest("[inert]") !== null)).toEqual([]);

            session.lock.unlock();
            await vi.waitFor(() => expect(reachable(selectButton()!)).toBe(true));
        });
    },
);

const LIST_ENGINES = [
    { engine: "c7", xml: C7_SCRIPTS_XML, elementId: "Task_Listeners" },
    { engine: "c8", xml: C8_INPUTS_XML, elementId: "ServiceTask_1" },
] as const;

describe.each(LIST_ENGINES)(
    "the editing lock on the $engine modeler's list items",
    ({ engine, xml, elementId }) => {
        it.each([
            { cause: "taken", failedImportFirst: false },
            { cause: "taken after an import failed", failedImportFirst: true },
        ])(
            "keeps an open list item open, and its focused toggle focused, when it is $cause and once released",
            async ({ failedImportFirst }) => {
                session = await new Session().open(
                    (container, panel, onEditLost) =>
                        createModeler(container, {
                            engine,
                            propertiesPanel: { parent: panel },
                            linting: false,
                            onEditLost,
                        } as Parameters<typeof createModeler>[1]),
                    xml,
                );
                session.select(elementId);
                const itemSelector =
                    ".bio-properties-panel-container .bio-properties-panel-list-item > [data-entry-id]";
                const firstItem = await vi.waitFor(() => {
                    const found = document.querySelector<HTMLElement>(itemSelector);
                    expect(found).not.toBeNull();
                    return found!;
                });
                const itemId = firstItem.dataset.entryId!;
                const listHeader = firstItem
                    .closest("[data-group-id]")!
                    .querySelector<HTMLElement>(":scope > .bio-properties-panel-group-header")!;
                if (!listHeader.classList.contains("open")) await userEvent.click(listHeader);
                const item = () =>
                    document.querySelector<HTMLElement>(
                        `.bio-properties-panel-container [data-entry-id="${itemId}"]`,
                    )!;
                const itemToggle = () =>
                    item().querySelector<HTMLElement>(
                        ":scope > .bio-properties-panel-collapsible-entry-header > .bio-properties-panel-arrow",
                    )!;
                await userEvent.click(itemToggle());
                await vi.waitFor(() => expect(item().classList).toContain("open"));
                itemToggle().focus();
                const openHeight = item().getBoundingClientRect().height;
                if (failedImportFirst) {
                    await expect(
                        session.surface.reloadDiagram(xml.slice(0, 400)),
                    ).rejects.toThrow();
                }

                session.lock.lock("documentUnreadable");
                expect(session.editableFields()).toEqual([]);
                await vi.waitFor(() => expect(item().classList).toContain("open"));
                expect(item().getBoundingClientRect().height).toBe(openHeight);
                expect(document.activeElement).toBe(itemToggle());

                session.lock.unlock();
                expect(session.editableFields()).not.toEqual([]);
                await vi.waitFor(() => expect(item().classList).toContain("open"));
                expect(item().getBoundingClientRect().height).toBe(openHeight);
                expect(document.activeElement).toBe(itemToggle());
            },
        );
    },
);

describe("the editing lock on the C7 modeler's script editor buttons", () => {
    it("disables them while it holds and opens no script, and enables them once released", async () => {
        const opened: unknown[] = [];
        session = await new Session().open(
            (container, panel, onEditLost) =>
                createModeler(container, {
                    engine: "c7",
                    propertiesPanel: { parent: panel },
                    linting: false,
                    capabilities: {
                        scripting: {
                            openScriptEditor: (event: unknown) => {
                                opened.push(event);
                            },
                            scriptSourceChanged: () => undefined,
                        },
                    },
                    onEditLost,
                } as Parameters<typeof createModeler>[1]),
            C7_SCRIPTS_XML,
        );
        const headerButton = () =>
            document.querySelector<HTMLButtonElement>(
                '[data-group-id="group-CamundaPlatform__Script"] .script-editor-button',
            );
        const rowButton = () =>
            document.querySelector<HTMLButtonElement>(
                '[data-entry-id="Task_Listeners-executionListener-0"] .script-editor-button',
            );
        session.lock.lock("documentUnreadable");

        session.select("ScriptTask_1");
        await vi.waitFor(() => expect(headerButton()).not.toBeNull());
        expect(headerButton()!.disabled).toBe(true);
        headerButton()!.click();
        session.select("Task_Listeners");
        await vi.waitFor(() => expect(rowButton()).not.toBeNull());
        expect(rowButton()!.disabled).toBe(true);
        rowButton()!.click();
        expect(opened).toEqual([]);
        expect(session.refusals()).toEqual([]);

        session.lock.unlock();
        session.select("ScriptTask_1");
        await vi.waitFor(() => expect(headerButton()?.disabled).toBe(false));
        headerButton()!.click();
        expect(opened).toHaveLength(1);
    });
});

describe("the editing lock on the modeler's own alignment", () => {
    it("aligns nothing while the lock holds, and reports no refusal", async () => {
        session = await new Session().open(EDITABLE_SURFACES[0]!.create, FAR_FROM_ORIGIN_XML);
        const modeler = session.surface as Surface & {
            setSettings(settings: object): void;
            alignElementsToOrigin(): void;
        };
        modeler.setSettings({ alignToOrigin: true });
        session.lock.lock("documentUnreadable");
        const canUndoBefore = session.commandStack().canUndo();

        modeler.alignElementsToOrigin();

        expect(session.commandStack().canUndo()).toBe(canUndoBefore);
        expect(session.refusals()).toEqual([]);
    });
});

describe("the editing lock on the viewer", () => {
    it("is not there, since the viewer edits nothing", async () => {
        const viewer = await createViewer(mountCanvas(400, 300), {});
        try {
            expect(editingLockOf(viewer)).toBeUndefined();
        } finally {
            viewer.destroy();
        }
    });
});
