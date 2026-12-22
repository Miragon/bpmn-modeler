import { EditorView } from "@codemirror/view";
import Modeler from "bpmn-js/lib/Modeler";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import bpmnLintingModule from "bpmn-js-bpmnlint";
import type { ModuleDeclaration } from "didi";
import type EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDirectEditingContent } from "@miragon/bpmn-modeler-clipboard";
import { getPopupMenuContext } from "@miragon/bpmn-modeler-append-menu";
import { readRemountablePanel } from "@miragon/bpmn-modeler-properties-panel/upstreamInternals/panelRendererInternals";

import { LintingInternals } from "./bpmnlint/adapter/in/upstreamInternals/lintingInternals";
import {
    dropStackedActions,
    resetOpenExecution,
    stackedActions,
} from "./kernel/service/upstreamInternals/commandStackInternals";
import { labelPropertyOf } from "./kernel/service/upstreamInternals/labelPropertyInternals";
import {
    labelReachedBy,
    laneRefUpdatesOf,
} from "./kernel/service/upstreamInternals/bpmnUpdaterInternals";
import {
    type DiagramElements,
    membershipsAt,
} from "./kernel/service/upstreamInternals/listMembershipInternals";
import {
    associationTargetsOf,
    dataStorePlaneOf,
    detachedPlaneOf,
    labelledGroupOf,
    newSourceOf,
    type PlaneUpdater,
} from "./kernel/service/upstreamInternals/undoneReferenceInternals";
import {
    DI_ORDERING_SERVICE,
    replacedShapesOf,
    SHAPE_REPLACED,
} from "./kernel/service/upstreamInternals/diOrderingInternals";
import { readOpenLabelEditor } from "./kernel/service/upstreamInternals/directEditingInternals";
import {
    dockAsImported,
    importDrawsLabel,
    importedChildren,
    importedDataStoreParent,
    importedLabel,
    keepingLabelDi,
    type LabelTarget,
    type LabelTextRenderer,
    importedOrder,
} from "./kernel/service/upstreamInternals/canvasPatchInternals";
import {
    DRY_RUN_SERVICES,
    dryRunImport,
    importWithParsedText,
} from "./kernel/service/upstreamInternals/importInternals";
import {
    type ClaimedIds,
    type DrilldownOverlays,
    markAsDrawn,
    renewDrilldown,
    type StructureImporter,
} from "./kernel/service/upstreamInternals/structuralPatchInternals";
import {
    DATA_ASSOCIATIONS_XML,
    NESTED_POOL_XML,
    PLAIN_DATA_XML,
    REFERENCES_XML,
} from "./__fixtures__/peerPatchXml";
import { createModeler } from "./composition/createModeler";
import { mountCanvas, mountWithPanel, removeMounts } from "./testing/surfaceMount";

/**
 * Pins the private upstream shapes the typed adapters (WP1) reach into against
 * the *installed* bpmn-js / diagram-js / bpmn-js-bpmnlint — so a renovate bump
 * that moves `directEditing._textbox.content` or `_active`, `popupMenu._getContext`,
 * the search pad's results and Escape restore,
 * `commandStack._currentExecution`, the properties panel's field ids and pop-up
 * button that the panel input put-back reads, the
 * `linting` overlay bookkeeping or the `saveXML` result contract fails here
 * loudly rather than silently no-op'ing in production. Runs against real
 * Chromium because direct editing and the popup menu need layout and focus
 * jsdom lacks.
 */

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:task id="Task_1" name="A" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">
        <dc:Bounds x="200" y="200" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

let modeler: Modeler | undefined;

beforeEach(async () => {
    modeler = new Modeler({
        container: mountCanvas(),
        additionalModules: [bpmnLintingModule as ModuleDeclaration],
    });
    await modeler.importXML(XML);
});

afterEach(() => {
    modeler?.destroy();
    modeler = undefined;
    removeMounts();
});

function task(): unknown {
    return modeler!.get<{ get(id: string): unknown }>("elementRegistry").get("Task_1");
}

describe("getDirectEditingContent (diagram-js-direct-editing shape pin)", () => {
    it("returns the contenteditable overlay for the active editing session", () => {
        const directEditing = modeler!.get<{ activate(element: unknown): void }>("directEditing");
        directEditing.activate(task());

        const content = getDirectEditingContent(directEditing);

        expect(content).toBeInstanceOf(HTMLElement);
        expect(content.isContentEditable).toBe(true);
    });

    it.each([
        ["no textbox", {}],
        ["empty textbox", { _textbox: {} }],
    ])("throws when the shape is unexpected (%s)", (_label, value) => {
        expect(() => getDirectEditingContent(value)).toThrow(/diagram-js-direct-editing/);
    });
});

describe("readOpenLabelEditor (diagram-js-direct-editing shape pin)", () => {
    it("reads the edited element, the label it opened with and the contenteditable", () => {
        const directEditing = modeler!.get<{ activate(element: unknown): void }>("directEditing");
        directEditing.activate(task());

        const open = readOpenLabelEditor(directEditing);

        expect(open.element).toBe(task());
        expect(open.startText).toBe("A");
        expect(open.content.isContentEditable).toBe(true);
    });

    it.each([
        ["no open editor", { _active: null, _textbox: { content: document.createElement("div") } }],
        ["no start text", { _active: { element: { id: "Task_1" }, context: {} } }],
        ["no textbox", { _active: { element: { id: "Task_1" }, context: { text: "A" } } }],
    ])("throws when the shape is unexpected (%s)", (_label, value) => {
        expect(() => readOpenLabelEditor(value)).toThrow(/diagram-js-direct-editing/);
    });
});

describe("resetOpenExecution (diagram-js CommandStack shape pin)", () => {
    interface CommandStack {
        registerHandler(command: string, handler: new () => object): void;
        execute(command: string, context: object): void;
    }

    it("ends the execution a throwing command left open, so the next one fires commandStack.changed", () => {
        const commandStack = modeler!.get<CommandStack>("commandStack");
        commandStack.registerHandler(
            "test.throw",
            class {
                execute(): never {
                    throw new Error("thrown");
                }
            },
        );
        expect(resetOpenExecution(commandStack)).toBeUndefined();
        expect(() => commandStack.execute("test.throw", {})).toThrow("thrown");

        expect(resetOpenExecution(commandStack)).toEqual({ command: "test.throw" });

        const changed = vi.fn();
        modeler!.get<EventBus>("eventBus").on("commandStack.changed", changed);
        modeler!
            .get<{ moveShape(shape: unknown, delta: object): void }>("modeling")
            .moveShape(task(), { x: 0, y: 10 });
        expect(changed).toHaveBeenCalledTimes(1);
    });

    function registerThrowing(commandStack: CommandStack, command: string): void {
        commandStack.registerHandler(
            command,
            class {
                execute(): never {
                    throw new Error("thrown");
                }
            },
        );
    }

    function startEventAndFlow(): { startEvent: unknown; flow: unknown } {
        const modeling = modeler!.get<{
            createShape(attrs: object, position: object, parent: unknown): unknown;
            connect(source: unknown, target: unknown): unknown;
        }>("modeling");
        const root = modeler!.get<{ getRootElement(): unknown }>("canvas").getRootElement();
        const startEvent = modeling.createShape(
            { type: "bpmn:StartEvent" },
            { x: 100, y: 240 },
            root,
        );
        return { startEvent, flow: modeling.connect(startEvent, task()) };
    }

    it("names the element the outermost action's context holds, not the nested command's that threw", () => {
        const commandStack = modeler!.get<CommandStack>("commandStack");
        const { startEvent } = startEventAndFlow();
        registerThrowing(commandStack, "test.throwNested");
        commandStack.registerHandler(
            "test.outer",
            class {
                preExecute(): void {
                    commandStack.execute("test.throwNested", { shape: startEvent });
                }
            },
        );
        expect(() => commandStack.execute("test.outer", { shape: task() })).toThrow("thrown");

        expect(resetOpenExecution(commandStack)).toEqual({
            command: "test.throwNested",
            element: task(),
        });
    });

    it.each<[string, (elements: { task: unknown; flow: unknown }) => object, "task" | "flow"]>([
        ["element", ({ task }) => ({ element: task }), "task"],
        ["shape", ({ task }) => ({ shape: task }), "task"],
        ["connection", ({ flow }) => ({ connection: flow }), "flow"],
        ["elements", ({ task, flow }) => ({ elements: [task, flow] }), "task"],
        ["shapes", ({ task, flow }) => ({ shapes: [task, flow] }), "task"],
    ])("names the element a context holds under %s", (_key, contextOf, named) => {
        const commandStack = modeler!.get<CommandStack>("commandStack");
        const elements = { task: task(), flow: startEventAndFlow().flow };
        registerThrowing(commandStack, "test.throw");
        expect(() => commandStack.execute("test.throw", contextOf(elements))).toThrow("thrown");

        expect(resetOpenExecution(commandStack)?.element).toBe(elements[named]);
    });

    it.each([
        ["no current execution", {}],
        ["no actions", { _currentExecution: { dirty: [] } }],
        ["no dirty list", { _currentExecution: { actions: [] } }],
        ["an action without its command", { _currentExecution: { actions: [{}], dirty: [] } }],
    ])("throws when the shape is unexpected (%s)", (_label, value) => {
        expect(() => resetOpenExecution(value)).toThrow(/diagram-js CommandStack/);
    });
});

describe("stackedActions and dropStackedActions (diagram-js CommandStack history pin)", () => {
    interface HistoryStack {
        undo(): void;
        canUndo(): boolean;
        canRedo(): boolean;
    }

    interface LabelModeling {
        updateLabel(element: unknown, text: string): void;
        moveElements(elements: unknown[], delta: { x: number; y: number }): void;
    }

    const modeling = () => modeler!.get<LabelModeling>("modeling");
    const commandStack = () => modeler!.get<HistoryStack>("commandStack");

    it("reads every action in the order it ran, one id per undo step, and how many an undo can take", () => {
        modeling().updateLabel(task(), "B");
        modeling().moveElements([task()], { x: 10, y: 0 });
        commandStack().undo();

        const { actions, undoable } = stackedActions(commandStack());

        expect(actions[0]).toMatchObject({ command: "element.updateLabel" });
        expect(actions.find(({ command }) => command === "shape.move")).toMatchObject({
            context: expect.objectContaining({ shape: task() }),
        });
        const steps = new Set(actions.map(({ step }) => step));
        expect(steps.size).toBe(2);
        expect(actions.slice(0, undoable).every(({ step }) => step === actions[0].step)).toBe(true);
        expect(actions.slice(undoable).every(({ step }) => step !== actions[0].step)).toBe(true);
    });

    it("drops undoable actions from the bottom and redoable ones from the top", () => {
        modeling().updateLabel(task(), "B");
        modeling().moveElements([task()], { x: 10, y: 0 });
        commandStack().undo();
        const { actions, undoable } = stackedActions(commandStack());

        dropStackedActions(commandStack(), undoable, actions.length - undoable);

        expect(commandStack().canUndo()).toBe(false);
        expect(commandStack().canRedo()).toBe(false);
        expect(stackedActions(commandStack())).toEqual({ actions: [], undoable: 0 });
    });

    it("keeps a step that undoes and redoes after the others were dropped", () => {
        modeling().updateLabel(task(), "B");
        modeling().moveElements([task()], { x: 10, y: 0 });
        const first = stackedActions(commandStack()).actions.filter(
            ({ step }, _index, all) => step === all[0].step,
        ).length;

        dropStackedActions(commandStack(), first, 0);
        commandStack().undo();

        expect(commandStack().canUndo()).toBe(false);
        expect(
            modeler!.get<{ get(id: string): { x: number } }>("elementRegistry").get("Task_1").x,
        ).toBe(200);
        expect(
            modeler!
                .get<{ get(id: string): { businessObject: { name: string } } }>("elementRegistry")
                .get("Task_1").businessObject.name,
        ).toBe("B");
    });

    it.each([
        ["no history", {}],
        ["an index past the history", { _stack: [], _stackIdx: 0 }],
        ["an action without its id", { _stack: [{ command: "x" }], _stackIdx: 0 }],
    ])("throws when the shape is unexpected (%s)", (_label, value) => {
        expect(() => stackedActions(value)).toThrow(/diagram-js CommandStack/);
    });
});

describe("labelPropertyOf (bpmn-js getLabelAttr pin)", () => {
    const GROUPED = XML.replace(
        '<bpmn:task id="Task_1" name="A" />',
        '<bpmn:task id="Task_1" name="A" /><bpmn:textAnnotation id="Note_1"><bpmn:text>Note</bpmn:text></bpmn:textAnnotation><bpmn:group id="Group_1" categoryValueRef="Value_1" />',
    )
        .replace(
            "</bpmn:process>",
            '</bpmn:process><bpmn:category id="Category_1"><bpmn:categoryValue id="Value_1" value="Team" /></bpmn:category>',
        )
        .replace(
            "</bpmndi:BPMNPlane>",
            '<bpmndi:BPMNShape id="Note_1_di" bpmnElement="Note_1"><dc:Bounds x="400" y="100" width="100" height="30" /></bpmndi:BPMNShape><bpmndi:BPMNShape id="Group_1_di" bpmnElement="Group_1"><dc:Bounds x="150" y="150" width="300" height="200" /></bpmndi:BPMNShape></bpmndi:BPMNPlane>',
        );

    it.each([
        ["a task", "Task_1", "Task_1", "name"],
        ["a text annotation", "Note_1", "Note_1", "text"],
        ["a group, through its category value", "Group_1", "Value_1", "value"],
    ])("names the property a label update of %s writes", async (_name, id, owner, key) => {
        await modeler!.importXML(GROUPED);
        interface LabelOwner {
            readonly id: string;
            readonly [key: string]: unknown;
            readonly categoryValueRef?: LabelOwner;
        }
        const element = modeler!
            .get<{ get(id: string): { businessObject: LabelOwner } }>("elementRegistry")
            .get(id);
        modeler!
            .get<{ updateLabel(element: unknown, text: string): void }>("modeling")
            .updateLabel(element, "Renamed");

        expect(labelPropertyOf(element.businessObject)).toEqual({ owner, key });
        const ownerObject =
            owner === id ? element.businessObject : element.businessObject.categoryValueRef;
        expect(ownerObject?.[key]).toBe("Renamed");
    });
});

describe("getPopupMenuContext (diagram-js popupMenu shape pin)", () => {
    it("collects entries for the bpmn-replace provider", () => {
        const popupMenu = modeler!.get("popupMenu");

        const context = getPopupMenuContext(popupMenu, task(), "bpmn-replace");

        expect(Object.keys(context.entries).length).toBeGreaterThan(0);
        expect(typeof context.headerEntries).toBe("object");
        expect(context.empty).toBe(false);
    });

    it("throws when popupMenu carries no _getContext", () => {
        expect(() => getPopupMenuContext({}, task(), "bpmn-replace")).toThrow(
            /diagram-js popupMenu/,
        );
    });
});

describe("LintingInternals (bpmn-js-bpmnlint linting shape pin)", () => {
    it("tracks the overlay the vendor creates for an element's issues", () => {
        const linting = new LintingInternals(modeler!.get("linting"));
        const issues = linting.formatIssues({
            "label-required": [{ id: "Task_1", message: "Missing label", category: "warn" }],
        });

        linting.createElementOverlays("Task_1", issues.Task_1);

        const overlayId = linting.overlayIdOf("Task_1");
        expect(overlayId).toBeDefined();
        expect(modeler!.get<{ get(id: string): unknown }>("overlays").get(overlayId!)).toBeTruthy();

        linting.clearOverlays();
        expect(linting.overlayIdOf("Task_1")).toBeUndefined();
    });

    it("throws when linting lacks its private members", () => {
        expect(
            () => new LintingInternals({ lint: vi.fn(), update: vi.fn(), isActive: vi.fn() }),
        ).toThrow(/bpmn-js-bpmnlint linting/);
    });
});

describe("saveXML (bpmn-js export contract pin)", () => {
    it("resolves with the XML, preamble included", async () => {
        const { xml } = await modeler!.saveXML({ format: true });

        expect(xml).toMatch(/^<\?xml /);
    });

    it("rejects with a serialisation failure instead of resolving it as { error }", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        const failure = new Error("serialisation failed");
        modeler!.get<EventBus>("eventBus").once("saveXML.serialized", () => {
            throw failure;
        });

        await expect(modeler!.saveXML({ format: true })).rejects.toBe(failure);
        consoleError.mockRestore();
    });
});

describe("importInternals (bpmn-js import shape pin)", () => {
    interface Moddle {
        fromXML(xml: string, type: string): Promise<{ rootElement: unknown }>;
    }

    it("lets importXML take its parse from the moddle service at once", async () => {
        const moddle = modeler!.get<Moddle>("moddle");
        const parsed = await moddle.fromXML(XML, "bpmn:Definitions");
        const parse = vi.spyOn(moddle, "fromXML");

        const { parse: how } = await importWithParsedText(
            moddle,
            (xml) => modeler!.importXML(xml),
            XML,
            parsed,
        );

        expect(how).toBe("handedOver");
        expect(parse).not.toHaveBeenCalled();
        expect(modeler!.getDefinitions()).toBe(parsed.rootElement);
    });

    it("draws with importBpmnDiagram asking only the services the dry run stands in for", async () => {
        const { rootElement } = await modeler!
            .get<Moddle>("moddle")
            .fromXML(XML, "bpmn:Definitions");
        const asked: string[] = [];

        await expect(dryRunImport(rootElement, asked)).resolves.toMatchObject({ kind: "drawable" });
        expect([...new Set(asked)].sort()).toEqual([...DRY_RUN_SERVICES].sort());
    });
});

describe("structuralPatchInternals (bpmn-js import of one element pin)", () => {
    /* eslint-disable @typescript-eslint/no-explicit-any -- bpmn-js canvas elements */
    const get = <S = any>(name: string): S => modeler!.get<S>(name);
    const drawn = (id: string) => get("elementRegistry").get(id);

    /** Adds an element of `type` with its DI to the process, as a patch adds an incoming one. */
    const addToProcess = (type: string, attributes: object, di: object = {}) => {
        const [process] = modeler!.getDefinitions().rootElements as any[];
        const semantic = get("moddle").create(type, { id: "Added", ...attributes });
        semantic.$parent = process;
        const bounds = get("moddle").create("dc:Bounds", { x: 400, y: 200, width: 50, height: 50 });
        const shape = get("moddle").create("bpmndi:BPMNShape", {
            bpmnElement: semantic,
            bounds,
            ...di,
        });
        return { semantic, di: shape, root: get("canvas").getRootElement() };
    };

    it("draws one element with its label below its parent outside an import, and announces it", () => {
        const added = vi.fn();
        get("eventBus").on("bpmnElement.added", ({ element }: any) => added(element.id));
        const { semantic, di, root } = addToProcess("bpmn:StartEvent", { name: "New" });

        const element = get<StructureImporter<any>>("bpmnImporter").add(semantic, di, root);

        expect(drawn("Added")).toBe(element);
        expect(element).toMatchObject({ parent: root, businessObject: semantic, di });
        expect(drawn("Added_label")).toMatchObject({ parent: root, labelTarget: element });
        expect(added.mock.calls).toEqual([["Added"]]);
    });

    it("draws a label alone for an element that has none", () => {
        const { semantic, di, root } = addToProcess("bpmn:StartEvent", {});
        const importer = get<StructureImporter<any>>("bpmnImporter");
        const element = importer.add(semantic, di, root);
        expect(element.label).toBeUndefined();

        semantic.name = "New";
        expect(importer.addLabel(semantic, di, element)).toBe(drawn("Added_label"));
        expect(element.label).toBe(drawn("Added_label"));
    });

    it("gives a sub-process its button when it has a plane, and takes it away without one", () => {
        const overlays = get<DrilldownOverlays<any>>("drilldownOverlayBehavior");
        const { semantic, di, root } = addToProcess("bpmn:SubProcess", {});
        const importer = get<StructureImporter<any>>("bpmnImporter");
        const shape = importer.add(semantic, di, root);
        const buttons = () => get("overlays").get({ element: shape, type: "drilldown" }).length;
        renewDrilldown(overlays, shape);
        expect(buttons()).toBe(0);

        const plane = importer.add(
            semantic,
            get("moddle").create("bpmndi:BPMNPlane", { bpmnElement: semantic }),
        );
        renewDrilldown(overlays, shape);
        expect(buttons()).toBe(1);

        get("canvas").removeRootElement(plane);
        renewDrilldown(overlays, shape);
        expect(buttons()).toBe(0);
    });

    it("holds an imported id until it is unclaimed", () => {
        const { ids } = get<{ ids: ClaimedIds & { assigned(id: string): unknown } }>("moddle");
        expect(ids.assigned("Task_1")).toBeTruthy();

        ids.unclaim("Task_1");
        expect(ids.assigned("Task_1")).toBeFalsy();
        ids.claim("Task_1", (task() as any).businessObject);
        expect(ids.assigned("Task_1")).toBeTruthy();
    });

    it("marks a drawn exclusive gateway's DI, which the incoming DI then gets too", () => {
        const { semantic, di, root } = addToProcess("bpmn:ExclusiveGateway", {});
        get<StructureImporter<any>>("bpmnImporter").add(semantic, di, root);
        expect(di.isMarkerVisible).toBe(true);

        const incoming = get("moddle").create("bpmndi:BPMNShape", {});
        markAsDrawn(incoming, di);
        expect(incoming.isMarkerVisible).toBe(true);
    });
    /* eslint-enable @typescript-eslint/no-explicit-any */
});

describe("bpmnUpdaterInternals (bpmn-js semantic parent and lane refs shape pin)", () => {
    const LANE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Participant_1" processRef="Process_1" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1">
    <bpmn:laneSet id="LaneSet_1">
      <bpmn:lane id="Lane_1"><bpmn:flowNodeRef>Task_1</bpmn:flowNodeRef></bpmn:lane>
    </bpmn:laneSet>
    <bpmn:task id="Task_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Collaboration_1">
      <bpmndi:BPMNShape id="Participant_1_di" bpmnElement="Participant_1" isHorizontal="true"><dc:Bounds x="100" y="60" width="600" height="200" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_1_di" bpmnElement="Lane_1" isHorizontal="true"><dc:Bounds x="130" y="60" width="570" height="200" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="200" y="100" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

    interface LaneElement {
        businessObject: { lanes: unknown[]; $parent: unknown };
        parent: { businessObject: unknown };
    }

    const laneTask = () =>
        modeler!.get<{ get(id: string): LaneElement }>("elementRegistry").get("Task_1");

    it("computes a staying flow node's update as leaving and entering its lane", async () => {
        await modeler!.importXML(LANE_XML);
        const task = laneTask();
        const lane = task.businessObject.lanes[0];

        expect(laneRefUpdatesOf([task], [])).toEqual([
            { flowNode: task.businessObject, add: [lane], remove: [lane] },
        ]);
    });

    it("applies the updates preset in the lane.updateRefs context", async () => {
        await modeler!.importXML(LANE_XML);
        const task = laneTask();
        const lane = task.businessObject.lanes[0];

        modeler!
            .get<{ execute(command: string, context: object): void }>("commandStack")
            .execute("lane.updateRefs", {
                flowNodeShapes: [task],
                laneShapes: [],
                updates: [{ flowNode: task.businessObject, add: [], remove: [lane] }],
            });

        expect(task.businessObject.lanes).toEqual([]);
    });

    it("hands a move inside a pool to updateSemanticParent with the participant", async () => {
        await modeler!.importXML(LANE_XML);
        const task = laneTask();
        const updateSemanticParent = vi.spyOn(
            modeler!.get<{ updateSemanticParent(...args: unknown[]): void }>("bpmnUpdater"),
            "updateSemanticParent",
        );

        modeler!
            .get<{ moveElements(elements: unknown[], delta: object): void }>("modeling")
            .moveElements([task], { x: 0, y: 10 });

        expect(updateSemanticParent).toHaveBeenCalledWith(
            task.businessObject,
            task.parent.businessObject,
        );
    });
});

describe("listMembershipInternals and undoneReferenceInternals (bpmn-js undo pin)", () => {
    const UNDO_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:category id="Category_1"><bpmn:categoryValue id="Value_1" value="V" /></bpmn:category>
  <bpmn:process id="Process_1">
    <bpmn:exclusiveGateway id="Gateway_1" default="Flow_1"><bpmn:categoryValueRef>Value_1</bpmn:categoryValueRef><bpmn:outgoing>Flow_1</bpmn:outgoing></bpmn:exclusiveGateway>
    <bpmn:task id="Task_1" name="A"><bpmn:incoming>Flow_1</bpmn:incoming><bpmn:property id="Property_1" name="__targetRef_placeholder" /><bpmn:dataInputAssociation id="DataIn_1"><bpmn:sourceRef>Data_1</bpmn:sourceRef><bpmn:targetRef>Property_1</bpmn:targetRef></bpmn:dataInputAssociation></bpmn:task>
    <bpmn:boundaryEvent id="Boundary_1" attachedToRef="Task_1" />
    <bpmn:task id="Task_2" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Gateway_1" targetRef="Task_1" />
    <bpmn:dataObjectReference id="Data_1" dataObjectRef="Object_1" />
    <bpmn:dataObject id="Object_1" />
    <bpmn:subProcess id="Sub_1"><bpmn:task id="Inner_1" /></bpmn:subProcess>
    <bpmn:group id="Group_1" categoryValueRef="Value_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Gateway_1_di" bpmnElement="Gateway_1"><dc:Bounds x="100" y="115" width="50" height="50" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="200" y="100" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Boundary_1_di" bpmnElement="Boundary_1"><dc:Bounds x="232" y="162" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2"><dc:Bounds x="200" y="400" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Data_1_di" bpmnElement="Data_1"><dc:Bounds x="232" y="250" width="36" height="50" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_1_di" bpmnElement="Sub_1" isExpanded="false"><dc:Bounds x="400" y="100" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Group_1_di" bpmnElement="Group_1"><dc:Bounds x="80" y="80" width="240" height="120" /></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1"><di:waypoint x="150" y="140" /><di:waypoint x="200" y="140" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="DataIn_1_di" bpmnElement="DataIn_1"><di:waypoint x="250" y="250" /><di:waypoint x="250" y="180" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="Diagram_2">
    <bpmndi:BPMNPlane id="Plane_2" bpmnElement="Sub_1">
      <bpmndi:BPMNShape id="Inner_1_di" bpmnElement="Inner_1"><dc:Bounds x="200" y="100" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

    interface PinnedElement {
        readonly children?: readonly PinnedElement[];
        readonly label?: object;
        readonly di: {
            readonly isExpanded?: boolean;
            readonly label?: { readonly bounds?: object };
        };
        readonly businessObject: {
            readonly name?: string;
            readonly categoryValueRef?: object | null;
            readonly dataObjectRef?: { readonly $parent?: object };
            readonly default?: unknown;
            readonly processRef?: object;
            readonly $parent?: { readonly $type?: string } | null;
            readonly targetRef?: { readonly id: string } | null;
        };
    }
    type Event = { command: string; context: object };

    beforeEach(() => modeler!.importXML(UNDO_XML));

    const element = (id: string) =>
        modeler!.get<{ get(id: string): PinnedElement | undefined }>("elementRegistry").get(id)!;
    const modeling = () =>
        modeler!.get<{
            removeElements(elements: unknown[]): void;
            moveElements(elements: unknown[], delta: { x: number; y: number }): void;
            createShape(shape: object, position: object, parent: unknown): unknown;
            updateLabel(element: unknown, text: string): void;
            toggleCollapse(shape: unknown): void;
        }>("modeling");
    const commandStack = () => modeler!.get<{ undo(): void; redo(): void }>("commandStack");
    const replace = (id: string, target: object) =>
        modeler!
            .get<{ replaceElement(element: unknown, target: object): PinnedElement }>("bpmnReplace")
            .replaceElement(element(id), target);
    const listen = (event: string, listener: (event: Event) => void) =>
        modeler!.get<EventBus>("eventBus").on(event, 100, listener);

    /** The lists `run`'s commands are read to take members out of, one line per command and list. */
    function listsOf(run: () => unknown): Set<string> {
        const diagram: DiagramElements = {
            root: () => modeler!.get<{ getRootElement(): unknown }>("canvas").getRootElement(),
            all: () => modeler!.get<{ getAll(): unknown[] }>("elementRegistry").getAll(),
            definitions: () => modeler!.getDefinitions() as object,
        };
        const lists = new Set<string>();
        listen("commandStack.execute", ({ command, context }) => {
            for (const { property } of membershipsAt(command, context, diagram)) {
                lists.add(`${command}: ${property}`);
            }
        });
        run();
        return lists;
    }

    it.each<[string, () => unknown, readonly string[]]>([
        [
            "a flow",
            () => modeling().removeElements([element("Flow_1")]),
            [
                "connection.delete: flowElements",
                "connection.delete: outgoing",
                "connection.delete: incoming",
            ],
        ],
        [
            "a data input association",
            () => modeling().removeElements([element("DataIn_1")]),
            ["connection.delete: dataInputAssociations"],
        ],
        [
            "a boundary event",
            () => modeling().removeElements([element("Boundary_1")]),
            ["shape.delete: flowElements"],
        ],
        [
            "a group",
            () => modeling().removeElements([element("Group_1")]),
            [
                "shape.delete: artifacts",
                "shape.delete: categoryValue",
                "shape.delete: rootElements",
                "group.updateRefs: categoryValueRef",
            ],
        ],
        [
            "a collapsed sub-process",
            () => modeling().removeElements([element("Sub_1")]),
            ["shape.delete: flowElements", "shape.delete: diagrams"],
        ],
        [
            "the process, for a collaboration",
            () =>
                modeling().createShape(
                    { type: "bpmn:Participant", width: 900, height: 600 },
                    { x: 400, y: 300 },
                    element("Process_1"),
                ),
            ["canvas.updateRoot: rootElements"],
        ],
    ])("reads the lists a command takes %s out of", (_name, run, expected) => {
        expect([...listsOf(run)]).toEqual(expect.arrayContaining([...expected]));
    });

    it("appends a deleted flow element to its process on undo", () => {
        modeling().removeElements([element("Task_1")]);
        commandStack().undo();

        const process = element("Process_1").businessObject as { flowElements?: { id: string }[] };
        expect(process.flowElements!.map(({ id }) => id).indexOf("Task_1")).toBeGreaterThan(
            process.flowElements!.map(({ id }) => id).indexOf("Sub_1"),
        );
    });

    it("drops a changed gateway's default flow on redo, its new source's", () => {
        const sources: unknown[] = [];
        listen("commandStack.connection.reconnect.revert", ({ context }) =>
            sources.push(newSourceOf(context)?.default),
        );
        const flow = element("Flow_1").businessObject;

        const gateway = replace("Gateway_1", { type: "bpmn:InclusiveGateway" });
        expect(gateway.businessObject.default).toBe(flow);
        commandStack().undo();
        commandStack().redo();

        expect(sources).toEqual([flow]);
        expect(gateway.businessObject.default).toBeUndefined();
    });

    it("gives a restored data input association a new placeholder property", () => {
        const targets: unknown[] = [];
        const read = ({ context }: Event) => {
            const { targetRef, placeholders } = associationTargetsOf(context)!;
            targets.push([
                (targetRef as { id: string } | null)?.id,
                ...placeholders.map(({ property }) => property && "placeholder"),
            ]);
        };
        listen("commandStack.connection.delete.execute", read);
        listen("commandStack.connection.delete.executed", read);
        const association = element("DataIn_1").businessObject;

        modeling().removeElements([element("DataIn_1")]);
        commandStack().undo();

        expect(targets).toEqual([["Property_1", "placeholder"], [undefined]]);
        expect(association.targetRef!.id).toMatch(/^Property_/);
        expect(association.targetRef!.id).not.toBe("Property_1");
    });

    it("draws an empty plane on the undo of a collapsed sub-process's type change", () => {
        const detached: unknown[] = [];
        listen("commandStack.shape.replace.preExecuted", ({ context }) =>
            detached.push(detachedPlaneOf(context)),
        );
        const [shape, plane] = [element("Sub_1"), element("Sub_1_plane")];
        expect(plane.children).toHaveLength(1);

        replace("Sub_1", { type: "bpmn:Transaction", isExpanded: false });
        commandStack().undo();

        expect(detached).toEqual([[shape, plane]]);
        expect(element("Sub_1_plane").children).toHaveLength(0);
    });

    it("loses the process of a data store in a collaboration on the undo of its delete", async () => {
        await modeler!.importXML(
            UNDO_XML.replace(
                '<bpmn:process id="Process_1">',
                '<bpmn:collaboration id="Collaboration_1"><bpmn:participant id="Pool_1" processRef="Process_1" /></bpmn:collaboration><bpmn:process id="Process_1"><bpmn:dataStoreReference id="Store_1" />',
            )
                .replace('bpmnElement="Process_1">', 'bpmnElement="Collaboration_1">')
                .replace(
                    '<bpmndi:BPMNShape id="Gateway_1_di"',
                    '<bpmndi:BPMNShape id="Pool_1_di" bpmnElement="Pool_1" isHorizontal="true"><dc:Bounds x="0" y="0" width="700" height="600" /></bpmndi:BPMNShape><bpmndi:BPMNShape id="Store_1_di" bpmnElement="Store_1"><dc:Bounds x="800" y="100" width="50" height="50" /></bpmndi:BPMNShape><bpmndi:BPMNShape id="Gateway_1_di"',
                ),
        );
        const store = element("Store_1").businessObject;
        const held = dataStorePlaneOf({ shape: element("Store_1") })!;
        expect(store.$parent).toBe(element("Pool_1").businessObject.processRef);

        modeling().removeElements([element("Store_1")]);
        commandStack().undo();

        expect(store.$parent).toBeNull();
        expect(dataStorePlaneOf({ shape: element("Store_1") })).toBeUndefined();
        modeler!.get<PlaneUpdater>("bpmnUpdater").updateDiParent(held.di, held.plane);
        expect(dataStorePlaneOf({ shape: element("Store_1") })).toEqual(held);
    });

    it("hands a data object to the container of the reference whose delete it reverts", async () => {
        await modeler!.importXML(
            UNDO_XML.replace(
                '<bpmn:task id="Inner_1" />',
                '<bpmn:task id="Inner_1" /><bpmn:dataObjectReference id="Data_2" dataObjectRef="Object_1" />',
            ).replace(
                '<bpmndi:BPMNShape id="Inner_1_di"',
                '<bpmndi:BPMNShape id="Data_2_di" bpmnElement="Data_2"><dc:Bounds x="400" y="100" width="36" height="50" /></bpmndi:BPMNShape><bpmndi:BPMNShape id="Inner_1_di"',
            ),
        );
        const { dataObjectRef } = element("Data_1").businessObject;
        expect(dataObjectRef!.$parent).toBe(element("Process_1").businessObject);

        modeling().removeElements([element("Data_2")]);
        commandStack().undo();

        expect(dataObjectRef!.$parent).toBe(element("Sub_1").businessObject);
    });

    it("clears a drawn group's category value on the undo of its first label", async () => {
        await modeler!.importXML(UNDO_XML.replace(' value="V"', ""));
        const groups: unknown[] = [];
        listen("commandStack.label.create.execute", ({ context }) =>
            groups.push(labelledGroupOf(context)),
        );
        const group = element("Group_1").businessObject;
        expect(group.categoryValueRef).toBeDefined();

        modeling().updateLabel(element("Group_1"), "Money");
        commandStack().undo();

        expect(groups).toEqual([group]);
        expect(group.categoryValueRef).toBeNull();
    });

    it("leaves an empty name and a label's bounds on the undo of a first naming", () => {
        const { businessObject, di } = element("Gateway_1");
        const reached: unknown[] = [];
        listen("commandStack.label.create.execute", ({ context }) =>
            reached.push(labelReachedBy(context)?.target),
        );

        modeling().updateLabel(element("Gateway_1"), "Which?");
        commandStack().undo();

        expect(reached).toEqual([element("Gateway_1")]);
        expect(businessObject.name).toBe("");
        expect(di.label?.bounds).toBeDefined();
    });

    it("names the target of a deleted label in the context alone", () => {
        const { label } = element("Group_1");
        const reached: unknown[] = [];
        listen("commandStack.shape.delete.executed", ({ context }) =>
            reached.push(labelReachedBy(context)),
        );

        modeling().removeElements([label]);

        expect(reached).toEqual([{ label, target: element("Group_1") }]);
    });

    it("writes isExpanded on the undo of a toggle whose shape had none", async () => {
        await modeler!.importXML(UNDO_XML.replace(' isExpanded="false"', ""));
        const { di } = element("Sub_1");

        modeling().toggleCollapse(element("Sub_1"));
        commandStack().undo();

        expect(di.isExpanded).toBe(false);
    });

    it("writes the bounds of a changed label through updateBounds", () => {
        const updateBounds = vi.spyOn(
            modeler!.get<{ updateBounds(shape: unknown): void }>("bpmnUpdater"),
            "updateBounds",
        );
        const { label } = element("Group_1");

        modeling().moveElements([label], { x: 10, y: 10 });

        expect(label).toBeDefined();
        expect(updateBounds).toHaveBeenCalledWith(label);
    });
});

describe("diOrderingInternals (bpmn-js DI order on save and shape.replace pin)", () => {
    // Task_2's DI comes first, while the canvas draws it after Task_1.
    const REORDERED_XML = XML.replace(
        '<bpmn:task id="Task_1" name="A" />',
        '<bpmn:task id="Task_1" name="A" /><bpmn:task id="Task_2" name="B" />',
    ).replace(
        '<bpmndi:BPMNShape id="Task_1_di"',
        '<bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2"><dc:Bounds x="400" y="200" width="100" height="80" /></bpmndi:BPMNShape><bpmndi:BPMNShape id="Task_1_di"',
    );

    const diOrder = (xml: string) =>
        [...xml.matchAll(/<bpmndi:BPMNShape [^>]*bpmnElement="([^"]+)"/g)].map(([, id]) => id);

    it("rewrites a plane into canvas order on save under the service name the kernel takes over", async () => {
        await modeler!.importXML(REORDERED_XML);

        const { xml } = await modeler!.saveXML();

        expect(modeler!.get(DI_ORDERING_SERVICE)).toBeDefined();
        expect(diOrder(xml!)).toEqual(["Task_1", "Task_2"]);
    });

    it("keeps the file's DI order once a module takes the name over", async () => {
        const overridden = new Modeler({
            container: mountCanvas(),
            additionalModules: [{ [DI_ORDERING_SERVICE]: ["value", {}] }],
        });
        try {
            await overridden.importXML(REORDERED_XML);

            const { xml } = await overridden.saveXML();

            expect(diOrder(xml!)).toEqual(["Task_2", "Task_1"]);
        } finally {
            overridden.destroy();
        }
    });

    it("hands a type change's old and new shape to its postExecuted listeners once", () => {
        const replaced = vi.fn();
        modeler!
            .get<EventBus>("eventBus")
            .on(SHAPE_REPLACED, ({ context }: { context: unknown }) =>
                replaced(replacedShapesOf(context)),
            );
        const oldShape = task();

        const newShape = modeler!
            .get<{ replaceElement(element: unknown, target: object): unknown }>("bpmnReplace")
            .replaceElement(oldShape, { type: "bpmn:UserTask" });
        modeler!.get<{ undo(): void; redo(): void }>("commandStack").undo();
        modeler!.get<{ undo(): void; redo(): void }>("commandStack").redo();

        expect(replaced.mock.calls).toEqual([[{ oldShape, newShape }]]);
    });

    it.each([
        ["no context", undefined],
        ["no shapes", {}],
        ["no new shape", { oldShape: {} }],
        ["a null old shape", { oldShape: null, newShape: {} }],
    ])("reads no shapes from %s", (_label, context) => {
        expect(replacedShapesOf(context)).toBeUndefined();
    });
});

describe("canvasPatchInternals (bpmn-js label import and label DI write pin)", () => {
    const LABELLED_XML = XML.replace(
        '<bpmn:task id="Task_1" name="A" />',
        '<bpmn:task id="Task_1" name="A" /><bpmn:endEvent id="End_1" name="A name long enough to wrap once" /><bpmn:endEvent id="End_2" name="Unplaced" />',
    ).replace(
        '<bpmndi:BPMNShape id="Task_1_di"',
        '<bpmndi:BPMNShape id="End_1_di" bpmnElement="End_1"><dc:Bounds x="400" y="222" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="380" y="265" width="77" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape><bpmndi:BPMNShape id="End_2_di" bpmnElement="End_2"><dc:Bounds x="500" y="222" width="36" height="36" /></bpmndi:BPMNShape><bpmndi:BPMNShape id="Task_1_di"',
    );

    interface Label {
        x: number;
        y: number;
        width: number;
        height: number;
        hidden?: boolean;
        labelTarget: LabelTarget;
    }

    const labelOf = (id: string) =>
        modeler!.get<{ get(id: string): Label }>("elementRegistry").get(`${id}_label`);

    it.each(["End_1", "End_2"])("places %s's label as the import does", async (id) => {
        await modeler!.importXML(LABELLED_XML);
        const label = labelOf(id);
        const { x, y, width, height, hidden } = label;

        expect(
            importedLabel(label.labelTarget, modeler!.get<LabelTextRenderer>("textRenderer")),
        ).toEqual({
            x,
            y,
            width,
            height,
            hidden: Boolean(hidden),
        });
    });

    it("writes a label's canvas bounds into its DI on its change event, unless the DI is kept", async () => {
        await modeler!.importXML(LABELLED_XML);
        const label = labelOf("End_1");
        const di = label.labelTarget.di as { label: { bounds: { x: number; y: number } } };
        const fire = () => {
            label.x += 30;
            modeler!.get<EventBus>("eventBus").fire("elements.changed", { elements: [label] });
        };

        keepingLabelDi([label.labelTarget], fire);
        expect(di.label.bounds.x).toBe(380);

        fire();
        expect(di.label.bounds.x).toBe(440);
    });
});

describe("canvasPatchInternals (bpmn-js label, data store, docking and child order import pin)", () => {
    /* eslint-disable @typescript-eslint/no-explicit-any -- bpmn-js canvas elements */
    const registry = () =>
        modeler!.get<{ get(id: string): any; getAll(): any[] }>("elementRegistry");

    it("draws an external label for an element with a name only", async () => {
        await modeler!.importXML(
            NESTED_POOL_XML.replace(
                '<bpmn:startEvent id="Start_1" name="Begin">',
                '<bpmn:startEvent id="Start_1">',
            ),
        );
        for (const id of ["Start_1", "End_1"]) {
            const element = registry().get(id);
            expect(importDrawsLabel(element)).toBe(Boolean(element.label));
        }
        expect(registry().get("Start_1").label).toBeUndefined();
    });

    it.each([
        {
            name: "outside its pool",
            bounds: '<dc:Bounds x="805" y="145"',
            parent: "Collaboration_2",
        },
        { name: "inside its pool", bounds: '<dc:Bounds x="405" y="225"', parent: "Pool_2" },
    ])("draws a data store $name where its centre lies", async ({ bounds, parent }) => {
        await modeler!.importXML(REFERENCES_XML.replace('<dc:Bounds x="805" y="145"', bounds));
        const store = registry().get("Store_1");

        expect(store.parent.id).toBe(parent);
        expect(importedDataStoreParent(registry().get("Pool_2"), store.di.bounds)).toBe(
            store.parent,
        );
    });

    it("docks each connection from its geometry alone, in ImportDockingFix's listener", async () => {
        await modeler!.importXML(NESTED_POOL_XML);
        const connections = registry()
            .getAll()
            .filter(({ waypoints }) => waypoints);
        const dockings = () =>
            connections.map(({ id, waypoints }) => [id, waypoints.map((p: any) => p.original)]);
        const imported = dockings();
        expect(imported.find(([id]) => id === "Flow_2")).toEqual([
            "Flow_2",
            [
                { x: 320, y: 160 },
                { x: 450, y: 160 },
            ],
        ]);

        for (const connection of connections) {
            connection.waypoints = connection.waypoints.map(({ x, y }: any) => ({ x, y }));
            dockAsImported(connection);
        }

        expect(dockings()).toEqual(imported);
    });

    // Reverses every list whose order the walk follows, so the pin sees each rule at work.
    const reversedLists = (element: any): void => {
        for (const property of ["flowElements", "artifacts", "laneSets", "lanes"]) {
            element[property]?.reverse();
            for (const child of element[property] ?? []) reversedLists(child);
        }
        if (element.childLaneSet) reversedLists(element.childLaneSet);
    };

    it.each([
        { name: "a pool with lanes and nested containers", xml: NESTED_POOL_XML },
        { name: "data associations on the root", xml: DATA_ASSOCIATIONS_XML },
        { name: "a process without a pool and a drawn data input", xml: PLAIN_DATA_XML },
    ])(
        "adds the elements of $name in the walk's order, lanes in front and labels after their element",
        async ({ xml }) => {
            const moddle = modeler!.get<any>("moddle");
            const { rootElement } = await moddle.fromXML(xml, "bpmn:Definitions");
            for (const root of rootElement.rootElements) reversedLists(root);
            const { xml: reversed } = await moddle.toXML(rootElement, { format: true });
            const { rootElement: parsed } = await moddle.fromXML(reversed, "bpmn:Definitions");
            const dryRun = await dryRunImport(parsed);
            if (dryRun.kind !== "drawable") throw new Error(dryRun.kind);
            const places = new Map(
                dryRun.walk.steps.map(({ semantic, di }, index) => [
                    `${semantic.id}#${di.$type}`,
                    index,
                ]),
            );
            const indexOf = (element: any) =>
                places.get(`${element.businessObject?.id}#${element.di?.$type}`);

            await modeler!.importXML(reversed);

            const ids = (elements: any[] | undefined) => elements?.map(({ id }: any) => id);
            for (const element of registry().getAll()) {
                expect(ids(importedChildren(element.children ?? [], indexOf)), element.id).toEqual(
                    ids(element.children ?? []),
                );
                for (const property of ["attachers", "incoming", "outgoing"]) {
                    expect(
                        ids(importedOrder(element[property] ?? [], indexOf)),
                        `${element.id}.${property}`,
                    ).toEqual(ids(element[property] ?? []));
                }
            }
        },
    );
    /* eslint-enable @typescript-eslint/no-explicit-any */
});

describe("bpmn-js base constructors (the kernel's base pin)", () => {
    it("carries importXML on both bases and createDiagram on the modeler only", () => {
        expect(typeof Modeler.prototype.importXML).toBe("function");
        expect(typeof NavigatedViewer.prototype.importXML).toBe("function");
        expect(typeof Modeler.prototype.createDiagram).toBe("function");
        expect(
            (NavigatedViewer.prototype as { createDiagram?: unknown }).createDiagram,
        ).toBeUndefined();
    });
});

describe("the properties panel's field and pop-up shape (panel input put-back pin)", () => {
    const FEEL_JOB_TYPE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.6.0">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:serviceTask id="Task_1" name="A">
      <bpmn:extensionElements>
        <zeebe:taskDefinition type="=shipOrder" />
      </bpmn:extensionElements>
    </bpmn:serviceTask>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">
        <dc:Bounds x="200" y="200" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

    it("draws a FEEL field as CodeMirror content under the entry's field id, and opens its pop-up editor named after the entry", async () => {
        const { container, panel } = mountWithPanel();
        const surface = await createModeler(container, {
            engine: "c8",
            propertiesPanel: { parent: panel },
            linting: false,
        });
        try {
            await surface.loadDiagram(FEEL_JOB_TYPE_XML);
            surface.selection.selectElementsByIds(["Task_1"]);
            const entry = await vi.waitFor(() => {
                const found = panel.querySelector<HTMLElement>(
                    '[data-entry-id="taskDefinitionType"]',
                );
                if (!found) throw new Error("No job type entry");
                return found;
            });
            const content = await vi.waitFor(() => {
                const found = entry.querySelector<HTMLElement>(
                    ".cm-content#bio-properties-panel-taskDefinitionType",
                );
                if (!found || !EditorView.findFromDOM(found)) throw new Error("No CodeMirror view");
                return found;
            });
            expect(EditorView.findFromDOM(content)?.state.doc.toString()).toBe("shipOrder");

            entry.querySelector<HTMLElement>(".bio-properties-panel-open-feel-popup")!.click();

            await vi.waitFor(() => {
                const editor = document.querySelector(
                    '.bio-properties-panel-popup [name="taskDefinitionType"] .cm-content',
                );
                if (!(editor instanceof HTMLElement) || !EditorView.findFromDOM(editor)) {
                    throw new Error("No pop-up editor");
                }
            });
        } finally {
            surface.destroy();
        }
    });
});

describe("readRemountablePanel (bpmn-js-properties-panel renderer shape pin)", () => {
    it("remounts the panel with the layout it was given, still following the selection", async () => {
        const { container, panel } = mountWithPanel();
        const surface = await createModeler(container, {
            engine: "c8",
            propertiesPanel: { parent: panel },
            linting: false,
        });
        try {
            await surface.loadDiagram(XML);
            const renderer = readRemountablePanel(surface.getService("propertiesPanel"));
            const general = () =>
                panel.querySelector(
                    '[data-group-id="group-general"] .bio-properties-panel-group-header',
                );

            renderer.keepLayout({ open: true, groups: { general: { open: false } } });
            renderer.remount(
                surface.getService<{ get(id: string): unknown }>("elementRegistry").get("Task_1"),
            );
            await vi.waitFor(() => expect(general()).not.toBeNull());
            expect(general()!.classList).not.toContain("open");

            // The renderer's own listeners must outlive a remount.
            surface.getService<{ select(elements: unknown[]): void }>("selection").select([]);
            await vi.waitFor(() =>
                expect(
                    panel.querySelector<HTMLInputElement>("#bio-properties-panel-id")?.value,
                ).toBe("Process_1"),
            );

            renderer.unmount();
            expect(general()).toBeNull();
        } finally {
            surface.destroy();
        }
    });

    it("throws when the renderer lacks its private members", () => {
        expect(() => readRemountablePanel({ _render: () => undefined })).toThrow(/_destroy/);
    });
});
