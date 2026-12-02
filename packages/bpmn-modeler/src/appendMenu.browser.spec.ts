import "./styles/default.css";
import "./styles/themes.css";

import type { Shape } from "bpmn-js/lib/model/Types";
import { isExpanded } from "bpmn-js/lib/util/DiUtil";
import {
    ALL_EVENTS,
    DATA_OBJECTS,
    GATEWAY,
    PARTICIPANT,
    SUBPROCESS,
    TASK,
} from "bpmn-js-create-append-anything";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import { PLAIN_ENTRY_ACTION_BY_BPMN_TYPE } from "@miragon/bpmn-modeler-append-menu";

import { createModeler } from "./composition/createModeler";
import { createDesigner } from "./composition/createDesigner";
import type { BpmnDesigner } from "./composition/presets/bpmnDesigner";
import type { BpmnModeler } from "./composition/presets/bpmnModeler";
import { afterPaint } from "./testing/surfaceMount";

interface MenuPosition {
    x: number;
    y: number;
}

interface PopupMenuService {
    open(target: unknown, providerId: string, position: MenuPosition): void;
    close(): void;
}

interface ElementTemplatesService {
    createElement(template: object): Shape;
}

type ModelerOptions = Pick<
    Parameters<typeof createModeler>[1],
    "engine" | "locale" | "settings" | "elementTemplates"
>;

const CALL_ACTIVITY_FAVOURITE = { favouriteBpmnElements: ["bpmn:CallActivity"] };

const UPSTREAM_OPTIONS = [
    ...TASK,
    ...GATEWAY,
    ...SUBPROCESS,
    ...ALL_EVENTS,
    ...DATA_OBJECTS,
    ...PARTICIPANT,
];

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:task id="Task_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">
        <dc:Bounds x="200" y="200" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

const TASK_OR_USER_TASK_TEMPLATE = {
    $schema: "https://unpkg.com/@camunda/element-templates-json-schema/resources/schema.json",
    id: "task-or-user-task",
    name: "Task or user task",
    appliesTo: ["bpmn:Task", "bpmn:UserTask"],
    properties: [],
};

const MAIL_TASK_TEMPLATE = {
    ...TASK_OR_USER_TASK_TEMPLATE,
    id: "mail-task",
    name: "Mail task",
    appliesTo: ["bpmn:Task"],
};

const ZEEBE_TASK_TEMPLATE = {
    $schema: "https://unpkg.com/@camunda/zeebe-element-templates-json-schema/resources/schema.json",
    id: "zeebe-task",
    name: "Zeebe task",
    appliesTo: ["bpmn:Task"],
    properties: [],
};

const ZEEBE_MAIL_TASK_TEMPLATE = {
    ...ZEEBE_TASK_TEMPLATE,
    id: "zeebe-mail-task",
    name: "Zeebe mail task",
};

const handles: (BpmnModeler | BpmnDesigner)[] = [];
const mountedNodes: HTMLElement[] = [];

function teardown(): void {
    handles.splice(0).forEach((handle) => handle.destroy());
    mountedNodes.splice(0).forEach((node) => node.remove());
    document.querySelectorAll(".am-overlay-root").forEach((root) => root.remove());
}

async function openModeler(options: ModelerOptions): Promise<BpmnModeler> {
    const container = document.createElement("div");
    const panel = document.createElement("div");
    container.style.cssText = "position:absolute;width:1200px;height:800px";
    document.body.append(container, panel);
    mountedNodes.push(container, panel);
    const handle = await createModeler(container, {
        propertiesPanel: { parent: panel },
        ...options,
    });
    handles.push(handle);
    await handle.loadDiagram(XML);
    await afterPaint();
    return handle;
}

async function openAppendMenu(options: Partial<ModelerOptions>): Promise<BpmnModeler> {
    const handle = await openModeler({ engine: "c7", ...options });
    openAppendMenuOn(handle);
    return handle;
}

async function openDesignerAppendMenu(): Promise<void> {
    const container = document.createElement("div");
    const panel = document.createElement("div");
    container.style.cssText = "position:absolute;width:1200px;height:800px";
    document.body.append(container, panel);
    mountedNodes.push(container, panel);
    const designer = await createDesigner(container, {
        propertiesPanel: { parent: panel },
        locale: "en",
        ...CALL_ACTIVITY_FAVOURITE,
    });
    handles.push(designer);
    await designer.loadDiagram(XML);
    await afterPaint();
    openAppendMenuOn(designer);
}

interface PopupMenuRegistry {
    registerProvider(id: string, provider: object): void;
}

const NOOP_ACTION = () => undefined;

// A bpmn-io plugin's provider: one entry in the templates group without a template key, one with its own icon.
function registerPluginAppendEntries(handle: BpmnModeler): void {
    handle.getService<PopupMenuRegistry>("popupMenu").registerProvider("bpmn-append", {
        getPopupMenuEntries: () => ({
            "my-plugin.rest": {
                label: "Plugin REST",
                group: { id: "templates", name: "Templates" },
                action: NOOP_ACTION,
            },
            "my-plugin.custom-task": {
                label: "Plugin custom task",
                imageUrl: "data:image/svg+xml;base64,PHN2Zy8+",
                group: { id: "custom", name: "Custom" },
                action: NOOP_ACTION,
            },
        }),
    });
}

function openAppendMenuOn(
    handle: BpmnModeler | BpmnDesigner,
    position: MenuPosition = { x: 320, y: 200 },
): void {
    const task = handle.getService<{ get(id: string): Shape }>("elementRegistry").get("Task_1");
    handle.getService<PopupMenuService>("popupMenu").open(task, "bpmn-append", position);
}

function openCreateMenuOn(handle: BpmnModeler): void {
    const root = handle.getService("canvas").getRootElement();
    handle.getService<PopupMenuService>("popupMenu").open(root, "bpmn-create", { x: 320, y: 200 });
}

function templateCardNames(): (string | null)[] {
    return Array.from(
        document.querySelectorAll(".am-template-card .am-card-name"),
        (name) => name.textContent,
    );
}

function navKeys(selector: string): (string | null)[] {
    return Array.from(document.querySelectorAll(`${selector} .am-bpmn-button`), (button) =>
        button.getAttribute("data-nav-key"),
    );
}

function click(selector: string): void {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) {
        throw new Error(`No element matches ${selector}`);
    }
    element.click();
}

describe("append menu entry catalog", () => {
    let c8Templates: ElementTemplatesService;

    beforeAll(async () => {
        c8Templates = (await openModeler({ engine: "c8" })).getService("elementTemplates");
    });

    afterAll(teardown);

    it.each(Object.entries(PLAIN_ENTRY_ACTION_BY_BPMN_TYPE))(
        "maps %s to the entry showing what the C8 template factory creates",
        (bpmnType, action) => {
            const { target } = UPSTREAM_OPTIONS.find(({ actionName }) => actionName === action)!;
            const created = c8Templates.createElement({
                id: "probe",
                name: "Probe",
                appliesTo: [bpmnType],
                properties: [],
            });

            expect(target.type).toBe(bpmnType);
            expect(target.eventDefinitionType).toBeUndefined();
            expect(target.triggeredByEvent).toBeUndefined();
            expect(isExpanded(created)).toBe(target.isExpanded ?? isExpanded(created));
        },
    );

    it("covers every type upstream offers a plain entry for", () => {
        const plainUpstreamTypes = UPSTREAM_OPTIONS.filter(
            ({ target }) => !target.eventDefinitionType && !target.triggeredByEvent,
        ).map(({ target }) => target.type);

        expect(new Set(plainUpstreamTypes)).toEqual(
            new Set(Object.keys(PLAIN_ENTRY_ACTION_BY_BPMN_TYPE)),
        );
    });
});

describe("append menu", () => {
    afterEach(teardown);

    it("pins favourites by BPMN type in a translated UI", async () => {
        await openAppendMenu({
            locale: "de",
            settings: {
                favouriteBpmnElements: [
                    "bpmn:BusinessRuleTask",
                    "bpmn:IntermediateThrowEvent",
                    "bpmn:SubProcess",
                    "bpmn:UserTask",
                ],
            },
        });

        expect(navKeys(".am-bpmn-group--favourites")).toEqual([
            "fav:append-rule-task",
            "fav:append-none-intermediate-throwing",
            "fav:append-expanded-subprocess",
            "fav:append-user-task",
        ]);
        expect(
            document.querySelector('[data-nav-key="fav:append-rule-task"]')?.getAttribute("title"),
        ).toBe("Regel Aufgabe");
    });

    it("offers a multi-type template only the types it applies to and creates the pick", async () => {
        const handle = await openAppendMenu({ elementTemplates: [TASK_OR_USER_TASK_TEMPLATE] });

        click(".am-template-card");

        await expect
            .poll(() => navKeys(".am-bpmn-group"))
            .toEqual(["grp:tasks:append-task", "grp:tasks:append-user-task"]);

        click('[data-nav-key="grp:tasks:append-user-task"]');

        const created = handle
            .getService<{ filter(predicate: (shape: Shape) => boolean): Shape[] }>(
                "elementRegistry",
            )
            .filter((shape) => shape.id !== "Task_1" && shape.type === "bpmn:UserTask");
        expect(created).toHaveLength(1);
        expect(created[0].businessObject.get("camunda:modelerTemplate")).toBe(
            TASK_OR_USER_TASK_TEMPLATE.id,
        );
    });

    it.each(
        (
            [
                { engine: "c7", hidden: TASK_OR_USER_TASK_TEMPLATE, offered: MAIL_TASK_TEMPLATE },
                { engine: "c8", hidden: ZEEBE_TASK_TEMPLATE, offered: ZEEBE_MAIL_TASK_TEMPLATE },
            ] as const
        ).flatMap((templates) => [
            { ...templates, menu: "append", openMenu: openAppendMenuOn },
            { ...templates, menu: "create", openMenu: openCreateMenuOn },
        ]),
    )(
        "offers no hidden template in the $engine $menu menu",
        async ({ engine, hidden, offered, openMenu }) => {
            const handle = await openModeler({ engine, elementTemplates: [hidden, offered] });
            handle.setHiddenElementTemplates([{ id: hidden.id }]);

            openMenu(handle);

            expect(templateCardNames()).toEqual([offered.name]);
        },
    );

    it("lists a plugin's templates-group entry as a template and its icon entry as an element", async () => {
        const handle = await openModeler({ engine: "c7", locale: "en" });
        registerPluginAppendEntries(handle);

        openAppendMenuOn(handle);

        expect(templateCardNames()).toEqual(["Plugin REST"]);
        expect(navKeys(".am-bpmn-group")).toContain("grp:custom:my-plugin.custom-task");
    });

    it("strips a plugin's templates-group entry in Design mode and keeps its icon entry", async () => {
        const handle = await openModeler({ engine: "c7", locale: "en" });
        registerPluginAppendEntries(handle);
        handle.setMode("design");

        openAppendMenuOn(handle);

        expect(templateCardNames()).toEqual([]);
        expect(navKeys(".am-panel").filter((key) => key?.endsWith("my-plugin.rest"))).toEqual([]);
        expect(navKeys(".am-bpmn-group")).toContain("grp:custom:my-plugin.custom-task");
    });

    it.each([
        [
            "C7",
            () => openAppendMenu({ engine: "c7", locale: "en", settings: CALL_ACTIVITY_FAVOURITE }),
        ],
        [
            "C8",
            () => openAppendMenu({ engine: "c8", locale: "en", settings: CALL_ACTIVITY_FAVOURITE }),
        ],
        ["Design", openDesignerAppendMenu],
    ])(
        "finds a %s element by its keyword and previews the description the arrow keys reach",
        async (_surface, openMenu) => {
            await openMenu();

            await userEvent.type(
                document.querySelector<HTMLInputElement>(".am-search-input")!,
                "child process",
            );
            await expect
                .poll(() => navKeys(".am-panel"))
                .toEqual(["fav:append-call-activity", "grp:subprocess:append-call-activity"]);

            await userEvent.keyboard("{ArrowDown}");

            const callActivity = document.querySelector<HTMLElement>(
                '[data-nav-key="grp:subprocess:append-call-activity"]',
            )!;
            await expect.element(callActivity).toHaveClass("am-bpmn-button--focused");
            const descriptionCard = () =>
                document.getElementById(callActivity.getAttribute("aria-describedby") ?? "");
            await expect
                .poll(() => descriptionCard()?.textContent)
                .toContain("Calls another process as a reusable subprocess");
            await expect.element(descriptionCard()!).toBeVisible();
        },
    );

    it("finds an element by its translated keyword in a German UI", async () => {
        await openAppendMenu({ locale: "de", settings: CALL_ACTIVITY_FAVOURITE });

        await userEvent.type(
            document.querySelector<HTMLInputElement>(".am-search-input")!,
            "Kindprozess",
        );

        await expect
            .poll(() => navKeys(".am-panel"))
            .toEqual(["fav:append-call-activity", "grp:subprocess:append-call-activity"]);
    });

    it("leaves the collapsed palette collapsed while the mouse rests on a description", async () => {
        await openAppendMenu({
            engine: "c8",
            locale: "en",
            elementTemplates: [ZEEBE_TASK_TEMPLATE],
        });
        await userEvent.type(
            document.querySelector<HTMLInputElement>(".am-search-input")!,
            "child process",
        );
        await expect
            .poll(() => document.querySelector(".am-hover-card-name")?.textContent)
            .toBe("Call activity");

        await userEvent.hover(document.querySelector<HTMLElement>(".am-hover-card")!);
        await afterPaint();

        expect(document.querySelector(".am-palette-panel")).not.toHaveClass(
            "am-palette-panel--expanded",
        );
    });

    it("places the description card beside the menu while the menu is still appearing", async () => {
        await openAppendMenu({ engine: "c8", locale: "en" });
        document
            .querySelector(".am-panel")!
            .getAnimations()
            .forEach((animation) => {
                animation.pause();
                animation.currentTime = 60;
            });

        await expect.poll(() => document.querySelector(".am-hover-card")).not.toBeNull();

        expect(
            document.querySelector(".am-hover-card")!.getBoundingClientRect().right,
        ).toBeLessThanOrEqual(document.querySelector(".am-panel")!.getBoundingClientRect().left);
    });

    it("keeps the panel inside the canvas when opened at its bottom-right corner", async () => {
        const handle = await openModeler({ engine: "c7", locale: "en" });
        const canvasBounds = handle.getService("canvas").getContainer().getBoundingClientRect();

        openAppendMenuOn(handle, { x: canvasBounds.right - 20, y: canvasBounds.bottom - 20 });

        const panel = document.querySelector<HTMLElement>(".am-panel")!;
        await expect
            .poll(() => panel.getBoundingClientRect().right)
            .toBeLessThanOrEqual(canvasBounds.right);
        const panelBounds = panel.getBoundingClientRect();
        expect(panelBounds.bottom).toBeLessThanOrEqual(canvasBounds.bottom);
        expect(panelBounds.left).toBeGreaterThanOrEqual(canvasBounds.left);
        expect(panelBounds.top).toBeGreaterThanOrEqual(canvasBounds.top);
    });

    it("appends a plain element connected to the source and undoes it in one step", async () => {
        const handle = await openAppendMenu({ locale: "en" });
        const elementRegistry = handle.getService("elementRegistry");
        const elementIdsBefore = elementRegistry.getAll().map((element) => element.id);

        click('[data-nav-key="grp:tasks:append-user-task"]');

        const appended = elementRegistry.filter(
            (element) => element.type === "bpmn:UserTask",
        ) as Shape[];
        expect(appended).toHaveLength(1);
        expect(appended[0].incoming.map((flow) => flow.source?.id)).toEqual(["Task_1"]);

        handle.getService("commandStack").undo();

        expect(elementRegistry.getAll().map((element) => element.id)).toEqual(elementIdsBefore);
    });
});

interface EditorPage {
    handle: BpmnModeler;
    panel: HTMLElement;
    panelClicks: EventTarget[];
}

const NARROW_CANVAS_WIDTH = 480;

const SCROLLING_TEMPLATES = Array.from({ length: 30 }, (_, index) => ({
    ...MAIL_TASK_TEMPLATE,
    id: `mail-task-${index}`,
    name: `Mail task ${index}`,
}));

// Shaped like the webviews' panel chrome: a narrow canvas beside a 400px properties panel.
async function openEditorPage(options: Partial<ModelerOptions> = {}): Promise<EditorPage> {
    await page.viewport(1280, 800);
    const editorPage = document.createElement("div");
    editorPage.style.cssText =
        "position:absolute;left:0;top:0;width:880px;height:640px;display:flex";
    const container = document.createElement("div");
    container.style.cssText = `flex:none;width:${NARROW_CANVAS_WIDTH}px;height:100%`;
    const panel = document.createElement("div");
    panel.style.cssText = "flex:none;width:400px;height:100%;overflow:auto";
    editorPage.append(container, panel);
    document.body.append(editorPage);
    mountedNodes.push(editorPage);
    const panelClicks: EventTarget[] = [];
    panel.addEventListener("click", (event) => {
        if (event.target) {
            panelClicks.push(event.target);
        }
    });
    const handle = await createModeler(container, {
        engine: "c7",
        locale: "en",
        propertiesPanel: { parent: panel },
        ...options,
    });
    handles.push(handle);
    await handle.loadDiagram(XML);
    await afterPaint();
    return { handle, panel, panelClicks };
}

function appendMenuPanel(): HTMLElement | null {
    return document.querySelector<HTMLElement>(".am-panel");
}

function selectTask(handle: BpmnModeler): void {
    const task = handle.getService<{ get(id: string): Shape }>("elementRegistry").get("Task_1");
    handle.getService<{ select(element: Shape): void }>("selection").select(task);
}

function selectedIds(handle: BpmnModeler): string[] {
    return handle
        .getService<{ get(): Shape[] }>("selection")
        .get()
        .map((element) => element.id);
}

// The menu focuses its search field in an effect, after it paints.
function isSearchFocused(): boolean {
    return document.activeElement?.classList.contains("am-search-input") ?? false;
}

function isCanvasFocused(handle: BpmnModeler): boolean {
    return handle.getService<{ isFocused(): boolean }>("canvas").isFocused();
}

// Painting normalises any CSS colour syntax to sRGB channels.
function brightness(cssColor: string): number {
    const context = document.createElement("canvas").getContext("2d")!;
    context.fillStyle = cssColor;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return (red + green + blue) / 3;
}

describe("append menu in an editor page", () => {
    afterEach(teardown);

    it.each([
        ["light", (value: number) => value > 128],
        ["dark", (value: number) => value < 128],
    ] as const)(
        "paints above the properties panel where it overhangs a narrow canvas in the %s theme",
        async (theme, matchesTheme) => {
            const { handle, panel } = await openEditorPage();
            handle.setTheme(theme);
            openAppendMenuOn(handle, { x: NARROW_CANVAS_WIDTH - 40, y: 200 });

            const menu = appendMenuPanel()!;
            await expect
                .poll(() => menu.getBoundingClientRect().right)
                .toBeGreaterThan(NARROW_CANVAS_WIDTH);
            const menuBounds = menu.getBoundingClientRect();
            const panelBounds = panel.getBoundingClientRect();
            const hit = document.elementFromPoint(
                (panelBounds.left + menuBounds.right) / 2,
                menuBounds.top + menuBounds.height / 2,
            );

            expect(handle.getService("canvas").getContainer().contains(menu)).toBe(true);
            expect(hit?.closest(".am-panel")).toBe(menu);
            expect(matchesTheme(brightness(getComputedStyle(menu).backgroundColor))).toBe(true);
        },
    );

    it("scrolls the template list under the wheel and leaves the canvas where it is", async () => {
        await page.viewport(1280, 800);
        // Wide enough that the description card opens beside the list, not over it.
        const handle = await openModeler({
            engine: "c7",
            locale: "en",
            elementTemplates: SCROLLING_TEMPLATES,
        });
        openAppendMenuOn(handle);
        const canvas = handle.getService("canvas");
        const viewboxBefore = canvas.viewbox();
        const list = document.querySelector<HTMLElement>(".am-template-list")!;
        await expect.poll(() => list.scrollHeight).toBeGreaterThan(list.clientHeight);

        await userEvent.wheel(list, { delta: { y: 200 } });

        await expect.poll(() => list.scrollTop).toBeGreaterThan(0);
        expect(canvas.viewbox()).toEqual(viewboxBefore);
        expect(appendMenuPanel()).not.toBeNull();
    });

    it("models with the keyboard alone: append, cancel, clear the selection and create", async () => {
        const { handle } = await openEditorPage();
        selectTask(handle);
        handle.getService("canvas").focus();

        await userEvent.keyboard("a");
        await expect.poll(isSearchFocused).toBe(true);
        // A gateway opens no label editor, which would keep the focus.
        await userEvent.keyboard("exclusive gateway");
        await expect
            .poll(() => document.querySelector(".am-bpmn-button--focused")?.getAttribute("title"))
            .toBe("Exclusive gateway");
        await userEvent.keyboard("{ArrowDown}{ArrowUp}{Enter}");

        const appended = handle
            .getService("elementRegistry")
            .filter((element) => element.type === "bpmn:ExclusiveGateway") as Shape[];
        expect(appended.map((shape) => shape.incoming.map((flow) => flow.source?.id))).toEqual([
            ["Task_1"],
        ]);
        expect(appendMenuPanel()).toBeNull();
        await expect.poll(() => isCanvasFocused(handle)).toBe(true);

        await userEvent.keyboard("a");
        await expect.poll(isSearchFocused).toBe(true);
        await userEvent.keyboard("{Escape}");

        expect(appendMenuPanel()).toBeNull();
        expect(selectedIds(handle)).toEqual([appended[0].id]);
        expect(isCanvasFocused(handle)).toBe(true);

        await userEvent.keyboard("{Escape}");

        expect(selectedIds(handle)).toEqual([]);

        await userEvent.keyboard("n");
        await expect.poll(isSearchFocused).toBe(true);
        await userEvent.keyboard("{Escape}");

        expect(appendMenuPanel()).toBeNull();
        expect(isCanvasFocused(handle)).toBe(true);
    });

    it("closes on a click in the properties panel and lets the click reach it", async () => {
        const { handle, panel, panelClicks } = await openEditorPage();
        openAppendMenuOn(handle, { x: NARROW_CANVAS_WIDTH - 40, y: 300 });
        await expect.poll(() => appendMenuPanel()).not.toBeNull();
        const header = panel.querySelector<HTMLElement>(".bio-properties-panel-header")!;

        await userEvent.click(header);

        expect(appendMenuPanel()).toBeNull();
        expect(panelClicks.some((target) => header.contains(target as Node))).toBe(true);
    });
});
