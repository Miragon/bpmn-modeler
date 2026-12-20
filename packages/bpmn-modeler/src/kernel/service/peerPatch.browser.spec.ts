import "../../styles/default.css";
import "../../styles/themes.css";

import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import type { Connection, Element, Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { DIAGRAM_PATCHED } from "@miragon/bpmn-modeler-types/domain";

import { createModeler } from "../../composition/createModeler";
import type { BpmnModelerHandle } from "../../modeler/port/publicApi";
import {
    DATA_ASSOCIATIONS_XML,
    HOLDINGS_XML,
    NESTED_POOL_XML,
    PLAIN_DATA_XML,
    REFERENCES_XML,
} from "../../__fixtures__/peerPatchXml";
import { canvasDifferences, canvasSnapshot } from "../../testing/canvasSnapshot";
import { mountWithPanel, removeMounts, settleObserver } from "../../testing/surfaceMount";
import { DIAGRAM_RELOADS } from "../domain/diagramReloadsName";
import { type DiagramReloads, redrawDiagram } from "./diagramReloads";

/* eslint-disable @typescript-eslint/no-explicit-any -- bpmn-js services, read as the specs read them */
type AnyService = any;

interface Point {
    readonly x: number;
    readonly y: number;
}

interface Modeling {
    updateLabel(element: Element, text: string): void;
    moveElements(elements: Element[], delta: Point, target?: Element): void;
    resizeShape(
        shape: Shape,
        bounds: { x: number; y: number; width: number; height: number },
    ): void;
    updateWaypoints(connection: Connection, waypoints: Point[]): void;
    updateProperties(element: Element, properties: Record<string, unknown>): void;
    appendShape(source: Shape, attrs: { type: string }): Shape;
}

const opened: BpmnModelerHandle[] = [];
const reported: unknown[] = [];
const warned: string[] = [];

afterEach(async () => {
    reported.splice(0);
    warned.splice(0);
    // A scheduled context pad or panel update must not outlive the surface.
    await settleObserver();
    for (const modeler of opened.splice(0)) modeler.destroy();
    removeMounts();
});

async function openModeler(
    xml: string,
    width = 1200,
    height = 700,
    offscreen = false,
    engine: "c7" | "c8" = "c7",
): Promise<BpmnModelerHandle> {
    const { container, panel } = mountWithPanel(width, height);
    // The peer stays off the page, so no pointer input meant for ours reaches it.
    const left = offscreen ? "-5000px" : "0";
    container.style.left = left;
    panel.style.cssText = `position:absolute;left:${left};top:${height + 20}px;width:${width}px`;
    const modeler = await createModeler(container, {
        engine,
        propertiesPanel: { parent: panel },
        linting: false,
        // As every host has it, so an open script tab can hold its element.
        capabilities: { scripting: { openScriptEditor: () => {}, scriptSourceChanged: () => {} } },
        onError: (error) => reported.push(error),
        onWarning: (message) => warned.push(message),
    });
    opened.push(modeler);
    await modeler.loadDiagram(xml);
    await settleObserver();
    return modeler;
}

/** Our editor and a peer that edits the same document through its own modeling. */
const taskBlock = (text: string, id: string): string =>
    new RegExp(`\\n\\s*<bpmn:task id="${id}"[\\s\\S]*?</bpmn:task>`).exec(text)![0];

const swapped = (text: string, first: string, second: string): string =>
    text.replace(first, "@@first@@").replace(second, first).replace("@@first@@", second);

// bpmn-js types an import's warnings as strings; they are moddle's warning objects.
const messagesOf = (warnings: readonly unknown[]): string[] =>
    warnings.map((warning) => (warning as Error).message);

class Pair {
    readonly imports: string[] = [];
    readonly patches: string[] = [];
    readonly commandStackChanges: string[] = [];

    private constructor(
        readonly local: BpmnModelerHandle,
        readonly peer: BpmnModelerHandle,
        private readonly engine: "c7" | "c8",
    ) {
        const eventBus = this.service<EventBus>("eventBus");
        eventBus.on("import.done", () => this.imports.push("import.done"));
        eventBus.on(DIAGRAM_PATCHED, () => this.patches.push(DIAGRAM_PATCHED));
        eventBus.on("commandStack.changed", () => this.commandStackChanges.push("changed"));
    }

    static async open(
        xml = NESTED_POOL_XML,
        size?: { width: number; height: number },
        engine: "c7" | "c8" = "c7",
    ): Promise<Pair> {
        const local = await openModeler(xml, size?.width, size?.height, false, engine);
        const text = await local.exportDiagram();
        await local.reloadDiagram(text);
        const peer = await openModeler(text, 600, 400, true, engine);
        return new Pair(local, peer, engine);
    }

    service<S>(name: string): S {
        return this.local.getService<S>(name);
    }

    element<E = Shape>(id: string): E {
        return this.service<ElementRegistry>("elementRegistry").get(id) as E;
    }

    drawnText(id: string): string {
        return this.service<ElementRegistry>("elementRegistry").getGraphics(id)?.textContent ?? "";
    }

    /** The peer's text after `edit` through its modeling, by element id. */
    async peerText(edit: (modeling: Modeling, element: (id: string) => AnyService) => void) {
        const registry = this.peer.getService<ElementRegistry>("elementRegistry");
        edit(this.peer.getService<Modeling>("modeling"), (id) => registry.get(id));
        return this.peer.exportDiagram();
    }

    /** Reloads `text` and tells how the surface took it. */
    async reload(text: string): Promise<DiagramReloads["lastReload"]> {
        this.imports.splice(0);
        this.patches.splice(0);
        await this.local.reloadDiagram(text);
        return this.service<DiagramReloads>(DIAGRAM_RELOADS).lastReload;
    }

    /** Our own serialization of `text`, which the export must equal after a patch. */
    async ourSerialization(text: string): Promise<string> {
        const moddle = this.service<AnyService>("moddle");
        const { rootElement } = await moddle.fromXML(text, "bpmn:Definitions");
        return (await moddle.toXML(rootElement, { format: true })).xml;
    }

    /** Our export equals our serialization of `text`, and the canvas a fresh import of it. */
    async expectAsImported(text: string): Promise<void> {
        expect(await this.local.exportDiagram()).toBe(await this.ourSerialization(text));
        const fresh = await openModeler(text, 600, 400, true, this.engine);
        expect(canvasDifferences(canvasSnapshot(this.local), canvasSnapshot(fresh))).toEqual([]);
    }
}

describe("a peer's rename or move patches the canvas", () => {
    it.each<{ name: string; id: string; text: string; drawn: string }>([
        { name: "a task", id: "Task_1", text: "Renamed task", drawn: "Task_1" },
        {
            name: "a gateway's external label",
            id: "Gateway_1",
            text: "A longer question that wraps?",
            drawn: "Gateway_1_label",
        },
        { name: "an event's external label", id: "End_1", text: "Finished", drawn: "End_1_label" },
        { name: "a flow's label", id: "Flow_4", text: "Otherwise", drawn: "Flow_4_label" },
        { name: "a participant", id: "Pool_1", text: "Company", drawn: "Pool_1" },
        { name: "a lane", id: "Lane_B", text: "Below", drawn: "Lane_B" },
        {
            name: "a task inside an expanded sub-process",
            id: "Task_In",
            text: "Deep",
            drawn: "Task_In",
        },
        {
            name: "a collapsed sub-process",
            id: "Collapsed_1",
            text: "Folded",
            drawn: "Collapsed_1",
        },
    ])("patches the rename of $name", async ({ id, text, drawn }) => {
        const pair = await Pair.open();
        const before = pair.element(id);
        const incoming = await pair.peerText((modeling, element) =>
            modeling.updateLabel(element(id), text),
        );

        expect(await pair.reload(incoming)).toBe("patched");

        expect(pair.imports).toEqual([]);
        expect(pair.patches).toEqual([DIAGRAM_PATCHED]);
        expect(pair.element(id)).toBe(before);
        expect(pair.drawnText(drawn).replace(/\s+/g, " ")).toContain(text.split(" ")[0]);
        await pair.expectAsImported(incoming);
    });

    it("patches the rename of a task inside a collapsed sub-process's own plane", async () => {
        const pair = await Pair.open();
        const incoming = await pair.peerText((modeling, element) =>
            modeling.updateLabel(element("Task_C"), "Renamed inside"),
        );
        expect(await pair.reload(incoming)).toBe("patched");
        expect(pair.element("Task_C").businessObject.name).toBe("Renamed inside");
        await pair.expectAsImported(incoming);
    });

    it.each<{ name: string; edit: Parameters<Pair["peerText"]>[0]; moved: string }>([
        {
            name: "a task with its boundary event and flows",
            edit: (modeling, element) =>
                modeling.moveElements([element("Task_1")], { x: 0, y: 40 }),
            moved: "Task_1",
        },
        {
            name: "a task into the other lane",
            edit: (modeling, element) =>
                modeling.moveElements([element("Task_1")], { x: 0, y: 260 }),
            moved: "Task_1",
        },
        {
            name: "an expanded sub-process with its content",
            edit: (modeling, element) =>
                modeling.moveElements([element("Sub_1")], { x: 60, y: 10 }),
            moved: "Sub_1",
        },
        {
            name: "an event's external label",
            edit: (modeling, element) =>
                modeling.moveElements([element("End_1_label")], { x: 20, y: 20 }),
            moved: "End_1_label",
        },
        {
            name: "a resized task",
            edit: (modeling, element) =>
                modeling.resizeShape(element("Task_2"), {
                    x: 400,
                    y: 370,
                    width: 140,
                    height: 100,
                }),
            moved: "Task_2",
        },
        {
            name: "a flow's waypoints",
            edit: (modeling, element) =>
                modeling.updateWaypoints(element("Flow_4"), [
                    { x: 450, y: 185 },
                    { x: 450, y: 300 },
                    { x: 420, y: 300 },
                    { x: 420, y: 380 },
                ]),
            moved: "Flow_4",
        },
        {
            name: "a resized lane",
            edit: (modeling, element) =>
                modeling.resizeShape(element("Lane_B"), {
                    x: 130,
                    y: 320,
                    width: 970,
                    height: 260,
                }),
            moved: "Lane_B",
        },
    ])("patches the move of $name", async ({ edit, moved }) => {
        const pair = await Pair.open();
        const before = pair.element<AnyService>(moved);
        const incoming = await pair.peerText(edit);
        const peerElement = pair.peer
            .getService<ElementRegistry>("elementRegistry")
            .get(moved) as AnyService;

        expect(await pair.reload(incoming)).toBe("patched");

        expect(pair.imports).toEqual([]);
        const after = pair.element<AnyService>(moved);
        expect(after).toBe(before);
        if (peerElement.waypoints) {
            expect(after.waypoints.map(({ x, y }: Point) => ({ x, y }))).toEqual(
                peerElement.waypoints.map(({ x, y }: Point) => ({ x, y })),
            );
        } else {
            expect({ x: after.x, y: after.y, width: after.width, height: after.height }).toEqual({
                x: peerElement.x,
                y: peerElement.y,
                width: peerElement.width,
                height: peerElement.height,
            });
        }
        await pair.expectAsImported(incoming);
    });

    it("patches flow elements in another order and draws them in the import's order", async () => {
        const pair = await Pair.open();
        const text = await pair.local.exportDiagram();
        const task = (id: string) =>
            new RegExp(`\\n\\s*<bpmn:task id="${id}"[\\s\\S]*?</bpmn:task>`).exec(text)![0];
        const incoming = swapped(text, task("Task_1"), task("Task_2"));

        expect(await pair.reload(incoming)).toBe("patched");
        await pair.expectAsImported(incoming);
    });

    it("patches a move into another lane and moves the element between the lanes' flow nodes", async () => {
        const pair = await Pair.open();
        const incoming = await pair.peerText((modeling, element) =>
            modeling.moveElements([element("Task_1")], { x: 0, y: 260 }),
        );

        expect(await pair.reload(incoming)).toBe("patched");

        const lanes = pair.element("Task_1").businessObject.lanes as { id: string }[];
        expect(lanes.map(({ id }) => id)).toEqual(["Lane_B"]);
        await pair.expectAsImported(incoming);
    });

    it("patches a peer's drop of a task on its lane and draws the data associations in the walk's order", async () => {
        const pair = await Pair.open(DATA_ASSOCIATIONS_XML);
        const incoming = await pair.peerText((modeling, element) =>
            modeling.moveElements([element("Task_1")], { x: 0, y: 10 }, element("Lane_A")),
        );

        expect(await pair.reload(incoming)).toBe("patched");
        await pair.expectAsImported(incoming);
    });

    it("patches tasks in another order whose data associations the import draws on the root", async () => {
        const pair = await Pair.open(DATA_ASSOCIATIONS_XML);
        const text = await pair.local.exportDiagram();
        const incoming = swapped(text, taskBlock(text, "Task_1"), taskBlock(text, "Task_2"));

        expect(await pair.reload(incoming)).toBe("patched");
        await pair.expectAsImported(incoming);
    });

    it.each<{ name: string; reorder: (text: string) => string }>([
        {
            name: "a sequence flow ahead of the task with a data output association",
            reorder: (text) => {
                const flow = /\n\s*<bpmn:sequenceFlow id="Flow_1"[^>]*\/>/.exec(text)![0];
                return text
                    .replace(flow, "")
                    .replace(/(<bpmn:process id="Process_P"[^>]*>)/, `$1${flow}`);
            },
        },
        {
            name: "a task with a drawn data input ahead of the others",
            reorder: (text) => {
                const task = taskBlock(text, "Task_3");
                return text
                    .replace(task, "")
                    .replace(/(<bpmn:process id="Process_P"[^>]*>)/, `$1${task}`);
            },
        },
    ])("patches $name in a process without a pool", async ({ reorder }) => {
        const pair = await Pair.open(PLAIN_DATA_XML);
        const incoming = reorder(await pair.local.exportDiagram());

        expect(await pair.reload(incoming)).toBe("patched");
        await pair.expectAsImported(incoming);
    });

    it("patches boundary events and a gateway's flows in another order, with the host's attachers and the gateway's outgoing as imported", async () => {
        const pair = await Pair.open(
            NESTED_POOL_XML.replace(
                '<bpmn:sequenceFlow id="Flow_1"',
                '<bpmn:boundaryEvent id="Boundary_2" attachedToRef="Task_1"><bpmn:timerEventDefinition id="Timer_2" /></bpmn:boundaryEvent>\n    <bpmn:sequenceFlow id="Flow_1"',
            ).replace(
                '<bpmndi:BPMNEdge id="Flow_1_di"',
                '<bpmndi:BPMNShape id="Boundary_2_di" bpmnElement="Boundary_2"><dc:Bounds x="272" y="182" width="36" height="36" /></bpmndi:BPMNShape>\n      <bpmndi:BPMNEdge id="Flow_1_di"',
            ),
        );
        const text = await pair.local.exportDiagram();
        const boundary = (id: string) =>
            new RegExp(`\\n\\s*<bpmn:boundaryEvent id="${id}"[\\s\\S]*?</bpmn:boundaryEvent>`).exec(
                text,
            )![0];
        const flow = (id: string) =>
            new RegExp(`\\n\\s*<bpmn:sequenceFlow id="${id}"[^>]*/>`).exec(text)![0];
        const incoming = swapped(
            swapped(text, boundary("Boundary_1"), boundary("Boundary_2")),
            flow("Flow_3"),
            flow("Flow_4"),
        );

        expect(await pair.reload(incoming)).toBe("patched");
        await pair.expectAsImported(incoming);
    });

    it("patches lanes in another order and draws them as the import does, in reverse", async () => {
        const pair = await Pair.open();
        const text = await pair.local.exportDiagram();
        const lane = (id: string) =>
            new RegExp(`\\n\\s*<bpmn:lane id="${id}"[\\s\\S]*?</bpmn:lane>`).exec(text)![0];
        const incoming = swapped(text, lane("Lane_A"), lane("Lane_B"));

        expect(await pair.reload(incoming)).toBe("patched");
        await pair.expectAsImported(incoming);
    });

    it("patches a text with CRLF line breaks", async () => {
        const pair = await Pair.open();
        const incoming = await pair.peerText((modeling, element) => {
            modeling.updateLabel(element("Task_2"), "Windows");
            modeling.moveElements([element("Task_1")], { x: 20, y: 0 });
        });

        expect(await pair.reload(incoming.replace(/\n/g, "\r\n"))).toBe("patched");

        expect(pair.element("Task_2").businessObject.name).toBe("Windows");
        await pair.expectAsImported(incoming);
    });

    it.each<{ name: string; warned: string }>([
        {
            name: "a text with an attribute the element's type does not know",
            warned: NESTED_POOL_XML.replace(
                '<bpmn:task id="Task_2" name="Second">',
                '<bpmn:task id="Task_2" name="Second" camunda:assignee="kermit">',
            ),
        },
        {
            // Our export drops the reference when the pair opens, so the warning first comes with the peer's text.
            name: "a peer's text whose lane names a flow node the text lacks",
            warned: NESTED_POOL_XML.replace(
                "<bpmn:flowNodeRef>End_1</bpmn:flowNodeRef>",
                "<bpmn:flowNodeRef>End_1</bpmn:flowNodeRef><bpmn:flowNodeRef>Ghost_1</bpmn:flowNodeRef>",
            ),
        },
    ])(
        "patches a peer's change in $name, which the parse warns about, and hands on its warnings as the import does",
        async ({ warned }) => {
            const pair = await Pair.open(warned);
            const incoming = warned
                .replace('name="First"', 'name="Renamed by the peer"')
                .replace(
                    /(<bpmndi:BPMNShape id="Task_1_di"[^>]*>\s*<dc:Bounds x=")(\d+)/,
                    (_whole, head: string, x: string) => `${head}${Number(x) + 30}`,
                );
            const fresh = await openModeler(warned, 600, 400, true);
            const imported = await fresh.loadDiagram(incoming);

            const result = await pair.local.reloadDiagram(incoming);

            expect(pair.service<DiagramReloads>(DIAGRAM_RELOADS).lastReload).toBe("patched");
            expect(imported.warnings.length).toBeGreaterThan(0);
            expect(messagesOf(result.warnings)).toEqual(messagesOf(imported.warnings));
            expect(pair.element("Task_1").businessObject.name).toBe("Renamed by the peer");
            await pair.expectAsImported(incoming);
        },
    );

    it("patches a peer's change of the attribute the parse warns about, which the canvas does not draw", async () => {
        const warned = NESTED_POOL_XML.replace(
            '<bpmn:task id="Task_2" name="Second">',
            '<bpmn:task id="Task_2" name="Second" camunda:assignee="kermit">',
        );
        const pair = await Pair.open(warned);
        const incoming = warned
            .replace('name="First"', 'name="Renamed by the peer"')
            .replace('camunda:assignee="kermit"', 'camunda:assignee="gonzo"');

        expect(await pair.reload(incoming)).toBe("patched");

        expect(pair.element("Task_2").businessObject.$attrs["camunda:assignee"]).toBe("gonzo");
        await pair.expectAsImported(incoming);
    });

    it("patches a CRLF text with a line break inside a value, which the parse keeps as CRLF", async () => {
        const pair = await Pair.open(
            NESTED_POOL_XML.replace(
                '<bpmn:task id="Task_2" name="Second">',
                '<bpmn:task id="Task_2" name="Second">\n      <bpmn:documentation>line one\nline two</bpmn:documentation>',
            ),
        );
        const incoming = (
            await pair.peerText((modeling, element) =>
                modeling.updateLabel(element("Task_1"), "Windows"),
            )
        ).replace(/\n/g, "\r\n");

        expect(await pair.reload(incoming)).toBe("patched");

        expect(pair.element("Task_2").businessObject.documentation[0].text).toBe(
            "line one\r\nline two",
        );
        await pair.expectAsImported(incoming);
    });

    it("keeps the incoming DI order, which a patch hands to the export", async () => {
        const pair = await Pair.open();
        const renamed = await pair.peerText((modeling, element) =>
            modeling.updateLabel(element("Task_2"), "Reordered"),
        );
        const block = /\n\s*<bpmndi:BPMNShape id="End_1_di"[\s\S]*?<\/bpmndi:BPMNShape>/.exec(
            renamed,
        )![0];
        const incoming = renamed
            .replace(block, "")
            .replace(/(<bpmndi:BPMNPlane id="Plane_1"[^>]*>)/, `$1${block}`);

        expect(await pair.reload(incoming)).toBe("patched");

        const exported = await pair.local.exportDiagram();
        expect(exported.indexOf('id="End_1_di"')).toBeLessThan(exported.indexOf('id="Pool_1_di"'));
        await pair.expectAsImported(incoming);
    });

    it("clears the undo history without a command stack change", async () => {
        const pair = await Pair.open();
        const modeling = pair.service<Modeling>("modeling");
        modeling.updateLabel(pair.element("Task_2"), "Our edit");
        const incoming = await pair.peerText((peerModeling, element) =>
            peerModeling.updateLabel(element("Task_1"), "Peer edit"),
        );
        const stack = pair.service<{ canUndo(): boolean }>("commandStack");
        expect(stack.canUndo()).toBe(true);
        pair.commandStackChanges.splice(0);

        // The peer's text lacks our edit: the patch writes it as the full import would.
        expect(await pair.reload(incoming)).toBe("patched");

        expect(stack.canUndo()).toBe(false);
        expect(pair.commandStackChanges).toEqual([]);
        expect(pair.element("Task_2").businessObject.name).toBe("Second");
    });
});

/** `text` with `from` replaced by `to`, failing when `text` lacks `from`. */
function rewritten(text: string, ...replacements: readonly [string | RegExp, string][]): string {
    return replacements.reduce((current, [from, to]) => {
        const next = current.replace(from, to);
        if (next === current) throw new Error(`the text lacks ${String(from)}`);
        return next;
    }, text);
}

const TIME_DURATION =
    '<bpmn:timerEventDefinition id="Timer_1">\n        <bpmn:timeDuration xsi:type="bpmn:tFormalExpression">PT1H</bpmn:timeDuration>\n      </bpmn:timerEventDefinition>';

const documentationOf = (businessObject: AnyService): string | undefined =>
    businessObject.documentation?.[0]?.text;

describe("a peer's change of what an element holds but does not draw patches the canvas", () => {
    it.each<{
        name: string;
        id: string;
        change: (text: string) => string;
        read: (businessObject: AnyService) => unknown;
        holds: unknown;
    }>([
        {
            name: "documentation given to a task",
            id: "Task_1",
            change: (text) =>
                rewritten(text, [
                    '<bpmn:task id="Task_1" name="First">',
                    '<bpmn:task id="Task_1" name="First">\n      <bpmn:documentation>Peer notes</bpmn:documentation>',
                ]),
            read: documentationOf,
            holds: "Peer notes",
        },
        {
            name: "documentation changed",
            id: "Task_2",
            change: (text) => rewritten(text, ["Runs a script", "Runs the peer's script"]),
            read: documentationOf,
            holds: "Runs the peer's script",
        },
        {
            name: "documentation removed",
            id: "Task_2",
            change: (text) =>
                rewritten(text, [
                    /\n\s*<bpmn:documentation>Runs a script<\/bpmn:documentation>/,
                    "",
                ]),
            read: documentationOf,
            holds: undefined,
        },
        {
            name: "an input mapping given to a task",
            id: "Task_1",
            change: (text) =>
                rewritten(text, [
                    '<bpmn:task id="Task_1" name="First">',
                    '<bpmn:task id="Task_1" name="First">\n      <bpmn:extensionElements>\n        <camunda:inputOutput>\n          <camunda:inputParameter name="order">${order}</camunda:inputParameter>\n        </camunda:inputOutput>\n      </bpmn:extensionElements>',
                ]),
            read: (businessObject) =>
                businessObject.extensionElements?.values?.[0]?.inputParameters?.[0]?.value,
            holds: "${order}",
        },
        {
            name: "an extension property changed",
            id: "Task_2",
            change: (text) => rewritten(text, ['value="ops"', 'value="dev"']),
            read: (businessObject) =>
                businessObject.extensionElements?.values?.[0]?.values?.[0]?.value,
            holds: "dev",
        },
        {
            name: "the condition of a gateway's flow changed",
            id: "Flow_4",
            change: (text) => rewritten(text, ["${!approved}", "${rejected}"]),
            read: (businessObject) => businessObject.conditionExpression?.body,
            holds: "${rejected}",
        },
        {
            name: "a script changed",
            id: "Task_2",
            change: (text) => rewritten(text, ["return 1;", "return 2;"]),
            read: (businessObject) => businessObject.script,
            holds: "return 2;",
        },
        {
            name: "a Camunda attribute set",
            id: "Task_1",
            change: (text) =>
                rewritten(text, [
                    '<bpmn:task id="Task_1" name="First"',
                    '<bpmn:task id="Task_1" name="First" camunda:asyncBefore="true"',
                ]),
            read: (businessObject) => businessObject.asyncBefore,
            holds: true,
        },
        {
            name: "a duration given to a boundary event's timer",
            id: "Boundary_1",
            change: (text) =>
                rewritten(text, ['<bpmn:timerEventDefinition id="Timer_1" />', TIME_DURATION]),
            read: (businessObject) => businessObject.eventDefinitions?.[0]?.timeDuration?.body,
            holds: "PT1H",
        },
        {
            name: "a rename and documentation of one task in one text",
            id: "Task_2",
            change: (text) =>
                rewritten(
                    text,
                    ["Runs a script", "Renamed and documented"],
                    ['name="Second"', 'name="Second and more"'],
                ),
            read: (businessObject) => [documentationOf(businessObject), businessObject.name],
            holds: ["Renamed and documented", "Second and more"],
        },
    ])("patches $name", async ({ id, change, read, holds }) => {
        const pair = await Pair.open(HOLDINGS_XML);
        const before = pair.element<AnyService>(id);
        const businessObject = before.businessObject;
        const incoming = change(await pair.local.exportDiagram());

        expect(await pair.reload(incoming)).toBe("patched");

        expect(pair.imports).toEqual([]);
        expect(pair.patches).toEqual([DIAGRAM_PATCHED]);
        const after = pair.element<AnyService>(id);
        expect(after).toBe(before);
        expect(after.businessObject).toBe(businessObject);
        expect(read(after.businessObject)).toEqual(holds);
        await pair.expectAsImported(incoming);
    });

    it("patches an attribute of a process without a pool, which the root stands for", async () => {
        const pair = await Pair.open(PLAIN_DATA_XML);
        const incoming = rewritten(await pair.local.exportDiagram(), [
            '<bpmn:process id="Process_P" isExecutable="true">',
            '<bpmn:process id="Process_P" isExecutable="false">',
        ]);

        expect(await pair.reload(incoming)).toBe("patched");

        expect(pair.element<AnyService>("Process_P").businessObject.isExecutable).toBe(false);
        await pair.expectAsImported(incoming);
    });

    it.each<{ name: string; edit: [string, string]; reload: string }>([
        {
            name: "imports its script changed",
            edit: ["return 1;", "return 2;"],
            reload: "imported",
        },
        {
            name: "patches the documentation of another element",
            edit: [
                '<bpmn:task id="Task_1" name="First">',
                '<bpmn:task id="Task_1" name="First">\n      <bpmn:documentation>Ours</bpmn:documentation>',
            ],
            reload: "patched",
        },
        {
            name: "patches its rename",
            edit: ['id="Task_2" name="Second"', 'id="Task_2" name="Run it"'],
            reload: "patched",
        },
    ])("with a script open in a tab, $name", async ({ edit, reload }) => {
        const pair = await Pair.open(HOLDINGS_XML);
        pair.service<{ set(refs: object[]): void }>("openScriptEditorsStore").set([
            { elementId: "Task_2", kind: "script-task", listenerIndex: undefined },
        ]);
        const incoming = rewritten(await pair.local.exportDiagram(), edit);

        expect(await pair.reload(incoming)).toBe(reload);

        await pair.expectAsImported(incoming);
    });

    it.each<{
        name: string;
        type: string;
        add(bo: AnyService, made: AnyService): object;
        owner(bo: AnyService): AnyService;
        text: string;
        edit: [string, string];
    }>([
        {
            name: "documentation typed in the panel",
            type: "bpmn:Documentation",
            add: (bo, made) => ({ documentation: [...bo.get("documentation"), made] }),
            owner: (bo) => bo,
            text: "text",
            edit: ["ABC", "Peer words"],
        },
        {
            name: "a script the script editor created",
            type: "camunda:Script",
            add: (_bo, made) => ({ class: undefined, script: made }),
            owner: (bo) => bo.extensionElements.values[0],
            text: "value",
            edit: ["ABC", "peer()"],
        },
    ])(
        "drops our steps inside $name, created without a parent, once the peer replaced it",
        async ({ type, add, owner, text, edit }) => {
            const listener =
                '<bpmn:extensionElements><camunda:executionListener class="com.example.Start" event="start" /></bpmn:extensionElements>';
            const pair = await Pair.open(
                HOLDINGS_XML.replace(
                    '<bpmn:task id="Task_1" name="First">',
                    `<bpmn:task id="Task_1" name="First">${listener}`,
                ),
            );
            const modeling = pair.service<AnyService>("modeling");
            const task = pair.element<AnyService>("Task_1");
            const made = pair.service<AnyService>("bpmnFactory").create(type, { [text]: "A" });
            modeling.updateModdleProperties(
                task,
                owner(task.businessObject),
                add(task.businessObject, made),
            );
            modeling.updateModdleProperties(task, made, { [text]: "AB" });
            modeling.updateModdleProperties(task, made, { [text]: "ABC" });
            const incoming = rewritten(await pair.local.exportDiagram(), edit);

            expect(await pair.reload(incoming)).toBe("patched");

            const stack = pair.service<{ canUndo(): boolean; undo(): void }>("commandStack");
            const idle: number[] = [];
            for (let undone = 1; stack.canUndo(); undone++) {
                const before = await pair.local.exportDiagram();
                stack.undo();
                if ((await pair.local.exportDiagram()) === before) idle.push(undone);
            }
            expect(idle).toEqual([]);
            await pair.expectAsImported(incoming);
        },
    );

    it("shows the peer's documentation in the panel of the selected element", async () => {
        const pair = await Pair.open(HOLDINGS_XML);
        pair.local.selection.selectElementsByIds(["Task_2"]);
        const field = () =>
            document.querySelector<HTMLTextAreaElement>("#bio-properties-panel-documentation");
        await settleObserver();
        for (const header of document.querySelectorAll<HTMLElement>(
            ".bio-properties-panel-group-header:not(.open)",
        )) {
            header.click();
        }
        await expect.poll(() => field()?.value).toBe("Runs a script");
        const incoming = rewritten(await pair.local.exportDiagram(), [
            "Runs a script",
            "Runs the peer's script",
        ]);

        expect(await pair.reload(incoming)).toBe("patched");

        await expect.poll(() => field()?.value).toBe("Runs the peer's script");
    });

    it("keeps our undo steps that hold nothing the peer changed and drops ours on the same property", async () => {
        const pair = await Pair.open(HOLDINGS_XML);
        const modeling = pair.service<Modeling>("modeling");
        const moddle = pair.service<AnyService>("moddle");
        modeling.updateProperties(pair.element("Task_1"), {
            documentation: [moddle.create("bpmn:Documentation", { text: "Our notes" })],
        });
        modeling.updateLabel(pair.element("Task_In"), "Ours inside");
        modeling.updateProperties(pair.element("Task_2"), { "camunda:asyncBefore": true });
        const ours = await pair.local.exportDiagram();
        const incoming = rewritten(
            ours,
            ["Our notes", "The peer's notes"],
            ["return 1;", "return 2;"],
        );
        const stack = pair.service<{
            canUndo(): boolean;
            undo(): void;
            redo(): void;
            canRedo(): boolean;
        }>("commandStack");

        expect(await pair.reload(incoming)).toBe("patched");

        let undone = 0;
        while (stack.canUndo()) {
            stack.undo();
            undone++;
        }
        // Our documentation step held what the peer changed: it and the older steps are gone.
        expect(undone).toBe(2);
        expect(documentationOf(pair.element<AnyService>("Task_1").businessObject)).toBe(
            "The peer's notes",
        );
        expect(pair.element<AnyService>("Task_2").businessObject.script).toBe("return 2;");
        expect(pair.element<AnyService>("Task_2").businessObject.asyncBefore).toBe(false);
        expect(pair.element<AnyService>("Task_In").businessObject.name).toBe("Inside");
        while (stack.canRedo()) stack.redo();
        await pair.expectAsImported(incoming);
    });

    it("drops our edit inside the documentation the peer replaced, whose undo would change a replaced element", async () => {
        const pair = await Pair.open(HOLDINGS_XML);
        const documentation = pair.element<AnyService>("Task_2").businessObject.documentation[0];
        pair.service<
            Modeling & {
                updateModdleProperties(element: Element, moddle: unknown, properties: object): void;
            }
        >("modeling").updateModdleProperties(pair.element("Task_2"), documentation, {
            text: "Our words",
        });
        const incoming = rewritten(await pair.local.exportDiagram(), [
            "Our words",
            "The peer's words",
        ]);
        const stack = pair.service<{ canUndo(): boolean }>("commandStack");

        expect(await pair.reload(incoming)).toBe("patched");

        expect(stack.canUndo()).toBe(false);
        expect(documentationOf(pair.element<AnyService>("Task_2").businessObject)).toBe(
            "The peer's words",
        );
    });
});

/** An output mapping, in each engine's own extension. */
const MAPPINGS = {
    c8: {
        namespace: 'xmlns:zeebe="http://camunda.org/schema/zeebe/1.0"',
        platform: "Camunda Cloud",
        version: "8.6.0",
        mapping: (target: string) =>
            `<zeebe:taskDefinition type="call" /><zeebe:ioMapping><zeebe:output source="=x" target="${target}" /></zeebe:ioMapping>`,
    },
    c7: {
        namespace: 'xmlns:camunda="http://camunda.org/schema/1.0/bpmn"',
        platform: "Camunda Platform",
        version: "7.22.0",
        mapping: (target: string) =>
            `<camunda:inputOutput><camunda:outputParameter name="${target}">\${x}</camunda:outputParameter></camunda:inputOutput>`,
    },
} as const;

/** A service task with an output mapping to `target`. */
function mappingXml(engine: keyof typeof MAPPINGS, target: string): string {
    const { namespace, platform, version, mapping } = MAPPINGS[engine];
    return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" ${namespace} xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Definitions_V" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="${platform}" modeler:executionPlatformVersion="${version}">
  <bpmn:process id="Process_V" isExecutable="true">
    <bpmn:serviceTask id="Task_V" name="Call"><bpmn:extensionElements>${mapping(target)}</bpmn:extensionElements></bpmn:serviceTask>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_V">
    <bpmndi:BPMNPlane id="Plane_V" bpmnElement="Process_V">
      <bpmndi:BPMNShape id="Task_V_di" bpmnElement="Task_V"><dc:Bounds x="200" y="100" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}

describe("what a patch renews besides the canvas", () => {
    it.each(["c7", "c8"] as const)(
        "renews the variables the %s resolver offers after a peer's change of a mapping",
        async (engine) => {
            const pair = await Pair.open(mappingXml(engine, "before"), undefined, engine);
            const resolver = pair.service<{
                getVariables(): Promise<Record<string, { name: string }[]>>;
            }>("variableResolver");
            const names = async () =>
                ((await resolver.getVariables())["Process_V"] ?? []).map(({ name }) => name);
            expect(await names()).toContain("before");
            const incoming = rewritten(await pair.local.exportDiagram(), [
                /(target|name)="before"/,
                '$1="after"',
            ]);

            expect(await pair.reload(incoming)).toBe("patched");

            expect(await names()).toContain("after");
            expect(await names()).not.toContain("before");
        },
    );
});

describe("a peer's change of what the canvas draws besides its labels takes the full import", () => {
    it.each<{ name: string; change: (text: string) => string }>([
        {
            name: "a task made for compensation, which draws a marker",
            change: (text) =>
                rewritten(text, [
                    '<bpmn:task id="Task_1" name="First"',
                    '<bpmn:task id="Task_1" name="First" isForCompensation="true"',
                ]),
        },
        {
            name: "a loop given to a task, which draws a marker",
            change: (text) =>
                rewritten(text, [
                    '<bpmn:task id="Task_1" name="First">',
                    '<bpmn:task id="Task_1" name="First">\n      <bpmn:standardLoopCharacteristics />',
                ]),
        },
        {
            name: "a condition given to a task's flow, which draws a marker",
            change: (text) =>
                rewritten(text, [
                    /<bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Gateway_1" \/>/,
                    '<bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Gateway_1">\n      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${go}</bpmn:conditionExpression>\n    </bpmn:sequenceFlow>',
                ]),
        },
        {
            name: "a gateway's default flow, which the flow draws",
            change: (text) =>
                rewritten(text, [
                    '<bpmn:exclusiveGateway id="Gateway_1" name="Which?"',
                    '<bpmn:exclusiveGateway id="Gateway_1" name="Which?" default="Flow_4"',
                ]),
        },
        {
            name: "a boundary event made non-interrupting, which draws a dashed border",
            change: (text) =>
                rewritten(text, [
                    '<bpmn:boundaryEvent id="Boundary_1" name="Late"',
                    '<bpmn:boundaryEvent id="Boundary_1" name="Late" cancelActivity="false"',
                ]),
        },
        {
            name: "an attribute of the process in a pool, which nothing on the canvas draws",
            change: (text) =>
                rewritten(text, [
                    '<bpmn:process id="Process_1" isExecutable="true"',
                    '<bpmn:process id="Process_1" isExecutable="true" camunda:historyTimeToLive="30"',
                ]),
        },
        {
            name: "a boundary event attached to another task",
            change: (text) => rewritten(text, ['attachedToRef="Task_1"', 'attachedToRef="Task_2"']),
        },
    ])("imports $name", async ({ change }) => {
        const pair = await Pair.open(HOLDINGS_XML);
        const incoming = change(await pair.local.exportDiagram());

        expect(await pair.reload(incoming)).toBe("imported");

        expect(pair.imports).toEqual(["import.done"]);
        await pair.expectAsImported(incoming);
    });
});

/** Types into the panel's name field of `id` with the focus in it, leaving the value in the input debounce. */
async function typeInPanel(pair: Pair, id: string, text: string): Promise<void> {
    pair.local.selection.selectElementsByIds([id]);
    const name = pair.element(id).businessObject.name;
    const field = () => document.querySelector<HTMLTextAreaElement>("#bio-properties-panel-name");
    await expect.poll(() => field()?.value).toBe(name);
    field()!
        .closest(".bio-properties-panel-group")
        ?.querySelector<HTMLElement>(".bio-properties-panel-group-header:not(.open)")
        ?.click();
    await expect.poll(() => field()!.getClientRects().length).toBeGreaterThan(0);
    field()!.focus();
    field()!.value = text;
    field()!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(pair.local.hasPendingInput()).toBe(true);
}

// Inside the default browser viewport, which pointer input cannot leave.
const DRAG_CANVAS = { width: 400, height: 560 };

/** Presses on the element and drags it past the move threshold, by real pointer input. */
async function pressAndMove(pair: Pair, id: string): Promise<Point> {
    const canvas = pair.service<Canvas>("canvas");
    const shape = pair.element(id);
    canvas.viewbox({ x: shape.x - 100, y: shape.y - 100, width: 400, height: 560 });
    const viewbox = canvas.viewbox();
    const box = canvas.getContainer().getBoundingClientRect();
    const start = {
        x: box.left + (shape.x + shape.width / 2 - viewbox.x) * viewbox.scale,
        y: box.top + (shape.y + shape.height / 2 - viewbox.y) * viewbox.scale,
    };
    await userEvent.pointer([{ coords: start, keys: "[MouseLeft>]" }]);
    for (let step = 1; step <= 4; step++) {
        await userEvent.pointer([{ coords: { x: start.x + step * 10, y: start.y } }]);
    }
    return start;
}

describe("what a patch keeps", () => {
    it("keeps the selection and the view", async () => {
        const pair = await Pair.open();
        const canvas = pair.service<Canvas>("canvas");
        canvas.zoom(1.3, { x: 400, y: 300 });
        canvas.scroll({ dx: -40, dy: 25 });
        const viewbox = canvas.viewbox();
        const selection = pair.service<AnyService>("selection");
        selection.select([pair.element("Task_2"), pair.element("Gateway_1")]);
        const incoming = await pair.peerText((modeling, element) => {
            modeling.updateLabel(element("Task_2"), "Selected and renamed");
            modeling.moveElements([element("Gateway_1")], { x: 0, y: 30 });
        });

        expect(await pair.reload(incoming)).toBe("patched");

        expect(selection.get()).toEqual([pair.element("Task_2"), pair.element("Gateway_1")]);
        expect(canvas.viewbox()).toEqual(viewbox);
    });

    it("keeps an open label editor on another element with its typed text", async () => {
        const pair = await Pair.open();
        const directEditing = pair.service<AnyService>("directEditing");
        directEditing.activate(pair.element("Task_2"));
        const content = document.querySelector<HTMLElement>(".djs-direct-editing-content")!;
        content.focus();
        await userEvent.fill(content, "Typed, not committed");
        const incoming = await pair.peerText((modeling, element) => {
            modeling.updateLabel(element("Task_1"), "Peer renamed");
            modeling.moveElements([element("End_1")], { x: 30, y: 0 });
        });

        expect(await pair.reload(incoming)).toBe("patched");

        expect(directEditing.isActive()).toBe(true);
        expect(directEditing._active.element).toBe(pair.element("Task_2"));
        expect(content.innerText).toBe("Typed, not committed");
        expect(pair.element("Task_1").businessObject.name).toBe("Peer renamed");
    });

    it("keeps panel input that waits for another element", async () => {
        const pair = await Pair.open();
        await typeInPanel(pair, "Task_2", "Typed in the panel");
        const incoming = await pair.peerText((modeling, element) => {
            modeling.updateLabel(element("Task_1"), "Peer renamed");
            modeling.moveElements([element("Gateway_1")], { x: 0, y: 30 });
        });

        expect(await pair.reload(incoming)).toBe("patched");

        expect(pair.local.hasPendingInput()).toBe(true);
        pair.local.flushPendingInput();
        expect(pair.element("Task_2").businessObject.name).toBe("Typed in the panel");
        expect(pair.element("Task_1").businessObject.name).toBe("Peer renamed");
    });

    it("keeps a running drag of another element", async () => {
        const pair = await Pair.open(NESTED_POOL_XML, DRAG_CANVAS);
        const xBefore = pair.element("Task_2").x;
        const start = await pressAndMove(pair, "Task_2");
        const dragging = pair.service<AnyService>("dragging");
        const context = dragging.context();
        expect(context?.prefix).toBe("shape.move");
        const incoming = await pair.peerText((modeling, element) => {
            modeling.updateLabel(element("Task_1"), "Renamed during a drag");
            modeling.moveElements([element("Gateway_1")], { x: 0, y: -20 });
        });

        expect(await pair.reload(incoming)).toBe("patched");

        expect(dragging.context()).toBe(context);
        const end = { x: start.x + 80, y: start.y };
        await userEvent.pointer([{ coords: end }]);
        await userEvent.pointer([{ coords: end, keys: "[/MouseLeft]" }]);
        expect(dragging.context()).toBeNull();
        expect(pair.element("Task_2").x).toBeGreaterThan(xBefore);
        expect(pair.element("Task_1").businessObject.name).toBe("Renamed during a drag");
    });
});

// A colour is drawn from the DI, which the patch compares only by bounds, waypoints and label.
const COLOURED_TASK = [
    '<bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">',
    '<bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1" xmlns:bioc="http://bpmn.io/schema/bpmn/biocolor/1.0" bioc:stroke="#e53935">',
] as const;

describe("what takes the full import", () => {
    it.each<{ name: string; edit: Parameters<Pair["peerText"]>[0] }>([
        {
            name: "an appended element",
            edit: (modeling, element) => {
                modeling.appendShape(element("Task_2"), { type: "bpmn:Task" });
            },
        },
        {
            name: "a rename with a changed documentation",
            edit: (modeling, element) => {
                modeling.updateLabel(element("Task_1"), "Documented");
                modeling.updateProperties(element("Task_1"), { isForCompensation: true });
            },
        },
    ])("imports $name", async ({ edit }) => {
        const pair = await Pair.open();
        const incoming = await pair.peerText(edit);

        expect(await pair.reload(incoming)).toBe("imported");

        expect(pair.imports).toEqual(["import.done"]);
        await pair.expectAsImported(incoming);
    });

    it("imports a name given to an event that had none, which needs a label shape", async () => {
        const pair = await Pair.open(
            NESTED_POOL_XML.replace(
                '<bpmn:endEvent id="End_1" name="Done">',
                '<bpmn:endEvent id="End_1">',
            ),
        );
        const incoming = await pair.peerText((modeling, element) =>
            modeling.updateLabel(element("End_1"), "Named at last"),
        );

        expect(await pair.reload(incoming)).toBe("imported");
        expect(pair.element("End_1").label).toBeDefined();
        await pair.expectAsImported(incoming);
    });

    it("imports when the patched export differs from the incoming text, and draws that text", async () => {
        const pair = await Pair.open();
        // The rename is covered; a DI attribute besides bounds, waypoints and label is not, so only the export check sees it.
        const renamed = await pair.peerText((modeling, element) =>
            modeling.updateLabel(element("Task_1"), "Checked"),
        );
        const incoming = renamed.replace(COLOURED_TASK[0], COLOURED_TASK[1]);

        expect(await pair.reload(incoming)).toBe("imported");

        expect(pair.patches).toEqual([]);
        expect(pair.imports).toEqual(["import.done"]);
        expect(pair.element("Task_1").businessObject.name).toBe("Checked");
        await pair.expectAsImported(incoming);
    });

    it("imports when the patch throws, and reports the error", async () => {
        const pair = await Pair.open();
        let thrown = false;
        pair.service<EventBus>("eventBus").on("elements.changed", 5000, () => {
            if (thrown) return;
            thrown = true;
            throw new Error("a listener broke");
        });
        const incoming = await pair.peerText((modeling, element) =>
            modeling.updateLabel(element("Task_1"), "Broken listener"),
        );

        const parse = vi.spyOn(pair.service<AnyService>("moddle"), "fromXML");

        expect(await pair.reload(incoming)).toBe("imported");

        expect(parse).toHaveBeenCalledTimes(1);
        expect(pair.imports).toEqual(["import.done"]);
        expect(pair.element("Task_1").businessObject.name).toBe("Broken listener");
        await pair.expectAsImported(incoming);
        expect(reported).toEqual([expect.objectContaining({ message: "a listener broke" })]);
    });

    it("imports when the change touches the element of the open label editor", async () => {
        const pair = await Pair.open();
        const directEditing = pair.service<AnyService>("directEditing");
        directEditing.activate(pair.element("Task_1"));
        const incoming = await pair.peerText((modeling, element) =>
            modeling.moveElements([element("Task_1")], { x: 0, y: 30 }),
        );

        expect(await pair.reload(incoming)).toBe("imported");
        expect(pair.patches).toEqual([]);
    });

    it("imports when the change touches the element whose panel input waits", async () => {
        const pair = await Pair.open();
        await typeInPanel(pair, "Task_1", "Typed in the panel");
        const incoming = await pair.peerText((modeling, element) =>
            modeling.moveElements([element("Task_1")], { x: 0, y: 30 }),
        );

        expect(await pair.reload(incoming)).toBe("imported");
        expect(pair.patches).toEqual([]);
        // The full import carries the input back into the field.
        await expect
            .poll(
                () =>
                    document.querySelector<HTMLTextAreaElement>("#bio-properties-panel-name")
                        ?.value,
            )
            .toBe("Typed in the panel");
        await settleObserver();
        pair.local.flushPendingInput();
        expect(pair.element("Task_1").businessObject.name).toBe("Typed in the panel");
    });

    it("imports when the change touches the element of a running drag", async () => {
        const pair = await Pair.open(NESTED_POOL_XML, DRAG_CANVAS);
        const dragging = pair.service<AnyService>("dragging");
        const start = await pressAndMove(pair, "Task_2");
        expect(dragging.context()?.prefix).toBe("shape.move");
        const incoming = await pair.peerText((modeling, element) =>
            modeling.updateLabel(element("Task_2"), "Dragged and renamed"),
        );

        expect(await pair.reload(incoming)).toBe("imported");
        expect(pair.patches).toEqual([]);
        await userEvent.pointer([{ coords: start, keys: "[/MouseLeft]" }]);
    });

    // diagram-js closes the pad and cancels a create on any `elements.changed`.
    it("imports while the search pad is open, which a patch would close", async () => {
        const pair = await Pair.open();
        const searchPad = pair.service<AnyService>("searchPad");
        searchPad.open();
        const incoming = await pair.peerText((modeling, element) =>
            modeling.updateLabel(element("Task_2"), "Searched for"),
        );

        expect(await pair.reload(incoming)).toBe("imported");
        expect(searchPad.isOpen()).toBe(true);
    });

    it("imports during a create from the palette, which a patch would cancel", async () => {
        const pair = await Pair.open();
        const shape = pair.service<AnyService>("elementFactory").createShape({ type: "bpmn:Task" });
        pair.service<AnyService>("create").start(new MouseEvent("mousedown"), shape);
        const dragging = pair.service<AnyService>("dragging");
        expect(dragging.context()?.prefix).toBe("create");
        const incoming = await pair.peerText((modeling, element) =>
            modeling.updateLabel(element("Task_2"), "Created meanwhile"),
        );

        expect(await pair.reload(incoming)).toBe("imported");
        expect(dragging.context()?.prefix).toBe("create");
        dragging.cancel();
    });

    it.each<{ name: string; from: string; to: string }>([
        { name: "a message", from: 'name="Old message"', to: 'name="Peer message"' },
        { name: "a signal", from: 'name="Old signal"', to: 'name="Peer signal"' },
        { name: "an error", from: 'name="Old error"', to: 'name="Peer error"' },
        { name: "an escalation", from: 'name="Old escalation"', to: 'name="Peer escalation"' },
        { name: "a data object", from: 'name="Old data"', to: 'name="Peer data"' },
        { name: "a process in a pool", from: 'name="Old process"', to: 'name="Peer process"' },
    ])("imports a rename of $name, which nothing on the canvas draws", async ({ from, to }) => {
        const pair = await Pair.open(REFERENCES_XML);
        const incoming = (await pair.local.exportDiagram()).replace(from, to);

        expect(await pair.reload(incoming)).toBe("imported");
        await pair.expectAsImported(incoming);
    });

    it("imports a rename of the message whose name the user types, and warns of the dropped input", async () => {
        const pair = await Pair.open(REFERENCES_XML);
        pair.local.selection.selectElementsByIds(["Start_2"]);
        const field = () =>
            document.querySelector<HTMLInputElement>("#bio-properties-panel-messageName");
        await settleObserver();
        for (const header of document.querySelectorAll<HTMLElement>(
            ".bio-properties-panel-group-header:not(.open)",
        )) {
            header.click();
        }
        await expect.poll(() => field()?.value).toBe("Old message");
        field()!.focus();
        field()!.value = "Typed locally";
        field()!.dispatchEvent(new Event("input", { bubbles: true }));
        const incoming = (await pair.local.exportDiagram()).replace(
            'name="Old message"',
            'name="Peer message"',
        );

        expect(await pair.reload(incoming)).toBe("imported");

        await settleObserver();
        pair.local.flushPendingInput();
        const message = pair.element("Start_2").businessObject.eventDefinitions[0].messageRef;
        expect(message.name).toBe("Peer message");
        expect(warned).toEqual([expect.stringContaining('Dropped "Typed locally"')]);
    });

    it.each<{ name: string; incoming: (pair: Pair) => Promise<string> }>([
        {
            name: "a peer's rename to nothing",
            incoming: (pair) =>
                pair.peerText((modeling, element) => modeling.updateLabel(element("Start_1"), "")),
        },
        {
            name: "a name dropped while its label DI stays",
            incoming: async (pair) =>
                (await pair.local.exportDiagram()).replace(
                    '<bpmn:startEvent id="Start_1" name="Begin">',
                    '<bpmn:startEvent id="Start_1">',
                ),
        },
    ])(
        "imports $name of an event, whose label the import does not draw",
        async ({ incoming: textOf }) => {
            const pair = await Pair.open();
            const incoming = await textOf(pair);

            expect(await pair.reload(incoming)).toBe("imported");
            await pair.expectAsImported(incoming);

            pair.service<Modeling>("modeling").updateLabel(pair.element("Start_1"), "Mine");
            const label = pair.element("Start_1").label!;
            expect(label.hidden).toBeFalsy();
            expect(pair.drawnText(label.id)).toContain("Mine");
        },
    );

    // The import draws a data store inside the shape of its process only when its centre lies in it.
    const STORE_IN_POOL = REFERENCES_XML.replace(
        '<dc:Bounds x="805" y="145"',
        '<dc:Bounds x="405" y="225"',
    ).replace('<dc:Bounds x="816" y="202"', '<dc:Bounds x="416" y="282"');

    it.each<{ name: string; start: string; from: string; to: string }>([
        {
            name: "a data store moved into its pool",
            start: REFERENCES_XML,
            from: '<dc:Bounds x="805" y="145"',
            to: '<dc:Bounds x="405" y="225"',
        },
        {
            name: "a data store moved out of its pool",
            start: STORE_IN_POOL,
            from: '<dc:Bounds x="405" y="225"',
            to: '<dc:Bounds x="805" y="145"',
        },
        {
            name: "a pool resized so its data store is outside",
            start: STORE_IN_POOL,
            from: '<dc:Bounds x="100" y="50" width="600" height="250"',
            to: '<dc:Bounds x="100" y="50" width="300" height="250"',
        },
    ])("imports $name, which changes the store's canvas parent", async ({ start, from, to }) => {
        const pair = await Pair.open(start);
        const incoming = (await pair.local.exportDiagram()).replace(from, to);

        expect(await pair.reload(incoming)).toBe("imported");
        await pair.expectAsImported(incoming);
    });

    it("patches a data store moved within its pool", async () => {
        const pair = await Pair.open(STORE_IN_POOL);
        const incoming = (await pair.local.exportDiagram()).replace(
            '<dc:Bounds x="405" y="225"',
            '<dc:Bounds x="455" y="225"',
        );

        expect(await pair.reload(incoming)).toBe("patched");
        await pair.expectAsImported(incoming);
    });

    it.each<{ name: string; start: string; reorder: (text: string) => string }>([
        {
            name: "lane sets",
            start: NESTED_POOL_XML.replace(
                "</bpmn:laneSet>",
                '</bpmn:laneSet>\n    <bpmn:laneSet id="LaneSet_2">\n      <bpmn:lane id="Lane_C" name="Other" />\n    </bpmn:laneSet>',
            ).replace(
                '<bpmndi:BPMNShape id="Lane_A_di"',
                '<bpmndi:BPMNShape id="Lane_C_di" bpmnElement="Lane_C" isHorizontal="true">\n        <dc:Bounds x="130" y="520" width="970" height="60" />\n      </bpmndi:BPMNShape>\n      <bpmndi:BPMNShape id="Lane_A_di"',
            ),
            reorder: (text) => {
                const laneSet = (id: string) =>
                    new RegExp(`\\n\\s*<bpmn:laneSet id="${id}"[\\s\\S]*?</bpmn:laneSet>`).exec(
                        text,
                    )![0];
                return swapped(text, laneSet("LaneSet_1"), laneSet("LaneSet_2"));
            },
        },
        {
            name: "an event's definitions, which the panel lists",
            start: REFERENCES_XML.replace(
                '<bpmn:messageEventDefinition id="MessageDefinition_1" messageRef="Message_1" />',
                '<bpmn:messageEventDefinition id="MessageDefinition_1" messageRef="Message_1" />\n      <bpmn:timerEventDefinition id="TimerDefinition_1" />',
            ),
            reorder: (text) => {
                const message =
                    /\n\s*<bpmn:messageEventDefinition id="MessageDefinition_1"[^>]*\/>/.exec(
                        text,
                    )![0];
                const timer = /\n\s*<bpmn:timerEventDefinition id="TimerDefinition_1"[^>]*\/>/.exec(
                    text,
                )![0];
                return swapped(text, message, timer);
            },
        },
    ])("imports $name in another order, a list nothing draws", async ({ start, reorder }) => {
        const pair = await Pair.open(start);
        const incoming = reorder(await pair.local.exportDiagram());

        expect(await pair.reload(incoming)).toBe("imported");
        await pair.expectAsImported(incoming);
    });

    // The full import keeps the root the user looks at, not the text's first diagram.
    it("imports diagrams in another order and keeps the root the user looks at", async () => {
        const pair = await Pair.open();
        const text = await pair.local.exportDiagram();
        const diagram = (id: string) =>
            new RegExp(`\\n\\s*<bpmndi:BPMNDiagram id="${id}"[\\s\\S]*?</bpmndi:BPMNDiagram>`).exec(
                text,
            )![0];
        const canvas = pair.service<AnyService>("canvas");
        const root = canvas.getRootElement().id;
        const incoming = swapped(text, diagram("Diagram_1"), diagram("Diagram_2"));

        expect(await pair.reload(incoming)).toBe("imported");

        expect(canvas.getRootElement().id).toBe(root);
    });

    it("imports a flow with one waypoint, whose waypoints the import computes", async () => {
        const pair = await Pair.open();
        const incoming = (await pair.local.exportDiagram()).replace(
            /(<bpmndi:BPMNEdge id="Flow_1_di"[^>]*>\s*<di:waypoint[^>]*\/>)\s*<di:waypoint[^>]*\/>/,
            "$1",
        );

        expect(await pair.reload(incoming)).toBe("imported");
        await pair.expectAsImported(incoming);
    });

    it("parses a text once when its patch was refused", async () => {
        const pair = await Pair.open();
        const incoming = (
            await pair.peerText((modeling, element) =>
                modeling.updateLabel(element("Task_1"), "Once"),
            )
        ).replace(COLOURED_TASK[0], COLOURED_TASK[1]);
        const parse = vi.spyOn(pair.service<AnyService>("moddle"), "fromXML");

        expect(await pair.reload(incoming)).toBe("imported");
        expect(parse).toHaveBeenCalledTimes(1);
    });

    it("imports every text while a host redraws the diagram", async () => {
        const pair = await Pair.open();
        const text = await pair.local.exportDiagram();

        await redrawDiagram(pair.local, text);

        expect(pair.service<DiagramReloads>(DIAGRAM_RELOADS).lastReload).toBe("imported");
        expect(await pair.reload(text)).toBe("patched");
    });
});
