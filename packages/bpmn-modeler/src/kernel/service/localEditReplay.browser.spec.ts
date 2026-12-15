import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Connection, Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { createModeler } from "../../composition/createModeler";
import type { BpmnModelerHandle, CreateModelerOptions } from "../../modeler/port/publicApi";
import type { LostEditReport } from "../domain/lostEdit";
import type { SurfaceLossOptions } from "../port/surfaceLossOptions";
import { TASK_GATEWAY_SCRIPT_XML } from "../../__fixtures__/bpmnXml";
import { mountWithPanel, removeMounts, settleObserver } from "../../testing/surfaceMount";

const BASE_XML = TASK_GATEWAY_SCRIPT_XML.replace(
    'xmlns:di="http://www.omg.org/spec/DD/20100524/DI"',
    'xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:camunda="http://camunda.org/schema/1.0/bpmn"',
)
    .replace('<bpmn:endEvent id="EndEvent_1">', '<bpmn:endEvent id="EndEvent_1" name="Done">')
    .replace(
        '<bpmn:sequenceFlow id="Flow_3" sourceRef="Gateway_1" targetRef="EndEvent_1" />',
        '<bpmn:sequenceFlow id="Flow_3" name="no" sourceRef="Gateway_1" targetRef="EndEvent_1" />',
    )
    .replace(
        '<dc:Bounds x="362" y="222" width="36" height="36" />\n      </bpmndi:BPMNShape>',
        '<dc:Bounds x="362" y="222" width="36" height="36" />\n        <bpmndi:BPMNLabel>\n          <dc:Bounds x="366" y="265" width="28" height="14" />\n        </bpmndi:BPMNLabel>\n      </bpmndi:BPMNShape>',
    );

/** What a peer wrote on top of `BASE_XML` while the page's own edit was on its way. */
const PEER = {
    renamesTask: (xml = BASE_XML) => xml.replace('name="A"', 'name="Peer named"'),
    prioritisesTask: (xml = BASE_XML) =>
        xml.replace(
            '<bpmn:task id="Task_1" name="A"',
            '<bpmn:task id="Task_1" name="A" camunda:jobPriority="7"',
        ),
    movesTask: (xml = BASE_XML) =>
        xml.replace(
            '<dc:Bounds x="100" y="80" width="100" height="80" />',
            '<dc:Bounds x="100" y="60" width="100" height="80" />',
        ),
    resizesTask: (xml = BASE_XML) =>
        xml.replace(
            '<dc:Bounds x="100" y="80" width="100" height="80" />',
            '<dc:Bounds x="100" y="80" width="120" height="80" />',
        ),
    renamesFlow: (xml = BASE_XML) => xml.replace('name="no"', 'name="otherwise"'),
    reroutesFlow: (xml = BASE_XML) =>
        xml.replace(
            '<di:waypoint x="280" y="240" />',
            '<di:waypoint x="280" y="250" />\n        <di:waypoint x="300" y="250" />',
        ),
    renamesEvent: (xml = BASE_XML) => xml.replace('name="Done"', 'name="Finished"'),
    movesEvent: (xml = BASE_XML) =>
        xml
            .replace(
                '<dc:Bounds x="362" y="222" width="36" height="36" />',
                '<dc:Bounds x="362" y="302" width="36" height="36" />',
            )
            .replace(
                '<dc:Bounds x="366" y="265" width="28" height="14" />',
                '<dc:Bounds x="366" y="345" width="28" height="14" />',
            ),
    movesEventLabel: (xml = BASE_XML) =>
        xml.replace(
            '<dc:Bounds x="366" y="265" width="28" height="14" />',
            '<dc:Bounds x="406" y="265" width="28" height="14" />',
        ),
};

interface Modeling {
    updateProperties(element: Shape, properties: Record<string, unknown>): void;
    updateModdleProperties(
        element: Shape,
        moddleElement: unknown,
        properties: Record<string, unknown>,
    ): void;
    moveElements(shapes: Shape[], delta: { x: number; y: number }): void;
    resizeShape(
        shape: Shape,
        bounds: { x: number; y: number; width: number; height: number },
    ): void;
    updateWaypoints(connection: Connection, waypoints: { x: number; y: number }[]): void;
    createShape(shape: { type: string }, position: { x: number; y: number }, parent: Shape): Shape;
}

interface CommandStack {
    canUndo(): boolean;
    undo(): void;
    redo(): void;
}

class Session {
    readonly warnings: string[] = [];

    readonly lost: LostEditReport[] = [];

    readonly errors: unknown[] = [];

    modeler!: BpmnModelerHandle;

    panel!: HTMLElement;

    async open(xml = BASE_XML): Promise<this> {
        const { container, panel } = mountWithPanel(600, 500);
        this.panel = panel;
        const options: CreateModelerOptions & SurfaceLossOptions = {
            engine: "c7",
            propertiesPanel: { parent: panel },
            linting: false,
            onWarning: (message) => this.warnings.push(message),
            onError: (error) => this.errors.push(error),
            onEditLost: (report) => this.lost.push(report),
        };
        this.modeler = await createModeler(container, options);
        await this.modeler.loadDiagram(xml);
        await settleObserver();
        return this;
    }

    service<S>(name: string): S {
        return this.modeler.getService<S>(name);
    }

    element(id: string): Shape {
        return this.service<ElementRegistry>("elementRegistry").get(id) as Shape;
    }

    modeling(): Modeling {
        return this.service<Modeling>("modeling");
    }

    commandStack(): CommandStack {
        return this.service<CommandStack>("commandStack");
    }

    async renameWithLabelEditor(shapeId: string, text: string): Promise<void> {
        this.service<{ activate(element: Shape): boolean }>("directEditing").activate(
            this.element(shapeId),
        );
        const content = document.querySelector<HTMLElement>(".djs-direct-editing-content")!;
        content.focus();
        await userEvent.fill(content, text);
        await userEvent.keyboard("{Enter}");
    }

    name(id: string): unknown {
        return this.element(id).businessObject.name;
    }

    property(id: string, key: string): unknown {
        return this.element(id).businessObject.get(key);
    }

    bounds(id: string): { x: number; y: number; width: number; height: number } {
        const { x, y, width, height } = this.element(id);
        return { x, y, width, height };
    }

    waypoints(id: string): { x: number; y: number }[] {
        return (this.element(id) as unknown as Connection).waypoints.map(({ x, y }) => ({ x, y }));
    }
}

let session: Session | undefined;

async function openSession(xml?: string): Promise<Session> {
    session = await new Session().open(xml);
    return session;
}

afterEach(() => {
    session?.modeler.destroy();
    session = undefined;
    removeMounts();
});

describe("a committed rename across reloadDiagram", () => {
    it("applies again when the peer changed another property of the element", async () => {
        const open = await openSession();
        await open.renameWithLabelEditor("Task_1", "Approve order");

        await open.modeler.reloadDiagram(PEER.prioritisesTask());

        expect({
            name: open.name("Task_1"),
            priority: open.property("Task_1", "camunda:jobPriority"),
            lost: open.lost,
            warnings: open.warnings,
            errors: open.errors,
        }).toEqual({
            name: "Approve order",
            priority: "7",
            lost: [],
            warnings: [],
            errors: [],
        });
        expect(await open.modeler.exportDiagram()).toContain(
            'name="Approve order" camunda:jobPriority="7"',
        );
    });

    it("applies again to an event whose label the peer moved, and leaves the label where the peer put it", async () => {
        const open = await openSession();
        await open.renameWithLabelEditor("EndEvent_1", "Shipped");

        await open.modeler.reloadDiagram(PEER.movesEvent());

        expect(open.name("EndEvent_1")).toBe("Shipped");
        expect(open.bounds("EndEvent_1")).toMatchObject({ x: 362, y: 302 });
        expect(open.bounds("EndEvent_1_label").y).toBe(345);
        expect(open.lost).toEqual([]);
    });

    it("keeps the peer's name when the peer renamed the element, and reports the drop", async () => {
        const open = await openSession();
        await open.renameWithLabelEditor("Task_1", "Approve order");

        await open.modeler.reloadDiagram(PEER.renamesTask());

        expect(open.name("Task_1")).toBe("Peer named");
        expect(open.lost).toEqual([
            {
                warning:
                    'Dropped your rename of Task_1 to "Approve order": a peer changed that label',
                edit: "labelEdit",
                reason: "outsideChange",
                elementId: "Task_1",
                elementName: "Approve order",
                text: "Approve order",
            },
        ]);
    });

    it("does nothing when the re-imported diagram already holds it", async () => {
        const open = await openSession();
        await open.renameWithLabelEditor("Task_1", "Approve order");

        await open.modeler.reloadDiagram(
            PEER.prioritisesTask().replace('name="A"', 'name="Approve order"'),
        );

        expect(open.name("Task_1")).toBe("Approve order");
        expect(open.commandStack().canUndo()).toBe(false);
        expect(open.lost).toEqual([]);
    });
});

describe("a committed property across reloadDiagram", () => {
    it("applies a name typed into the panel again when the peer set another property", async () => {
        const open = await openSession();
        open.modeler.selection.selectElementsByIds(["Task_1"]);
        const nameField = () =>
            open.panel.querySelector<HTMLTextAreaElement>("#bio-properties-panel-name");
        await expect.poll(() => nameField()?.value).toBe("A");
        nameField()!.value = "Approve order";
        nameField()!.dispatchEvent(new Event("input", { bubbles: true }));
        await expect.poll(() => open.name("Task_1")).toBe("Approve order");

        await open.modeler.reloadDiagram(PEER.prioritisesTask());

        expect([open.name("Task_1"), open.property("Task_1", "camunda:jobPriority")]).toEqual([
            "Approve order",
            "7",
        ]);
        expect(open.lost).toEqual([]);
    });

    it("applies again when the peer renamed the element", async () => {
        const open = await openSession();
        open.modeling().updateProperties(open.element("Task_1"), { "camunda:jobPriority": "5" });

        await open.modeler.reloadDiagram(PEER.renamesTask());

        expect([open.name("Task_1"), open.property("Task_1", "camunda:jobPriority")]).toEqual([
            "Peer named",
            "5",
        ]);
        expect(open.lost).toEqual([]);
    });

    it("applies again when the panel set it through the business object", async () => {
        const open = await openSession();
        const task = open.element("Task_1");
        open.modeling().updateModdleProperties(task, task.businessObject, {
            "camunda:asyncBefore": true,
        });

        await open.modeler.reloadDiagram(PEER.renamesTask());

        expect([open.name("Task_1"), open.property("Task_1", "camunda:asyncBefore")]).toEqual([
            "Peer named",
            true,
        ]);
    });

    it("keeps the peer's value when the peer set the same property", async () => {
        const open = await openSession();
        open.modeling().updateProperties(open.element("Task_1"), { "camunda:jobPriority": "5" });

        await open.modeler.reloadDiagram(PEER.prioritisesTask());

        expect(open.property("Task_1", "camunda:jobPriority")).toBe("7");
        expect(open.lost.map((report) => report.warning)).toEqual([
            'Dropped your camunda:jobPriority "5" on Task_1: a peer changed that property',
        ]);
    });
});

describe("a committed move across reloadDiagram", () => {
    it("applies again when the peer renamed the element", async () => {
        const open = await openSession();
        open.modeling().moveElements([open.element("Task_1")], { x: 0, y: 40 });

        await open.modeler.reloadDiagram(PEER.renamesTask());

        expect(open.name("Task_1")).toBe("Peer named");
        expect(open.bounds("Task_1")).toMatchObject({ x: 100, y: 120 });
        expect(open.lost).toEqual([]);
    });

    it("keeps the peer's position when the peer moved the element", async () => {
        const open = await openSession();
        open.modeling().moveElements([open.element("Task_1")], { x: 0, y: 40 });

        await open.modeler.reloadDiagram(PEER.movesTask());

        expect(open.bounds("Task_1")).toMatchObject({ x: 100, y: 60 });
        expect(open.lost.map((report) => report.warning)).toEqual([
            "Dropped your move of Task_1: a peer changed its position",
        ]);
    });

    it("moves an external label again beside an owner the peer moved", async () => {
        const open = await openSession();
        open.modeling().moveElements([open.element("EndEvent_1_label")], { x: 40, y: 10 });

        await open.modeler.reloadDiagram(PEER.movesEvent());

        expect(open.bounds("EndEvent_1")).toMatchObject({ x: 362, y: 302 });
        expect(open.bounds("EndEvent_1_label")).toMatchObject({ x: 406, y: 355 });
        expect(open.lost).toEqual([]);
    });

    it("moves an event again and carries the label the peer moved", async () => {
        const open = await openSession();
        open.modeling().moveElements([open.element("EndEvent_1")], { x: 0, y: 60 });

        await open.modeler.reloadDiagram(PEER.movesEventLabel());

        expect(open.bounds("EndEvent_1")).toMatchObject({ x: 362, y: 282 });
        expect(open.bounds("EndEvent_1_label")).toMatchObject({ x: 406, y: 325 });
        expect(open.lost).toEqual([]);
    });

    it("keeps the label where the peer put it when both moved it", async () => {
        const open = await openSession();
        open.modeling().moveElements([open.element("EndEvent_1_label")], { x: 0, y: 30 });

        await open.modeler.reloadDiagram(PEER.movesEventLabel());

        expect(open.bounds("EndEvent_1_label")).toMatchObject({ x: 406, y: 265 });
        expect(open.lost.map((report) => report.warning)).toEqual([
            "Dropped your move of EndEvent_1_label: a peer changed its position",
        ]);
    });
});

describe("a committed resize across reloadDiagram", () => {
    it("applies again when the peer renamed the element", async () => {
        const open = await openSession();
        open.modeling().resizeShape(open.element("Task_1"), {
            x: 100,
            y: 80,
            width: 140,
            height: 100,
        });

        await open.modeler.reloadDiagram(PEER.renamesTask());

        expect(open.name("Task_1")).toBe("Peer named");
        expect(open.bounds("Task_1")).toEqual({ x: 100, y: 80, width: 140, height: 100 });
        expect(open.lost).toEqual([]);
    });

    it("keeps the peer's bounds when the peer resized the element", async () => {
        const open = await openSession();
        open.modeling().resizeShape(open.element("Task_1"), {
            x: 100,
            y: 80,
            width: 140,
            height: 100,
        });

        await open.modeler.reloadDiagram(PEER.resizesTask());

        expect(open.bounds("Task_1")).toEqual({ x: 100, y: 80, width: 120, height: 80 });
        expect(open.lost.map((report) => report.warning)).toEqual([
            "Dropped your resize of Task_1: a peer changed its bounds",
        ]);
    });
});

describe("committed waypoints across reloadDiagram", () => {
    const ROUTE = [
        { x: 280, y: 145 },
        { x: 280, y: 200 },
        { x: 330, y: 200 },
        { x: 330, y: 240 },
        { x: 362, y: 240 },
    ];

    it("apply again when the peer renamed the flow", async () => {
        const open = await openSession();
        open.modeling().updateWaypoints(open.element("Flow_3") as unknown as Connection, ROUTE);

        await open.modeler.reloadDiagram(PEER.renamesFlow());

        expect(open.name("Flow_3")).toBe("otherwise");
        expect(open.waypoints("Flow_3")).toEqual(ROUTE);
        expect(open.lost).toEqual([]);
    });

    it("keep the peer's route when the peer re-routed the flow", async () => {
        const open = await openSession();
        open.modeling().updateWaypoints(open.element("Flow_3") as unknown as Connection, ROUTE);

        await open.modeler.reloadDiagram(PEER.reroutesFlow());

        expect(open.waypoints("Flow_3")).toHaveLength(4);
        expect(open.lost.map((report) => report.warning)).toEqual([
            "Dropped your waypoints of Flow_3: a peer changed its waypoints",
        ]);
    });
});

describe("the replay window", () => {
    it("replays nothing and reports nothing once an edit no step describes is in it", async () => {
        const open = await openSession();
        open.modeling().updateProperties(open.element("Task_1"), { "camunda:jobPriority": "5" });
        open.modeling().createShape(
            { type: "bpmn:Task" },
            { x: 600, y: 120 },
            open.element("Process_1"),
        );

        await open.modeler.reloadDiagram(PEER.renamesTask());

        expect(open.property("Task_1", "camunda:jobPriority")).toBeUndefined();
        expect(open.lost).toEqual([]);
    });

    it("forgets an undone edit", async () => {
        const open = await openSession();
        open.modeling().updateProperties(open.element("Task_1"), { "camunda:jobPriority": "5" });
        open.commandStack().undo();

        await open.modeler.reloadDiagram(PEER.renamesTask());

        expect(open.property("Task_1", "camunda:jobPriority")).toBeUndefined();
    });

    it("keeps its steps across a text the import guard rejects", async () => {
        const open = await openSession();
        open.modeling().updateProperties(open.element("Task_1"), { "camunda:jobPriority": "5" });
        await open.modeler.reloadDiagram("<not-bpmn").catch(() => undefined);

        await open.modeler.reloadDiagram(PEER.renamesTask());

        expect([open.name("Task_1"), open.property("Task_1", "camunda:jobPriority")]).toEqual([
            "Peer named",
            "5",
        ]);
        expect(open.lost).toEqual([]);
    });

    it("is empty after a loadDiagram", async () => {
        const open = await openSession();
        open.modeling().updateProperties(open.element("Task_1"), { "camunda:jobPriority": "5" });
        await open.modeler.loadDiagram(BASE_XML);

        await open.modeler.reloadDiagram(PEER.renamesTask());

        expect(open.property("Task_1", "camunda:jobPriority")).toBeUndefined();
    });

    it("undoes a replayed step back to the peer's state", async () => {
        const open = await openSession();
        await open.renameWithLabelEditor("Task_1", "Approve order");
        await open.modeler.reloadDiagram(PEER.prioritisesTask());

        open.commandStack().undo();

        expect([open.name("Task_1"), open.property("Task_1", "camunda:jobPriority")]).toEqual([
            "A",
            "7",
        ]);
        expect(open.commandStack().canUndo()).toBe(false);
    });
});
