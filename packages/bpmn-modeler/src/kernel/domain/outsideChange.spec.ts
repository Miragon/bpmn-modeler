import { BpmnModdle } from "bpmn-moddle";
import { describe, expect, it } from "vitest";

import type { ModdleElement } from "@miragon/bpmn-modeler-diff/domain";

import { NESTED_POOL_XML } from "../../__fixtures__/peerPatchXml";
import { type OutsideChange, outsideChangeBetween } from "./outsideChange";

async function parsed(xml: string): Promise<ModdleElement> {
    const { rootElement } = await BpmnModdle().fromXML(xml);
    return rootElement as unknown as ModdleElement;
}

type Edit = readonly [from: string | RegExp, to: string];

function edited(xml: string, ...edits: Edit[]): string {
    return edits.reduce((text, [from, to]) => {
        const next = text.replace(from, to);
        expect(next, String(from)).not.toBe(text);
        return next;
    }, xml);
}

async function change(...edits: Edit[]): Promise<OutsideChange> {
    return outsideChangeBetween(
        await parsed(NESTED_POOL_XML),
        await parsed(edited(NESTED_POOL_XML, ...edits)),
    );
}

const only = (part: Partial<OutsideChange>): OutsideChange => ({
    created: [],
    changed: [],
    removed: [],
    ...part,
});

const NEW_TASK: Edit = [
    '<bpmn:endEvent id="End_1"',
    '<bpmn:task id="Task_New" /><bpmn:endEvent id="End_1"',
];
const NEW_TASK_DI: Edit = [
    '<bpmndi:BPMNShape id="Task_2_di"',
    '<bpmndi:BPMNShape id="Task_New_di" bpmnElement="Task_New"><dc:Bounds x="900" y="380" width="100" height="80" /></bpmndi:BPMNShape><bpmndi:BPMNShape id="Task_2_di"',
];

describe("outsideChangeBetween", () => {
    it("finds nothing between equal texts", async () => {
        const same = await parsed(NESTED_POOL_XML);
        expect(outsideChangeBetween(same, await parsed(NESTED_POOL_XML))).toEqual(only({}));
    });

    it.each<{ name: string; edit: Edit; id: string }>([
        { name: "a name", edit: ['name="First"', 'name="Changed"'], id: "Task_1" },
        { name: "a lane's name", edit: ['name="Lower"', 'name="Below"'], id: "Lane_B" },
        { name: "a pool's name", edit: ['name="Pool"', 'name="Firm"'], id: "Pool_1" },
        {
            name: "a process attribute, on its pool",
            edit: ['isExecutable="true"', 'isExecutable="false"'],
            id: "Pool_1",
        },
        {
            name: "documentation",
            edit: [
                '<bpmn:task id="Task_In" name="Inside" />',
                '<bpmn:task id="Task_In" name="Inside"><bpmn:documentation>Why</bpmn:documentation></bpmn:task>',
            ],
            id: "Task_In",
        },
        {
            name: "a foreign attribute",
            edit: ['name="Second"', 'name="Second" camunda:asyncBefore="true"'],
            id: "Task_2",
        },
        {
            name: "an event definition, on its event",
            edit: [
                '<bpmn:timerEventDefinition id="Timer_1" />',
                '<bpmn:timerEventDefinition id="Timer_1"><bpmn:timeDuration>PT1H</bpmn:timeDuration></bpmn:timerEventDefinition>',
            ],
            id: "Boundary_1",
        },
        {
            name: "a removed event definition",
            edit: ['<bpmn:timerEventDefinition id="Timer_1" />', ""],
            id: "Boundary_1",
        },
        {
            name: "bounds",
            edit: [
                '<dc:Bounds x="400" y="380" width="100"',
                '<dc:Bounds x="410" y="380" width="100"',
            ],
            id: "Task_2",
        },
        {
            name: "waypoints",
            edit: [
                '<di:waypoint x="500" y="420" />',
                '<di:waypoint x="500" y="420" /><di:waypoint x="540" y="440" />',
            ],
            id: "Flow_5",
        },
        {
            name: "a label's place, on its element",
            edit: ['<dc:Bounds x="777" y="445"', '<dc:Bounds x="790" y="460"'],
            id: "End_1",
        },
        {
            name: "a colour",
            edit: [
                'bpmnElement="Task_2"',
                'bpmnElement="Task_2" xmlns:color="http://www.omg.org/spec/BPMN/non-normative/color/1.0" color:background-color="#ff0000"',
            ],
            id: "Task_2",
        },
        {
            name: "another type",
            edit: ['<bpmn:task id="Task_In"', '<bpmn:userTask id="Task_In"'],
            id: "Task_In",
        },
        {
            name: "an element on a collapsed sub-process's plane",
            edit: ['name="Hidden inside"', 'name="Seen inside"'],
            id: "Task_C",
        },
    ])("tells $name changed", async ({ edit, id }) => {
        expect(await change(edit)).toEqual(only({ changed: [id] }));
    });

    it("tells a flow with another end changed, not the elements it left or reached", async () => {
        const found = await change(
            ['sourceRef="Gateway_1" targetRef="Task_2"', 'sourceRef="Gateway_1" targetRef="End_1"'],
            ["<bpmn:incoming>Flow_4</bpmn:incoming>", ""],
        );
        expect(found).toEqual(only({ changed: ["Flow_4"] }));
    });

    it("tells an element moved to another parent changed, not the parents", async () => {
        const inside = '<bpmn:task id="Task_In" name="Inside" />';
        const found = await change(
            [inside, ""],
            ['<bpmn:endEvent id="End_1"', `${inside}<bpmn:endEvent id="End_1"`],
        );
        expect(found).toEqual(only({ changed: ["Task_In"] }));
    });

    it("tells no lane changed for the elements that move between lanes", async () => {
        const found = await change(["<bpmn:flowNodeRef>End_1</bpmn:flowNodeRef>", ""]);
        expect(found).toEqual(only({}));
    });

    it("tells a created element, not its container", async () => {
        expect(await change(NEW_TASK, NEW_TASK_DI)).toEqual(only({ created: ["Task_New"] }));
    });

    it("passes over an element nothing draws", async () => {
        expect(await change(NEW_TASK)).toEqual(only({}));
    });

    it("tells an element that only now gets a drawing created", async () => {
        const [without, withIt] = await Promise.all([
            parsed(edited(NESTED_POOL_XML, NEW_TASK)),
            parsed(edited(NESTED_POOL_XML, NEW_TASK, NEW_TASK_DI)),
        ]);
        expect(outsideChangeBetween(without, withIt)).toEqual(only({ created: ["Task_New"] }));
    });

    it("tells where a removed shape was drawn, on its own plane, and no removed flow", async () => {
        const [full, less] = await Promise.all([
            parsed(edited(NESTED_POOL_XML, NEW_TASK, NEW_TASK_DI)),
            parsed(NESTED_POOL_XML),
        ]);
        expect(outsideChangeBetween(full, less)).toEqual(
            only({
                removed: [
                    {
                        id: "Task_New",
                        plane: "Collaboration_1",
                        bounds: { x: 900, y: 380, width: 100, height: 80 },
                    },
                ],
            }),
        );
        const flowless = await change(
            [/<bpmn:sequenceFlow id="Flow_6"[^>]*>/, ""],
            [/<bpmndi:BPMNEdge id="Flow_6_di"[\s\S]*?<\/bpmndi:BPMNEdge>/, ""],
        );
        expect(flowless).toEqual(only({}));
    });

    it("passes over what another writer spells otherwise", async () => {
        const found = await change(
            [' isMarkerVisible="true"', ""],
            ['id="Task_1_di"', 'id="Shape_77"'],
            ['id="Definitions_1"', 'id="Definitions_9"'],
        );
        expect(found).toEqual(only({}));
    });

    it("tells a group changed when its category value is", async () => {
        const group = (value: string): string =>
            edited(
                NESTED_POOL_XML,
                [
                    '<bpmn:process id="Process_1"',
                    `<bpmn:category id="Category_1"><bpmn:categoryValue id="Value_1" value="${value}" /></bpmn:category><bpmn:process id="Process_1"`,
                ],
                [
                    '<bpmn:task id="Task_1"',
                    '<bpmn:group id="Group_1" categoryValueRef="Value_1" /><bpmn:task id="Task_1"',
                ],
                [
                    '<bpmndi:BPMNShape id="Task_2_di"',
                    '<bpmndi:BPMNShape id="Group_1_di" bpmnElement="Group_1"><dc:Bounds x="900" y="80" width="90" height="80" /></bpmndi:BPMNShape><bpmndi:BPMNShape id="Task_2_di"',
                ],
            );
        const found = outsideChangeBetween(await parsed(group("Old")), await parsed(group("New")));
        expect(found).toEqual(only({ changed: ["Group_1"] }));
    });
});
