import "../../styles/default.css";
import "../../styles/themes.css";

import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import type { Connection, Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { createModeler } from "../../composition/createModeler";
import type { BpmnModelerHandle } from "../../modeler/port/publicApi";
import { TASK_GATEWAY_SCRIPT_XML } from "../../__fixtures__/bpmnXml";
import { mountWithPanel, removeMounts, settleObserver } from "../../testing/surfaceMount";
import { GestureCarry } from "./gestureCarry";
import { ElementSelectionManager } from "./selection";

interface Point {
    readonly x: number;
    readonly y: number;
}

interface Dragging {
    context(): { prefix: string } | null;
    init(event: MouseEvent, prefix: string, options: object): void;
}

const RENAMED_XML = TASK_GATEWAY_SCRIPT_XML.replace('name="A"', 'name="Renamed by a peer"');
const WITHOUT_END_EVENT_XML = TASK_GATEWAY_SCRIPT_XML.replace(
    /\s*<bpmn:endEvent id="EndEvent_1">[\s\S]*?<\/bpmn:endEvent>/,
    "",
)
    .replace(/\s*<bpmn:outgoing>Flow_3<\/bpmn:outgoing>/, "")
    .replace(/\s*<bpmn:sequenceFlow id="Flow_3"[^>]*\/>/, "")
    .replace(/\s*<bpmndi:BPMNShape id="EndEvent_1_di"[\s\S]*?<\/bpmndi:BPMNShape>/, "")
    .replace(/\s*<bpmndi:BPMNEdge id="Flow_3_di"[\s\S]*?<\/bpmndi:BPMNEdge>/, "");
// Flow_3's middle bendpoint at (280,240) is gone: its index 1 is now the flow's end.
const FLOW_3_STRAIGHTENED_XML = replaceOnce(
    TASK_GATEWAY_SCRIPT_XML,
    /<di:waypoint x="280" y="145" \/>\s*<di:waypoint x="280" y="240" \/>\s*<di:waypoint x="362" y="240" \/>/,
    '<di:waypoint x="300" y="140" />\n        <di:waypoint x="366" y="228" />',
);
// Flow_1 steps up between Task_1 and Gateway_1: its segment index 1 is now the first stub.
const FLOW_1_STEPPED_XML = replaceOnce(
    TASK_GATEWAY_SCRIPT_XML,
    /<di:waypoint x="200" y="120" \/>\s*<di:waypoint x="255" y="120" \/>/,
    '<di:waypoint x="200" y="120" />\n        <di:waypoint x="215" y="120" />\n        <di:waypoint x="215" y="100" />\n        <di:waypoint x="240" y="100" />\n        <di:waypoint x="240" y="120" />\n        <di:waypoint x="255" y="120" />',
);

function replaceOnce(xml: string, pattern: RegExp, replacement: string): string {
    const replaced = xml.replace(pattern, replacement);
    if (replaced === xml) {
        throw new Error(`The fixture no longer matches ${pattern}`);
    }
    return replaced;
}

const pointer = {
    press: (at: Point) => userEvent.pointer([{ coords: at, keys: "[MouseLeft>]" }]),
    moveTo: (to: Point) => userEvent.pointer([{ coords: to }]),
    release: (at: Point) => userEvent.pointer([{ coords: at, keys: "[/MouseLeft]" }]),
    click: (at: Point) => userEvent.pointer([{ coords: at, keys: "[MouseLeft]" }]),
};

async function moveInSteps(from: Point, to: Point, steps = 4): Promise<void> {
    for (let step = 1; step <= steps; step++) {
        await pointer.moveTo({
            x: from.x + ((to.x - from.x) * step) / steps,
            y: from.y + ((to.y - from.y) * step) / steps,
        });
    }
}

/** Within the grid snap of a move, a few pixels at this zoom. */
function expectNear(actual: number, expected: number): void {
    expect(Math.abs(actual - expected)).toBeLessThan(10);
}

class Session {
    readonly warnings: string[] = [];

    readonly errors: unknown[] = [];

    modeler!: BpmnModelerHandle;

    async open(): Promise<this> {
        // Inside the default browser viewport, which pointer input cannot leave.
        const { container, panel } = mountWithPanel(400, 600);
        // Below the canvas, so no panel row covers a shape the pointer presses.
        panel.style.cssText = "position:absolute;top:620px;width:400px";
        this.modeler = await createModeler(container, {
            engine: "c7",
            propertiesPanel: { parent: panel },
            linting: false,
            onWarning: (message) => this.warnings.push(message),
            onError: (error) => this.errors.push(error),
        });
        await this.modeler.loadDiagram(TASK_GATEWAY_SCRIPT_XML);
        await settleObserver();
        // At 0.8 the whole diagram shows right of the palette.
        this.service<Canvas>("canvas").viewbox({ x: 0, y: 0, width: 500, height: 750 });
        return this;
    }

    service<S>(name: string): S {
        return this.modeler.getService<S>(name);
    }

    element<E = Shape>(id: string): E | undefined {
        return this.service<ElementRegistry>("elementRegistry").get(id) as E | undefined;
    }

    dragging(): Dragging {
        return this.service<Dragging>("dragging");
    }

    /** Where a diagram point is on the page. */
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
        const shape = this.element(id)!;
        return this.page({ x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 });
    }

    /** Whether a later edit still reaches the command stack's listeners. */
    commandStackListens(): boolean {
        let changed = false;
        this.service<EventBus>("eventBus").once("commandStack.changed", () => {
            changed = true;
        });
        this.service<{ moveShape(shape: Shape, delta: Point): void }>("modeling").moveShape(
            this.element("ScriptTask_1")!,
            { x: 0, y: 10 },
        );
        return changed;
    }

    expectNoDragLeft(): void {
        expect(this.dragging().context()).toBeNull();
        expect(document.querySelector(".djs-drag-group, .djs-dragger")).toBeNull();
        expect(document.querySelector(".djs-dragging, .djs-drag-active")).toBeNull();
        expect(this.errors).toEqual([]);
        expect(this.commandStackListens()).toBe(true);
    }
}

afterEach(() => {
    removeMounts();
});

describe("a drag across a re-import of the same document", () => {
    let session: Session;

    afterEach(async () => {
        // A scheduled context pad update must not outlive the surface.
        await settleObserver();
        session.modeler.destroy();
    });

    it("carries a held move and drops it on the re-imported shape", async () => {
        session = await new Session().open();
        const start = session.centerOf("Task_1");
        const halfway = { x: start.x, y: start.y + 100 };
        const end = { x: start.x, y: start.y + 200 };

        await pointer.press(start);
        await moveInSteps(start, halfway);
        await session.modeler.reloadDiagram(RENAMED_XML);
        await moveInSteps(halfway, end);
        await pointer.release(end);

        const task = session.element("Task_1")!;
        expect(task.businessObject.name).toBe("Renamed by a peer");
        expectNear(session.centerOf("Task_1").y, end.y);
        session.expectNoDragLeft();
    });

    it("carries a press that becomes a drag only after the re-import", async () => {
        session = await new Session().open();
        const start = session.centerOf("Task_1");
        const end = { x: start.x, y: start.y + 150 };

        await pointer.press(start);
        await session.modeler.reloadDiagram(RENAMED_XML);
        await moveInSteps(start, end);
        await pointer.release(end);

        expectNear(session.centerOf("Task_1").y, end.y);
        session.expectNoDragLeft();
    });

    it("keeps the moved selection together", async () => {
        session = await new Session().open();
        session
            .service<{ select(elements: Shape[]): void }>("selection")
            .select([session.element("Task_1")!, session.element("Gateway_1")!]);
        const gatewayBefore = session.element("Gateway_1")!.y;
        const start = session.centerOf("Task_1");
        const halfway = { x: start.x, y: start.y + 100 };
        const end = { x: start.x, y: start.y + 200 };

        await pointer.press(start);
        await moveInSteps(start, halfway);
        await session.modeler.reloadDiagram(RENAMED_XML);
        await moveInSteps(halfway, end);
        await pointer.release(end);

        expect(session.element("Gateway_1")!.y - gatewayBefore).toBeGreaterThan(150);
        session.expectNoDragLeft();
    });

    it("carries a segment move onto the re-imported flow", async () => {
        session = await new Session().open();
        // Flow_1 runs straight from Task_1 to Gateway_1; its segment dragger sits in its middle.
        const start = session.page({ x: 228, y: 120 });
        const halfway = { x: start.x, y: start.y + 20 };
        const end = { x: start.x, y: start.y + 40 };

        await pointer.moveTo({ x: start.x - 10, y: start.y - 5 });
        await pointer.moveTo(start);
        await pointer.press(start);
        await moveInSteps(start, halfway);
        await session.modeler.reloadDiagram(RENAMED_XML);
        await moveInSteps(halfway, end);
        await pointer.release(end);

        const waypoints = session.element<Connection>("Flow_1")!.waypoints;
        expect(waypoints.length).toBeGreaterThan(2);
        session.expectNoDragLeft();
    });

    it("carries a connection from the context pad onto the re-imported shapes", async () => {
        session = await new Session().open();
        await userEvent.click(session.service<Canvas>("canvas").getGraphics("Task_1"));
        const entry = document.querySelector<HTMLElement>(
            '.djs-context-pad .entry[data-action="connect"]',
        )!;
        const from = session.centerOf("Task_1");
        const to = session.centerOf("EndEvent_1");

        await userEvent.click(entry);
        await moveInSteps(from, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
        await session.modeler.reloadDiagram(RENAMED_XML);
        await moveInSteps({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, to);
        await pointer.click(to);

        const outgoing = session.element("Task_1")!.outgoing.map(({ target }) => target?.id);
        expect(outgoing).toContain("EndEvent_1");
        session.expectNoDragLeft();
    });

    it("places a task from the palette in the re-imported diagram", async () => {
        session = await new Session().open();
        const entry = document.querySelector<HTMLElement>(
            '.djs-palette .entry[data-action="create.task"]',
        )!;
        const box = entry.getBoundingClientRect();
        const from = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        const drop = session.page({ x: 180, y: 320 });
        const nearly = { x: drop.x - 20, y: drop.y - 20 };

        await userEvent.click(entry);
        await moveInSteps(from, nearly);
        await session.modeler.reloadDiagram(RENAMED_XML);
        await pointer.click(drop);

        const registry = session.service<ElementRegistry>("elementRegistry");
        const placed = registry.filter(
            (element) => element.type === "bpmn:Task" && element.id !== "Task_1",
        );
        expect(placed).toHaveLength(1);
        expect(registry.get(placed[0].parent!.id)).toBe(placed[0].parent);
        session.expectNoDragLeft();
    });

    it("ends a move whose shape the re-import removed and says so", async () => {
        session = await new Session().open();
        const start = session.centerOf("EndEvent_1");
        const halfway = { x: start.x + 40, y: start.y };

        await pointer.press(start);
        await moveInSteps(start, halfway);
        await session.modeler.reloadDiagram(WITHOUT_END_EVENT_XML);
        await moveInSteps(halfway, { x: start.x + 80, y: start.y });
        await pointer.release({ x: start.x + 80, y: start.y });

        expect(session.warnings).toEqual([
            "Ended your move of EndEvent_1: the re-imported diagram no longer has EndEvent_1",
        ]);
        session.expectNoDragLeft();
    });

    it("ends a bendpoint move whose flow the peer gave fewer waypoints and says so", async () => {
        session = await new Session().open();
        const start = session.page({ x: 280, y: 240 });
        const target = session.centerOf("ScriptTask_1");
        const halfway = { x: (start.x + target.x) / 2, y: (start.y + target.y) / 2 };

        await pointer.moveTo({ x: start.x, y: start.y - 15 });
        await pointer.moveTo(start);
        await pointer.press(start);
        await moveInSteps(start, halfway);
        expect(session.dragging().context()?.prefix).toBe("bendpoint.move");
        await session.modeler.reloadDiagram(FLOW_3_STRAIGHTENED_XML);
        await moveInSteps(halfway, target);
        await pointer.release(target);

        const flow = session.element<Connection>("Flow_3")!;
        expect(flow.target?.id).toBe("EndEvent_1");
        expect(flow.waypoints.map(({ x, y }) => [x, y])).toEqual([
            [300, 140],
            [366, 228],
        ]);
        expect(session.warnings).toEqual([
            "Ended your bendpoint move on Flow_3: the re-imported diagram changed Flow_3",
        ]);
        session.expectNoDragLeft();
    });

    it("ends a segment move whose flow the peer gave more waypoints and says so", async () => {
        session = await new Session().open();
        const start = session.page({ x: 228, y: 120 });
        const halfway = { x: start.x, y: start.y + 20 };
        const end = { x: start.x, y: start.y + 40 };

        await pointer.moveTo({ x: start.x - 10, y: start.y - 5 });
        await pointer.moveTo(start);
        await pointer.press(start);
        await moveInSteps(start, halfway);
        expect(session.dragging().context()?.prefix).toBe("connectionSegment.move");
        await session.modeler.reloadDiagram(FLOW_1_STEPPED_XML);
        await moveInSteps(halfway, end);
        await pointer.release(end);

        expect(session.element<Connection>("Flow_1")!.waypoints.map(({ x, y }) => [x, y])).toEqual([
            [200, 120],
            [215, 120],
            [215, 100],
            [240, 100],
            [240, 120],
            [255, 120],
        ]);
        expect(session.warnings).toEqual([
            "Ended your segment move on Flow_1: the re-imported diagram changed Flow_1",
        ]);
        session.expectNoDragLeft();
    });

    it("ends a carried move on a re-import that fails after drawing and says so", async () => {
        session = await new Session().open();
        const start = session.centerOf("Task_1");
        const halfway = { x: start.x, y: start.y + 100 };
        const eventBus = session.service<EventBus>("eventBus");
        // Task_1 is drawn again before the import throws.
        eventBus.once("import.render.complete", () => {
            throw new Error("import failed after drawing");
        });

        await pointer.press(start);
        await moveInSteps(start, halfway);
        await expect(session.modeler.reloadDiagram(RENAMED_XML)).rejects.toThrow(
            "import failed after drawing",
        );

        expect(session.element("Task_1")).toBeDefined();
        expect(session.warnings).toEqual(["Ended your move of Task_1: the re-import failed"]);
        await pointer.release(halfway);
        session.expectNoDragLeft();
    });

    it("ends a drag no rule knows and says so", async () => {
        session = await new Session().open();
        session
            .dragging()
            .init(new MouseEvent("mousedown"), "plugin.drag", { data: {}, autoActivate: true });

        await session.modeler.reloadDiagram(RENAMED_XML);

        expect(session.warnings).toEqual([
            'Ended your "plugin.drag" drag: the diagram was re-imported while it ran',
        ]);
        session.expectNoDragLeft();
    });

    it("ends a drag no rule knows on a re-import that fails after drawing and says so", async () => {
        session = await new Session().open();
        session.service<EventBus>("eventBus").once("import.render.complete", () => {
            throw new Error("import failed after drawing");
        });
        session
            .dragging()
            .init(new MouseEvent("mousedown"), "plugin.drag", { data: {}, autoActivate: true });

        await expect(session.modeler.reloadDiagram(RENAMED_XML)).rejects.toThrow(
            "import failed after drawing",
        );

        expect(session.warnings).toEqual(['Ended your "plugin.drag" drag: the re-import failed']);
        session.expectNoDragLeft();
    });

    it("ends a press whose shape the re-import removed without a warning: it moved nothing", async () => {
        session = await new Session().open();
        const start = session.centerOf("EndEvent_1");

        await pointer.press(start);
        expect(session.dragging().context()).toMatchObject({ prefix: "shape.move" });
        await session.modeler.reloadDiagram(WITHOUT_END_EVENT_XML);
        await pointer.release(start);

        expect(session.element("EndEvent_1")).toBeUndefined();
        expect(session.warnings).toEqual([]);
        session.expectNoDragLeft();
    });

    it("ends a press on a re-import that fails after drawing without a warning", async () => {
        session = await new Session().open();
        const start = session.centerOf("Task_1");
        session.service<EventBus>("eventBus").once("import.render.complete", () => {
            throw new Error("import failed after drawing");
        });

        await pointer.press(start);
        await expect(session.modeler.reloadDiagram(RENAMED_XML)).rejects.toThrow(
            "import failed after drawing",
        );
        await pointer.release(start);

        expect(session.warnings).toEqual([]);
        session.expectNoDragLeft();
    });

    it("ends a press of a drag no rule knows without a warning", async () => {
        session = await new Session().open();
        session.dragging().init(new MouseEvent("mousedown"), "plugin.drag", { data: {} });

        await session.modeler.reloadDiagram(RENAMED_XML);

        expect(session.warnings).toEqual([]);
        session.expectNoDragLeft();
    });

    it("keeps a pan with the hand tool running", async () => {
        session = await new Session().open();
        session.service<{ toggle(): void }>("handTool").toggle();
        const start = session.page({ x: 300, y: 320 });
        const halfway = { x: start.x - 50, y: start.y };

        await pointer.press(start);
        await moveInSteps(start, halfway);
        await session.modeler.reloadDiagram(RENAMED_XML);

        expect(session.dragging().context()?.prefix).toBe("hand.move");
        const xBefore = session.service<Canvas>("canvas").viewbox().x;
        await moveInSteps(halfway, { x: start.x - 100, y: start.y });
        await pointer.release({ x: start.x - 100, y: start.y });
        expect(session.service<Canvas>("canvas").viewbox().x).toBeGreaterThan(xBefore);
        expect(session.warnings).toEqual([]);
    });
});

describe("a drag across an import that replaces the document", () => {
    it("ends without a warning and moves nothing", async () => {
        const session = await new Session().open();
        const start = session.centerOf("Task_1");
        const halfway = { x: start.x, y: start.y + 100 };
        const yBefore = session.element("Task_1")!.y;

        await pointer.press(start);
        await moveInSteps(start, halfway);
        await session.modeler.loadDiagram(RENAMED_XML);
        await moveInSteps(halfway, { x: start.x, y: start.y + 200 });
        await pointer.release({ x: start.x, y: start.y + 200 });

        expect(session.element("Task_1")!.y).toBe(yBefore);
        expect(session.warnings).toEqual([]);
        session.expectNoDragLeft();
        await settleObserver();
        session.modeler.destroy();
    });

    it("ends a drag no rule knows without a warning", async () => {
        const session = await new Session().open();
        session.dragging().init(new MouseEvent("mousedown"), "plugin.drag", { data: {} });

        await session.modeler.loadDiagram(RENAMED_XML);

        expect(session.warnings).toEqual([]);
        session.expectNoDragLeft();
        await settleObserver();
        session.modeler.destroy();
    });
});

describe("GestureCarry.holdsExistingElements", () => {
    it("tells a drag of existing elements from a create and from no drag", async () => {
        const session = await new Session().open();
        const tracker = new GestureCarry({
            liveService: <S>(name: string) => session.modeler.getService<S>(name),
            selection: new ElementSelectionManager((name) => session.modeler.getService(name)),
        });
        expect(tracker.holdsExistingElements()).toBe(false);

        const start = session.centerOf("Task_1");
        await pointer.press(start);
        await moveInSteps(start, { x: start.x, y: start.y + 40 });
        expect(tracker.holdsExistingElements()).toBe(true);
        await pointer.release({ x: start.x, y: start.y + 40 });

        await userEvent.click(
            document.querySelector('.djs-palette .entry[data-action="create.task"]')!,
        );
        await pointer.moveTo(session.page({ x: 180, y: 320 }));
        expect(session.dragging().context()?.prefix).toBe("create");
        expect(tracker.holdsExistingElements()).toBe(false);

        session.service<{ cancel(): void }>("dragging").cancel();
        await settleObserver();
        session.modeler.destroy();
    });
});
