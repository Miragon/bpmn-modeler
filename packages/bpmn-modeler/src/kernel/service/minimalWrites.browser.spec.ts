import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it } from "vitest";

import { createModeler } from "../../composition/createModeler";
import { mountWithPanel, removeMounts } from "../../testing/surfaceMount";

const NS = `xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:color="http://www.omg.org/spec/BPMN/non-normative/color/1.0"`;

/** A pool with two lanes; Task_1 is neither the last flow element nor the last ref of Lane_1. */
const LANES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Participant_1" name="Orders" processRef="Process_1" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:laneSet id="LaneSet_1">
      <bpmn:lane id="Lane_1" name="Sales">
        <bpmn:flowNodeRef>StartEvent_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_2</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_2" name="Shipping">
        <bpmn:flowNodeRef>Task_3</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>EndEvent_1</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="StartEvent_1"><bpmn:outgoing>Flow_1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="Task_1"><bpmn:incoming>Flow_1</bpmn:incoming><bpmn:outgoing>Flow_2</bpmn:outgoing></bpmn:task>
    <bpmn:task id="Task_2" name="Check"><bpmn:incoming>Flow_2</bpmn:incoming><bpmn:outgoing>Flow_3</bpmn:outgoing></bpmn:task>
    <bpmn:task id="Task_3" name="Ship"><bpmn:incoming>Flow_3</bpmn:incoming><bpmn:outgoing>Flow_4</bpmn:outgoing></bpmn:task>
    <bpmn:endEvent id="EndEvent_1"><bpmn:incoming>Flow_4</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="StartEvent_1" targetRef="Task_1" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Task_2" />
    <bpmn:sequenceFlow id="Flow_3" sourceRef="Task_2" targetRef="Task_3" />
    <bpmn:sequenceFlow id="Flow_4" sourceRef="Task_3" targetRef="EndEvent_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Collaboration_1">
      <bpmndi:BPMNShape id="Participant_1_di" bpmnElement="Participant_1" isHorizontal="true"><dc:Bounds x="100" y="60" width="700" height="300" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_1_di" bpmnElement="Lane_1" isHorizontal="true"><dc:Bounds x="130" y="60" width="670" height="150" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_2_di" bpmnElement="Lane_2" isHorizontal="true"><dc:Bounds x="130" y="210" width="670" height="150" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="StartEvent_1_di" bpmnElement="StartEvent_1"><dc:Bounds x="180" y="117" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="260" y="95" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2"><dc:Bounds x="420" y="95" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_3_di" bpmnElement="Task_3"><dc:Bounds x="420" y="245" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="EndEvent_1_di" bpmnElement="EndEvent_1"><dc:Bounds x="600" y="267" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1"><di:waypoint x="216" y="135" /><di:waypoint x="260" y="135" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2"><di:waypoint x="360" y="135" /><di:waypoint x="420" y="135" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_3_di" bpmnElement="Flow_3"><di:waypoint x="470" y="175" /><di:waypoint x="470" y="245" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_4_di" bpmnElement="Flow_4"><di:waypoint x="520" y="285" /><di:waypoint x="600" y="285" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

/** LANES_XML with Lane_1's refs out of shape order, which stock bpmn-js rewrites in shape order. */
const LANES_OUT_OF_ORDER_XML = LANES_XML.replace(
    `<bpmn:flowNodeRef>StartEvent_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_2</bpmn:flowNodeRef>`,
    `<bpmn:flowNodeRef>Task_2</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>StartEvent_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_1</bpmn:flowNodeRef>`,
);

/**
 * A pool without lanes holding an expanded sub-process. Task_Labelled carries a
 * coloured label, Task_Empty the empty label stock bpmn-js leaves after a rename.
 */
const POOL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Participant_1" name="Orders" processRef="Process_1" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:task id="Task_1" name="Pick" />
    <bpmn:task id="Task_2" name="Pack" />
    <bpmn:subProcess id="SubProcess_1" name="Review">
      <bpmn:task id="Task_Inner" name="Inspect" />
    </bpmn:subProcess>
    <bpmn:task id="Task_Labelled" name="Coloured" />
    <bpmn:task id="Task_Empty" name="Plain" />
    <bpmn:textAnnotation id="Annotation_1"><bpmn:text>Note</bpmn:text></bpmn:textAnnotation>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Collaboration_1">
      <bpmndi:BPMNShape id="Participant_1_di" bpmnElement="Participant_1" isHorizontal="true"><dc:Bounds x="100" y="60" width="900" height="400" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="200" y="100" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2"><dc:Bounds x="360" y="100" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="SubProcess_1_di" bpmnElement="SubProcess_1" isExpanded="true"><dc:Bounds x="200" y="240" width="350" height="180" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Inner_di" bpmnElement="Task_Inner"><dc:Bounds x="240" y="290" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Labelled_di" bpmnElement="Task_Labelled"><dc:Bounds x="600" y="100" width="100" height="80" /><bpmndi:BPMNLabel color:color="#205022" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Empty_di" bpmnElement="Task_Empty"><dc:Bounds x="760" y="100" width="100" height="80" /><bpmndi:BPMNLabel /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Annotation_1_di" bpmnElement="Annotation_1"><dc:Bounds x="620" y="280" width="100" height="30" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

interface DiagramElement extends Shape {
    businessObject: {
        id: string;
        name?: string;
        $parent?: { id: string };
        lanes?: { id: string }[];
    };
}

interface Services {
    elementRegistry: { get(id: string): DiagramElement };
    modeling: {
        updateLabel(element: DiagramElement, text: string): void;
        moveElements(
            elements: DiagramElement[],
            delta: { x: number; y: number },
            target?: DiagramElement,
        ): void;
        removeElements(elements: DiagramElement[]): void;
        resizeLane(
            lane: DiagramElement,
            bounds: { x: number; y: number; width: number; height: number },
        ): void;
        addLane(lane: DiagramElement, location: "top" | "bottom"): DiagramElement;
    };
    commandStack: { undo(): void; redo(): void };
}

interface Opened {
    services: Services;
    /** The export right after opening, the text a bpmn-js save writes. */
    base: string;
    exported(): Promise<string>;
    element(id: string): DiagramElement;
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
    const get = (name: string) => handle.getService(name as never);
    const services: Services = {
        elementRegistry: get("elementRegistry") as Services["elementRegistry"],
        modeling: get("modeling") as Services["modeling"],
        commandStack: get("commandStack") as Services["commandStack"],
    };
    // A first export settles what bpmn-js writes for any opened file, such as the lane DI order.
    const settled = await handle.exportDiagram();
    await handle.loadDiagram(settled);
    return {
        services,
        base: await handle.exportDiagram(),
        exported: () => handle.exportDiagram(),
        element: (id) => services.elementRegistry.get(id),
    };
}

const semanticPart = (xml: string) => xml.slice(0, xml.indexOf("<bpmndi:BPMNDiagram"));
const diPart = (xml: string) => xml.slice(xml.indexOf("<bpmndi:BPMNDiagram"));
const sortedLines = (xml: string) => xml.split("\n").sort();
const labelCount = (xml: string) => xml.split("<bpmndi:BPMNLabel").length - 1;
const laneBlock = (xml: string, id: string) =>
    new RegExp(`<bpmn:lane id="${id}"[\\s\\S]*?</bpmn:lane>`).exec(xml)?.[0];
const shapeBlock = (xml: string, id: string) =>
    new RegExp(`<bpmndi:BPMNShape id="${id}_di"[\\s\\S]*?</bpmndi:BPMNShape>`).exec(xml)?.[0];

describe("a rename writes no label element of its own", () => {
    it.each(["Task_1", "SubProcess_1", "Participant_1"])(
        "writes none on the first rename of %s, its undo and its redo",
        async (id) => {
            const opened = await open(POOL_XML);
            const { modeling, commandStack } = opened.services;

            modeling.updateLabel(opened.element(id), "Renamed");
            const renamed = await opened.exported();
            commandStack.undo();
            const undone = await opened.exported();
            commandStack.redo();

            expect(labelCount(renamed)).toBe(labelCount(opened.base));
            expect(renamed).toContain('name="Renamed"');
            expect(undone).toBe(opened.base);
            expect(await opened.exported()).toBe(renamed);
        },
    );

    it.each(["Participant_1", "Lane_1"])("writes none on renaming %s with lanes", async (id) => {
        const opened = await open(LANES_XML);

        opened.services.modeling.updateLabel(opened.element(id), "Renamed");

        expect(labelCount(await opened.exported())).toBe(labelCount(opened.base));
    });

    it("keeps a label the file carries, with its colour, through a rename and its undo", async () => {
        const opened = await open(POOL_XML);
        const { modeling, commandStack } = opened.services;

        modeling.updateLabel(opened.element("Task_Labelled"), "Recoloured");
        const renamed = await opened.exported();
        commandStack.undo();

        expect(shapeBlock(renamed, "Task_Labelled")).toContain('color:color="#205022"');
        expect(await opened.exported()).toBe(opened.base);
    });

    it.each(["Task_Labelled", "Task_Empty"])(
        "gives back the label of %s when the undo restores a cleared name",
        async (id) => {
            const opened = await open(POOL_XML);
            const { modeling, commandStack } = opened.services;

            modeling.updateLabel(opened.element(id), "");
            commandStack.undo();

            expect(await opened.exported()).toBe(opened.base);
        },
    );
});

describe("a move inside the same parent keeps the element's place in the process", () => {
    it("keeps a task's place in a pool without lanes, and its undo gives back the text", async () => {
        const opened = await open(POOL_XML);

        opened.services.modeling.moveElements([opened.element("Task_1")], { x: 0, y: 20 });
        const moved = await opened.exported();
        opened.services.commandStack.undo();

        expect(semanticPart(moved)).toBe(semanticPart(opened.base));
        expect(await opened.exported()).toBe(opened.base);
    });

    it("keeps a task's place in its process and its lane, and its undo gives back the text", async () => {
        const opened = await open(LANES_XML);

        opened.services.modeling.moveElements([opened.element("Task_1")], { x: 0, y: 20 });
        const moved = await opened.exported();
        opened.services.commandStack.undo();
        const undone = await opened.exported();
        opened.services.commandStack.redo();

        expect(semanticPart(moved)).toBe(semanticPart(opened.base));
        expect(undone).toBe(opened.base);
        expect(await opened.exported()).toBe(moved);
    });

    it("keeps the places of several tasks moved together inside a lane", async () => {
        const opened = await open(LANES_XML);

        opened.services.modeling.moveElements(
            [opened.element("Task_1"), opened.element("Task_2")],
            { x: 0, y: 20 },
        );

        expect(semanticPart(await opened.exported())).toBe(semanticPart(opened.base));
    });

    it("keeps the order of lanes, flow elements and refs when the pool moves", async () => {
        const opened = await open(LANES_XML);

        opened.services.modeling.moveElements([opened.element("Participant_1")], { x: 40, y: 30 });
        const moved = await opened.exported();
        opened.services.commandStack.undo();

        expect(semanticPart(moved)).toBe(semanticPart(opened.base));
        expect(await opened.exported()).toBe(opened.base);
    });

    it("keeps every lane ref in place when a lane is resized", async () => {
        const opened = await open(LANES_OUT_OF_ORDER_XML);
        const lane = opened.element("Lane_2");

        opened.services.modeling.resizeLane(lane, {
            x: lane.x,
            y: lane.y,
            width: lane.width,
            height: lane.height + 40,
        });
        const resized = await opened.exported();
        opened.services.commandStack.undo();

        expect(semanticPart(resized)).toBe(semanticPart(opened.base));
        expect(await opened.exported()).toBe(opened.base);
    });

    it("keeps the other lanes' refs in place when a lane is added", async () => {
        const opened = await open(LANES_OUT_OF_ORDER_XML);

        opened.services.modeling.addLane(opened.element("Lane_2"), "bottom");
        const added = await opened.exported();
        opened.services.commandStack.undo();

        expect(laneBlock(added, "Lane_1")).toBe(laneBlock(opened.base, "Lane_1"));
        expect(laneBlock(added, "Lane_2")).toBe(laneBlock(opened.base, "Lane_2"));
        expect(await opened.exported()).toBe(opened.base);
    });
});

describe("a move into another parent still rewires it", () => {
    it("moves a task into the lane under its centre", async () => {
        const opened = await open(LANES_XML);
        const task = opened.element("Task_1");

        opened.services.modeling.moveElements([task], { x: 0, y: 150 });

        expect(task.businessObject.lanes?.map((lane) => lane.id)).toEqual(["Lane_2"]);
        const moved = await opened.exported();
        expect(moved).toMatch(
            /<bpmn:lane id="Lane_2"[^>]*>[\s\S]*<bpmn:flowNodeRef>Task_1<\/bpmn:flowNodeRef>[\s\S]*?<\/bpmn:lane>/,
        );
        opened.services.commandStack.undo();
        expect(task.businessObject.lanes?.map((lane) => lane.id)).toEqual(["Lane_1"]);
    });

    it("moves a task into a sub-process and back out to the pool", async () => {
        const opened = await open(POOL_XML);
        const task = opened.element("Task_1");
        const inner = opened.element("Task_Inner");

        opened.services.modeling.moveElements(
            [task],
            { x: 200, y: 200 },
            opened.element("SubProcess_1"),
        );
        opened.services.modeling.moveElements(
            [inner],
            { x: 0, y: 160 },
            opened.element("Participant_1"),
        );

        expect(task.businessObject.$parent?.id).toBe("SubProcess_1");
        expect(inner.businessObject.$parent?.id).toBe("Process_1");
        opened.services.commandStack.undo();
        opened.services.commandStack.undo();
        expect(task.businessObject.$parent?.id).toBe("Process_1");
        expect(inner.businessObject.$parent?.id).toBe("SubProcess_1");
    });

    it("deletes a task from a pool, and its undo gives back its lines and its DI", async () => {
        const opened = await open(POOL_XML);
        const task = opened.element("Task_2");

        opened.services.modeling.removeElements([task]);
        const deleted = await opened.exported();
        opened.services.commandStack.undo();
        const undone = await opened.exported();

        expect(deleted).not.toContain('id="Task_2"');
        expect(task.businessObject.$parent?.id).toBe("Process_1");
        expect(sortedLines(semanticPart(undone))).toEqual(sortedLines(semanticPart(opened.base)));
        expect(diPart(undone)).toBe(diPart(opened.base));
    });

    // Stock bpmn-js appends a restored element to its process; minimalWrites keeps places only within one parent.
    it.fails(
        "deletes a task from a pool, and its undo gives back its place in the process",
        async () => {
            const opened = await open(POOL_XML);

            opened.services.modeling.removeElements([opened.element("Task_2")]);
            opened.services.commandStack.undo();

            expect(await opened.exported()).toBe(opened.base);
        },
    );
});

describe("an unchanged round trip", () => {
    it.each([
        ["lanes", LANES_XML],
        ["pool", POOL_XML],
    ])("writes the %s fixture's bpmn-js text back byte for byte", async (_name, xml) => {
        const opened = await open(xml);

        expect(await opened.exported()).toBe(opened.base);
    });
});
