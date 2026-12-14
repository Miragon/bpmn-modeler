import { afterEach, describe, expect, it } from "vitest";

import { createModeler } from "../../composition/createModeler";
import { mountWithPanel, removeMounts } from "../../testing/surfaceMount";

const NS = `xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"`;

const ORDER_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:startEvent id="StartEvent_1" name="Ordered"><bpmn:outgoing>Flow_1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="Task_1" name="Check"><bpmn:incoming>Flow_1</bpmn:incoming><bpmn:outgoing>Flow_2</bpmn:outgoing></bpmn:task>
    <bpmn:task id="Task_2" name="Pack"><bpmn:incoming>Flow_2</bpmn:incoming><bpmn:outgoing>Flow_3</bpmn:outgoing></bpmn:task>
    <bpmn:task id="Task_3" name="Ship"><bpmn:incoming>Flow_3</bpmn:incoming><bpmn:outgoing>Flow_4</bpmn:outgoing></bpmn:task>
    <bpmn:endEvent id="EndEvent_1" name="Shipped"><bpmn:incoming>Flow_4</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="StartEvent_1" targetRef="Task_1" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Task_2" />
    <bpmn:sequenceFlow id="Flow_3" sourceRef="Task_2" targetRef="Task_3" />
    <bpmn:sequenceFlow id="Flow_4" sourceRef="Task_3" targetRef="EndEvent_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="StartEvent_1_di" bpmnElement="StartEvent_1"><dc:Bounds x="152" y="102" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="148" y="145" width="44" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="240" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2"><dc:Bounds x="400" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_3_di" bpmnElement="Task_3"><dc:Bounds x="560" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="EndEvent_1_di" bpmnElement="EndEvent_1"><dc:Bounds x="722" y="102" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="717" y="145" width="47" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1"><di:waypoint x="188" y="120" /><di:waypoint x="240" y="120" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2"><di:waypoint x="340" y="120" /><di:waypoint x="400" y="120" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_3_di" bpmnElement="Flow_3"><di:waypoint x="500" y="120" /><di:waypoint x="560" y="120" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_4_di" bpmnElement="Flow_4"><di:waypoint x="660" y="120" /><di:waypoint x="722" y="120" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

/** A pool with two lanes as a hand or a generator writes it; bpmn-js imports the lanes in reverse. */
const LANES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Participant_1" name="Orders" processRef="Process_1" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:laneSet id="LaneSet_1">
      <bpmn:lane id="Lane_1" name="Sales"><bpmn:flowNodeRef>Task_1</bpmn:flowNodeRef></bpmn:lane>
      <bpmn:lane id="Lane_2" name="Shipping"><bpmn:flowNodeRef>Task_2</bpmn:flowNodeRef></bpmn:lane>
    </bpmn:laneSet>
    <bpmn:task id="Task_1" name="Check" />
    <bpmn:task id="Task_2" name="Ship" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Collaboration_1">
      <bpmndi:BPMNShape id="Participant_1_di" bpmnElement="Participant_1" isHorizontal="true"><dc:Bounds x="100" y="60" width="600" height="300" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_1_di" bpmnElement="Lane_1" isHorizontal="true"><dc:Bounds x="130" y="60" width="570" height="150" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_2_di" bpmnElement="Lane_2" isHorizontal="true"><dc:Bounds x="130" y="210" width="570" height="150" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="200" y="95" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2"><dc:Bounds x="200" y="245" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

/** Task_A lies outside the sub-process, and its DI comes before the sub-process's. */
const SUB_PROCESS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:task id="Task_A" name="Outside" />
    <bpmn:task id="Task_B" name="Other" />
    <bpmn:subProcess id="SubProcess_1" name="Review">
      <bpmn:task id="Task_S" name="Inside" />
    </bpmn:subProcess>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A"><dc:Bounds x="200" y="400" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_B_di" bpmnElement="Task_B"><dc:Bounds x="200" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="SubProcess_1_di" bpmnElement="SubProcess_1" isExpanded="true"><dc:Bounds x="500" y="300" width="400" height="250" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_S_di" bpmnElement="Task_S"><dc:Bounds x="550" y="350" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

/** Boundary_1 sits on Task_C, whose DI comes before Task_A's; its name gives it an external label. */
const BOUNDARY_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:task id="Task_C" name="Call" />
    <bpmn:boundaryEvent id="Boundary_1" name="Late" attachedToRef="Task_C" />
    <bpmn:task id="Task_A" name="Answer" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_C_di" bpmnElement="Task_C"><dc:Bounds x="100" y="100" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Boundary_1_di" bpmnElement="Boundary_1"><dc:Bounds x="132" y="162" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A"><dc:Bounds x="400" y="100" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

/** Two pools joined by a message flow. */
const COLLABORATION_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Participant_1" name="Customer" processRef="Process_1" />
    <bpmn:participant id="Participant_2" name="Shop" processRef="Process_2" />
    <bpmn:messageFlow id="Message_1" sourceRef="Task_1" targetRef="Task_2" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:task id="Task_1" name="Order" />
  </bpmn:process>
  <bpmn:process id="Process_2" isExecutable="false">
    <bpmn:task id="Task_2" name="Confirm" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Collaboration_1">
      <bpmndi:BPMNShape id="Participant_1_di" bpmnElement="Participant_1" isHorizontal="true"><dc:Bounds x="100" y="60" width="600" height="200" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="200" y="120" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Participant_2_di" bpmnElement="Participant_2" isHorizontal="true"><dc:Bounds x="100" y="320" width="600" height="200" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2"><dc:Bounds x="200" y="380" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Message_1_di" bpmnElement="Message_1"><di:waypoint x="250" y="200" /><di:waypoint x="250" y="380" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

/** A collapsed sub-process whose own plane lists the flow before the tasks it joins. */
const COLLAPSED_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:subProcess id="SubProcess_1" name="Review">
      <bpmn:task id="Task_X" name="Read"><bpmn:outgoing>Flow_X</bpmn:outgoing></bpmn:task>
      <bpmn:task id="Task_Y" name="Sign"><bpmn:incoming>Flow_X</bpmn:incoming></bpmn:task>
      <bpmn:sequenceFlow id="Flow_X" sourceRef="Task_X" targetRef="Task_Y" />
    </bpmn:subProcess>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="SubProcess_1_di" bpmnElement="SubProcess_1"><dc:Bounds x="200" y="80" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="BPMNDiagram_2">
    <bpmndi:BPMNPlane id="BPMNPlane_2" bpmnElement="SubProcess_1">
      <bpmndi:BPMNEdge id="Flow_X_di" bpmnElement="Flow_X"><di:waypoint x="260" y="120" /><di:waypoint x="320" y="120" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNShape id="Task_Y_di" bpmnElement="Task_Y"><dc:Bounds x="320" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_X_di" bpmnElement="Task_X"><dc:Bounds x="160" y="80" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

interface DiagramElement {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    parent?: DiagramElement;
    host?: DiagramElement;
}

interface Services {
    elementRegistry: { get(id: string): DiagramElement };
    modeling: {
        moveElements(
            elements: DiagramElement[],
            delta: { x: number; y: number },
            target?: DiagramElement,
            hints?: { attach?: boolean },
        ): void;
        appendShape(
            source: DiagramElement,
            shape: { type: string },
            position: { x: number; y: number },
        ): DiagramElement;
        removeElements(elements: DiagramElement[]): void;
        toggleCollapse(shape: DiagramElement): void;
    };
    copyPaste: {
        copy(elements: DiagramElement[]): object;
        paste(context: {
            element: DiagramElement;
            point: { x: number; y: number };
            tree: object;
        }): void;
    };
    canvas: { getRootElement(): DiagramElement };
    bpmnReplace: {
        replaceElement(element: DiagramElement, target: { type: string }): DiagramElement;
    };
    commandStack: { undo(): void };
}

interface Opened {
    services: Services;
    exported(): Promise<string>;
    element(id: string): DiagramElement;
    getService(name: string): unknown;
}

const handles: { destroy(): void }[] = [];

afterEach(() => {
    handles.splice(0).forEach((handle) => handle.destroy());
    removeMounts();
});

async function open(xml: string): Promise<Opened> {
    const { container, panel } = mountWithPanel(1200, 800);
    const handle = await createModeler(container, {
        engine: "c7",
        propertiesPanel: { parent: panel },
        settings: { alignToOrigin: false, showTransactionBoundaries: false },
    });
    handles.push(handle);
    await handle.loadDiagram(xml);
    const getService = (name: string) => handle.getService(name as never) as unknown;
    const services = {
        elementRegistry: getService("elementRegistry"),
        modeling: getService("modeling"),
        bpmnReplace: getService("bpmnReplace"),
        commandStack: getService("commandStack"),
        copyPaste: getService("copyPaste"),
        canvas: getService("canvas"),
    } as Services;
    return {
        services,
        exported: () => handle.exportDiagram(),
        element: (id) => services.elementRegistry.get(id),
        getService,
    };
}

/** The text bpmn-js writes for a file: its formatting, in the file's DI order. */
async function written(xml: string): Promise<string> {
    return (await open(xml)).exported();
}

const diOrder = (xml: string) =>
    [...xml.matchAll(/<bpmndi:BPMN(?:Shape|Edge) [^>]*bpmnElement="([^"]+)"/g)].map(([, id]) => id);

const diPart = (xml: string) => xml.slice(xml.indexOf("<bpmndi:BPMNDiagram"));

const DI_BLOCK =
    / *<bpmndi:BPMNShape [\s\S]*?<\/bpmndi:BPMNShape>\n| *<bpmndi:BPMNEdge [\s\S]*?<\/bpmndi:BPMNEdge>\n/g;

/** The text with the first plane's DI blocks in the order `reorder` gives. */
function withPlaneOrder(xml: string, reorder: (blocks: string[]) => string[]): string {
    const plane = /(<bpmndi:BPMNPlane [^>]*>\n)([\s\S]*?)( *<\/bpmndi:BPMNPlane>)/.exec(xml)!;
    const blocks = plane[2].match(DI_BLOCK)!;
    return xml.replace(plane[2], reorder(blocks).join(""));
}

const BOUNDS_OR_WAYPOINT = /^\s*<(?:dc:Bounds|di:waypoint) .*\n/gm;

/** The text without its geometry: what a drag must leave as it was. */
const withoutGeometry = (xml: string) => xml.replace(BOUNDS_OR_WAYPOINT, "");

async function gestureDrag(opened: Opened, shape: DiagramElement, dy: number): Promise<void> {
    interface Canvas {
        _container: HTMLElement;
        _svg: SVGElement;
        viewbox(): { x: number; y: number; scale: number };
        getGraphics(element: DiagramElement): SVGElement;
    }
    const move = opened.getService("move") as { start(event: object, shape: object): void };
    const dragging = opened.getService("dragging") as {
        setOptions(options: object): void;
        move(event: object): void;
        hover(event: object): void;
        end(): void;
    };
    const eventBus = opened.getService("eventBus") as { createEvent(data: object): object };
    const canvas = opened.getService("canvas") as Canvas;
    dragging.setOptions({ manual: true });
    const rect = canvas._container.getBoundingClientRect();
    const viewbox = canvas.viewbox();
    const at = (x: number, y: number) => {
        const clientX = (x - viewbox.x) * viewbox.scale + rect.left;
        const clientY = (y - viewbox.y) * viewbox.scale + rect.top;
        return eventBus.createEvent({
            target: canvas._svg,
            x: clientX,
            y: clientY,
            clientX,
            clientY,
            button: 0,
        });
    };
    const x = shape.x + shape.width / 2;
    const y = shape.y + shape.height / 2;
    move.start(at(x, y), shape);
    dragging.move(at(x, y + 10));
    dragging.hover({ element: shape.parent, gfx: canvas.getGraphics(shape.parent!) });
    dragging.move(at(x, y + dy));
    dragging.end();
}

describe("an export keeps the DI order the file had", () => {
    it.each([
        ["in reverse", (blocks: string[]) => [...blocks].reverse()],
        [
            "with the edges first",
            (blocks: string[]) => [
                ...blocks.filter((block) => block.includes("BPMNEdge")),
                ...blocks.filter((block) => block.includes("BPMNShape")),
            ],
        ],
    ])("writes a file with its DI %s back byte for byte", async (_order, reorder) => {
        const file = withPlaneOrder(await written(ORDER_XML), reorder);

        expect(await written(file)).toBe(file);
    });

    it.each([
        [
            "a child's DI before its container's",
            SUB_PROCESS_XML,
            ([a, b, sub, child]: string[]) => [a, b, child, sub],
        ],
        [
            "a boundary event's DI before its host's",
            BOUNDARY_XML,
            ([host, boundary, other]: string[]) => [boundary, host, other],
        ],
    ])("writes a file with %s back byte for byte", async (_order, xml, reorder) => {
        const file = withPlaneOrder(await written(xml), reorder);

        expect(await written(file)).toBe(file);
    });

    it("writes a collaboration with its DI in reverse back byte for byte", async () => {
        const file = withPlaneOrder(await written(COLLABORATION_XML), (blocks) =>
            [...blocks].reverse(),
        );

        expect(await written(file)).toBe(file);
    });

    it("keeps a hand-written pool's lane order", async () => {
        expect(diOrder(await written(LANES_XML))).toEqual(diOrder(LANES_XML));
    });

    it("keeps the order of a collapsed sub-process's own plane", async () => {
        expect(diOrder(await written(COLLAPSED_XML))).toEqual(diOrder(COLLAPSED_XML));
    });
});

describe("a drag writes only its bounds and waypoints", () => {
    it.each(["Task_1", "Task_2", "StartEvent_1"])("when %s is moved", async (id) => {
        const opened = await open(await written(ORDER_XML));
        const base = await opened.exported();

        opened.services.modeling.moveElements([opened.element(id)], { x: 0, y: 40 });
        const moved = await opened.exported();

        expect(moved).not.toBe(base);
        expect(withoutGeometry(moved)).toBe(withoutGeometry(base));
    });

    it("when a task is dragged by the pointer", async () => {
        const opened = await open(await written(ORDER_XML));
        const base = await opened.exported();

        await gestureDrag(opened, opened.element("Task_1"), 40);
        const dragged = await opened.exported();

        expect(dragged).not.toBe(base);
        expect(withoutGeometry(dragged)).toBe(withoutGeometry(base));
    });

    it("when a task in the second of two pools is moved", async () => {
        const opened = await open(await written(COLLABORATION_XML));
        const base = await opened.exported();

        opened.services.modeling.moveElements([opened.element("Task_2")], { x: 0, y: 20 });
        const moved = await opened.exported();

        expect(moved).not.toBe(base);
        expect(withoutGeometry(moved)).toBe(withoutGeometry(base));
    });

    it("and a reopen of the dragged file writes it back byte for byte", async () => {
        const opened = await open(await written(ORDER_XML));
        opened.services.modeling.moveElements([opened.element("Task_1")], { x: 0, y: 40 });
        const dragged = await opened.exported();

        expect(await written(dragged)).toBe(dragged);
    });
});

describe("an edit in the session", () => {
    it("keeps an appended task's DI in place when later drags move it and its neighbours", async () => {
        const opened = await open(await written(ORDER_XML));
        const appendedTask = opened.services.modeling.appendShape(
            opened.element("Task_1"),
            { type: "bpmn:Task" },
            { x: 290, y: 300 },
        );
        const appended = await opened.exported();

        opened.services.modeling.moveElements([opened.element("Task_2")], { x: 0, y: 40 });
        await opened.exported();
        opened.services.modeling.moveElements([appendedTask], { x: 0, y: 40 });

        expect(diOrder(await opened.exported())).toEqual(diOrder(appended));
    });

    it("keeps the file's DI order around a pasted task", async () => {
        const file = withPlaneOrder(await written(ORDER_XML), (blocks) => [...blocks].reverse());
        const opened = await open(file);
        const { copyPaste, canvas } = opened.services;

        copyPaste.paste({
            element: canvas.getRootElement(),
            point: { x: 450, y: 400 },
            tree: copyPaste.copy([opened.element("Task_2")]),
        });
        const pasted = diOrder(await opened.exported());

        expect(pasted).toHaveLength(diOrder(file).length + 1);
        expect(pasted.filter((id) => diOrder(file).includes(id))).toEqual(diOrder(file));
    });

    it("gives a sub-process's children their DI places back when it is collapsed and expanded", async () => {
        const file = withPlaneOrder(await written(SUB_PROCESS_XML), ([a, b, sub, child]) => [
            sub,
            child,
            a,
            b,
        ]);
        const opened = await open(file);
        const { modeling, commandStack } = opened.services;

        modeling.toggleCollapse(opened.element("SubProcess_1"));
        await opened.exported();
        modeling.toggleCollapse(opened.element("SubProcess_1"));
        const expanded = diOrder(await opened.exported());
        commandStack.undo();
        await opened.exported();
        commandStack.undo();

        expect([expanded, diOrder(await opened.exported())]).toEqual([
            diOrder(file),
            diOrder(file),
        ]);
    });

    it("gives a deleted task's DI its place back on undo", async () => {
        const file = withPlaneOrder(await written(ORDER_XML), (blocks) => [...blocks].reverse());
        const opened = await open(file);

        opened.services.modeling.removeElements([opened.element("Task_2")]);
        await opened.exported();
        opened.services.commandStack.undo();

        expect(diOrder(await opened.exported())).toEqual(diOrder(file));
    });

    it("keeps a task's DI in place when the replace menu changes its type", async () => {
        const opened = await open(await written(ORDER_XML));
        const base = await opened.exported();

        opened.services.bpmnReplace.replaceElement(opened.element("Task_2"), {
            type: "bpmn:UserTask",
        });

        expect(diOrder(await opened.exported())).toEqual(diOrder(base));
    });

    it("keeps a task's DI in place when the replace menu changes its type twice before an export", async () => {
        const opened = await open(await written(ORDER_XML));
        const base = await opened.exported();

        const userTask = opened.services.bpmnReplace.replaceElement(opened.element("Task_2"), {
            type: "bpmn:UserTask",
        });
        opened.services.bpmnReplace.replaceElement(userTask, { type: "bpmn:ServiceTask" });

        expect(diOrder(await opened.exported())).toEqual(diOrder(base));
    });

    it("writes a task moved into a sub-process after the sub-process, and its undo gives the file's DI back", async () => {
        const opened = await open(SUB_PROCESS_XML);
        const base = await opened.exported();

        opened.services.modeling.moveElements(
            [opened.element("Task_A")],
            { x: 400, y: -20 },
            opened.element("SubProcess_1"),
        );
        const moved = diOrder(await opened.exported());
        opened.services.commandStack.undo();

        expect(moved.indexOf("Task_A")).toBeGreaterThan(moved.indexOf("SubProcess_1"));
        // The semantic place is stock bpmn-js's: an undo appends the task to its process.
        expect(diPart(await opened.exported())).toBe(diPart(base));
    });

    it("writes a boundary event attached to a later host after that host", async () => {
        const opened = await open(BOUNDARY_XML);

        opened.services.modeling.moveElements(
            [opened.element("Boundary_1")],
            { x: 300, y: 0 },
            opened.element("Task_A"),
            { attach: true },
        );

        expect(opened.element("Boundary_1").host?.id).toBe("Task_A");
        expect(diOrder(await opened.exported())).toEqual(["Task_C", "Task_A", "Boundary_1"]);
    });
});
