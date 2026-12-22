import { BpmnModdle } from "bpmn-moddle";
import { describe, expect, it } from "vitest";

import type { ModdleElement } from "@miragon/bpmn-modeler-diff/domain";

import { comparePeerChange, type PeerChange } from "./peerChange";
import {
    actionHoldings,
    laneMemberKey,
    type PatchCascade,
    type PeerAspects,
    peerAspectsOf,
    type StackAction,
    stepConflicts,
    trimmedHistory,
} from "./undoAcrossPatch";

const action = (
    command: string,
    held: readonly (readonly [key: string, id: string, ends?: readonly string[]])[],
    properties: StackAction["properties"] = [],
): StackAction => ({
    command,
    held: held.map(([key, id, ends = []]) => ({ key, id, ends })),
    properties,
});

const peer = (aspects: Partial<Record<keyof PeerAspects, readonly string[]>>): PeerAspects => ({
    existence: new Set(aspects.existence),
    geometry: new Set(aspects.geometry),
    joined: new Set(aspects.joined),
    properties: new Set(aspects.properties),
});

const cascadeOf = (cascade: Partial<Record<keyof PatchCascade, readonly string[]>> = {}) => ({
    placed: new Set(cascade.placed),
    redrawn: new Set(cascade.redrawn),
    joined: new Set(cascade.joined),
});

/** An action whose `key` element brings `ids` back with it and refers to `references`. */
const bringing = (
    command: string,
    key: string,
    id: string,
    ids: readonly string[],
    references: readonly string[] = [],
): StackAction => ({
    command,
    held: [{ key, id, ends: [], brings: () => ({ ids, references }) }],
    properties: [],
});

const conflicts = (actions: readonly StackAction[], aspects: PeerAspects): boolean =>
    stepConflicts(actions.map(actionHoldings), aspects);

describe("stepConflicts", () => {
    it.each<[string, readonly StackAction[], PeerAspects, boolean]>([
        [
            "our rename against the peer's rename of the same element",
            [
                action(
                    "element.updateLabel",
                    [["element", "Task_A"]],
                    [{ owner: "Task_A", key: "name", di: false }],
                ),
            ],
            peer({ properties: ["Task_A#name"] }),
            true,
        ],
        [
            "our rename against the peer's move of the same element",
            [
                action(
                    "element.updateLabel",
                    [["element", "Task_A"]],
                    [{ owner: "Task_A", key: "name", di: false }],
                ),
            ],
            peer({ geometry: ["Task_A"] }),
            false,
        ],
        [
            "our property against the peer's rename of the same element",
            [
                action(
                    "element.updateProperties",
                    [["element", "Task_C"]],
                    [{ owner: "Task_C", key: "jobPriority", di: false }],
                ),
            ],
            peer({ properties: ["Task_C#name"] }),
            false,
        ],
        [
            "our group label against the peer's change of its category value",
            [
                action(
                    "element.updateLabel",
                    [["element", "Group_1"]],
                    [{ owner: "CategoryValue_1", key: "value", di: false }],
                ),
            ],
            peer({ properties: ["CategoryValue_1#value"] }),
            true,
        ],
        [
            "our reconnect, which may take a condition, against the peer's condition on the flow",
            [
                action("connection.reconnect", [
                    ["connection", "Flow_1"],
                    ["newSource", "Task_B"],
                ]),
            ],
            peer({ properties: ["Flow_1#conditionExpression"] }),
            true,
        ],
        [
            "our reconnect, which may take a default flow, against the peer's default of the new source",
            [
                action("connection.reconnect", [
                    ["connection", "Flow_1"],
                    ["newSource", "Gateway_1"],
                ]),
            ],
            peer({ properties: ["Gateway_1#default"] }),
            true,
        ],
        [
            "our reconnect against the peer's rename of the flow",
            [
                action("connection.reconnect", [
                    ["connection", "Flow_1"],
                    ["newSource", "Task_B"],
                ]),
            ],
            peer({ properties: ["Flow_1#name"] }),
            false,
        ],
        [
            "our property of a DI element against the peer's move of its owner",
            [
                action(
                    "element.updateModdleProperties",
                    [["element", "Task_A"]],
                    [{ owner: "Task_A", key: "stroke", di: true }],
                ),
            ],
            peer({ geometry: ["Task_A"] }),
            true,
        ],
        [
            "a property command against the peer's delete of its element",
            [action("element.updateProperties", [["element", "Task_C"]])],
            peer({ existence: ["Task_C"] }),
            true,
        ],
        [
            "our move against the peer's move of the moved element",
            [action("shape.move", [["shape", "Task_B"]])],
            peer({ geometry: ["Task_B"] }),
            true,
        ],
        [
            "our move against the peer's rename of the moved element",
            [action("shape.move", [["shape", "Task_B"]])],
            peer({ properties: ["Task_B#name"] }),
            false,
        ],
        [
            "our move into a container against the peer's move of the container",
            [
                action("shape.move", [
                    ["shape", "Task_B"],
                    ["newParent", "Sub_1"],
                    ["oldParent", "Process_1"],
                ]),
            ],
            peer({ geometry: ["Sub_1"] }),
            true,
        ],
        [
            "our move out of a container against the peer's move of the container",
            [
                action("shape.move", [
                    ["shape", "Task_B"],
                    ["newParent", "Process_1"],
                    ["oldParent", "Sub_1"],
                ]),
            ],
            peer({ geometry: ["Sub_1"] }),
            true,
        ],
        [
            "our move inside a container against the peer's move of the container",
            [
                action("shape.move", [
                    ["shape", "Task_B"],
                    ["newParent", "Sub_1"],
                    ["oldParent", "Sub_1"],
                ]),
            ],
            peer({ geometry: ["Sub_1"] }),
            false,
        ],
        [
            "a move of several against the peer's move of the drop target, which each shape's move decides",
            [
                action("elements.move", [
                    ["shapes", "Task_B"],
                    ["newParent", "Sub_1"],
                ]),
            ],
            peer({ geometry: ["Sub_1"] }),
            false,
        ],
        [
            "a create against the peer's move of the parent it creates into",
            [
                action("shape.create", [
                    ["shape", "Task_N"],
                    ["parent", "Sub_1"],
                ]),
            ],
            peer({ geometry: ["Sub_1"] }),
            true,
        ],
        [
            "a create on a host against the peer's move of the host",
            [
                action("shape.create", [
                    ["shape", "Boundary_1"],
                    ["host", "Task_Z"],
                    ["parent", "Process_1"],
                ]),
            ],
            peer({ geometry: ["Task_Z"] }),
            true,
        ],
        [
            "a delete against the peer's move of its old parent",
            [
                action("shape.delete", [
                    ["shape", "Task_2"],
                    ["oldParent", "Pool_1"],
                ]),
            ],
            peer({ geometry: ["Pool_1"] }),
            true,
        ],
        [
            "a detach against the peer's move of the old host",
            [
                action("element.updateAttachment", [
                    ["shape", "Boundary_1"],
                    ["oldHost", "Task_Z"],
                ]),
            ],
            peer({ geometry: ["Task_Z"] }),
            true,
        ],
        [
            "an unknown command against the peer's move of a parent it names",
            [
                action("custom.place", [
                    ["shape", "Task_N"],
                    ["parent", "Sub_1"],
                ]),
            ],
            peer({ geometry: ["Sub_1"] }),
            true,
        ],
        [
            "a property command against the peer's move of a parent it names",
            [
                action(
                    "element.updateProperties",
                    [
                        ["element", "Task_B"],
                        ["parent", "Sub_1"],
                    ],
                    [{ owner: "Task_B", key: "name", di: false }],
                ),
            ],
            peer({ geometry: ["Sub_1"] }),
            false,
        ],
        [
            "a laid out connection against the peer's move of its source",
            [action("connection.layout", [["connection", "Flow_AB", ["Task_A", "Task_B"]]])],
            peer({ geometry: ["Task_A"] }),
            true,
        ],
        [
            "a deleted connection against the peer's move of its target",
            [action("connection.delete", [["connection", "Flow_DG", ["Task_D", "Task_G"]]])],
            peer({ geometry: ["Task_G"] }),
            true,
        ],
        [
            "a connection a property command names against the peer's move of its source",
            [
                action(
                    "element.updateProperties",
                    [
                        ["element", "Gateway_1"],
                        ["properties", "Flow_1", ["Gateway_1", "Task_1"]],
                    ],
                    [{ owner: "Gateway_1", key: "default", di: false }],
                ),
            ],
            peer({ geometry: ["Task_1"] }),
            false,
        ],
        [
            "a created shape against the peer's rename of it",
            [
                action("shape.create", [
                    ["shape", "Activity_1"],
                    ["parent", "Process_1"],
                ]),
            ],
            peer({ properties: ["Activity_1#name"] }),
            true,
        ],
        [
            "a created shape against the peer's move of another element its context names",
            [
                action("shape.create", [
                    ["shape", "Activity_1"],
                    ["position", "Task_1"],
                ]),
            ],
            peer({ geometry: ["Task_1"] }),
            false,
        ],
        [
            "a replace against the peer's rename of the replacement",
            [
                action("shape.replace", [
                    ["oldShape", "Task_R"],
                    ["newShape", "Task_R"],
                ]),
            ],
            peer({ properties: ["Task_R#name"] }),
            true,
        ],
        [
            "an append against the peer's rename of the source",
            [
                action("shape.append", [
                    ["source", "Task_E"],
                    ["shape", "Activity_1"],
                ]),
            ],
            peer({ properties: ["Task_E#name"] }),
            false,
        ],
        [
            "an append against the peer's move of the source",
            [
                action("shape.append", [
                    ["source", "Task_E"],
                    ["shape", "Activity_1"],
                ]),
            ],
            peer({ geometry: ["Task_E"] }),
            true,
        ],
        [
            "a created connection, its own ends cleared by an undo, against the peer's move of its source",
            [
                action("connection.create", [
                    ["connection", "Flow_2"],
                    ["source", "Task_E"],
                    ["target", "Activity_1"],
                ]),
            ],
            peer({ geometry: ["Task_E"] }),
            true,
        ],
        [
            "an id claim against the peer's move of the element",
            [action("id.updateClaim", [["element", "Task_A"]])],
            peer({ geometry: ["Task_A"] }),
            false,
        ],
        [
            "an id claim against an element of the peer's with that id",
            [
                action("id.updateClaim", [
                    ["element", "Task_A"],
                    ["id", "Task_Old"],
                ]),
            ],
            peer({ existence: ["Task_Old"] }),
            true,
        ],
        [
            "a lane update against the peer's change of the same node in the same lane",
            [
                action(
                    "lane.updateRefs",
                    [["updates", "Lane_A"]],
                    [{ owner: "Lane_A", key: laneMemberKey("Task_A"), di: false }],
                ),
            ],
            peer({ properties: ["Lane_A#flowNodeRef Task_A"] }),
            true,
        ],
        [
            "a lane update against the peer's change of another node in the same lane",
            [
                action(
                    "lane.updateRefs",
                    [["updates", "Lane_A"]],
                    [{ owner: "Lane_A", key: laneMemberKey("Task_A"), di: false }],
                ),
            ],
            peer({ properties: ["Lane_A#flowNodeRef Task_B"], joined: ["Lane_A", "Task_B"] }),
            false,
        ],
        [
            "a group membership update against the peer's rename of a member",
            [action("group.updateRefs", [["affectedFlowElements", "Task_B"]])],
            peer({ properties: ["Task_B#name"] }),
            false,
        ],
        [
            "an unknown command against the peer's rename of an element it names",
            [action("plugin.doSomething", [["anything", "Task_A"]])],
            peer({ properties: ["Task_A#name"] }),
            true,
        ],
        [
            "an unknown command against the peer's move of a connection end",
            [action("plugin.doSomething", [["anything", "Flow_AB", ["Task_A", "Task_B"]]])],
            peer({ geometry: ["Task_B"] }),
            true,
        ],
        [
            "an unknown command against the peer's change of an element it does not name",
            [action("plugin.doSomething", [["anything", "Task_A"]])],
            peer({ geometry: ["Task_F"], properties: ["Task_F#name"] }),
            false,
        ],
        [
            "a step of several actions, one of which conflicts",
            [
                action(
                    "element.updateLabel",
                    [["element", "End_1"]],
                    [{ owner: "End_1", key: "name", di: false }],
                ),
                action("shape.resize", [["shape", "End_1"]]),
            ],
            peer({ geometry: ["End_1"] }),
            true,
        ],
    ])("%s: %s", (_name, actions, aspects, expected) => {
        expect(conflicts(actions, aspects)).toBe(expected);
    });
});

describe("stepConflicts with an element the peer added, removed or replaced", () => {
    it.each<[string, readonly StackAction[], PeerAspects, boolean]>([
        [
            "our create against the peer's delete of the created shape",
            [action("shape.create", [["shape", "Task_N"]])],
            peer({ existence: ["Task_N"] }),
            true,
        ],
        [
            "our delete against the peer's shape with the id of its DI",
            [bringing("shape.delete", "shape", "Task_N", ["Task_N_di"])],
            peer({ existence: ["Task_N_di"] }),
            true,
        ],
        [
            "our delete of a sub-process against the peer's element with an id from inside it",
            [bringing("shape.delete", "shape", "Sub_1", ["Sub_1_di", "Task_In"])],
            peer({ existence: ["Task_In"] }),
            true,
        ],
        [
            "our create of a group against the peer's element in the group's new category value",
            [bringing("shape.create", "shape", "Group_1", ["CategoryValue_1"])],
            peer({ joined: ["CategoryValue_1"] }),
            true,
        ],
        [
            "our new error against the peer's event that names it",
            [
                {
                    ...action("element.updateModdleProperties", [["element", "Task_A"]]),
                    brings: () => ({ ids: ["Error_1"], references: [] }),
                },
            ],
            peer({ joined: ["Error_1"] }),
            true,
        ],
        [
            "our rename against the peer's element that names another",
            [action("element.updateLabel", [["element", "Task_A"]])],
            peer({ joined: ["Error_1"] }),
            false,
        ],
        [
            "our move of a sub-process against the peer's element with an id from inside it, which it joins",
            [bringing("shape.move", "shape", "Sub_1", ["Sub_1_di", "Task_In"])],
            peer({ existence: ["Task_In"] }),
            false,
        ],
        [
            "our rename against the peer's replace of the element",
            [
                action(
                    "element.updateLabel",
                    [["element", "Task_A"]],
                    [{ owner: "Task_A", key: "name", di: false }],
                ),
            ],
            peer({ existence: ["Task_A"], geometry: ["Task_A"] }),
            true,
        ],
        [
            "our create into a sub-process the peer removed",
            [
                action("shape.create", [
                    ["shape", "Task_N"],
                    ["parent", "Sub_1"],
                ]),
            ],
            peer({ existence: ["Sub_1"], geometry: ["Sub_1"] }),
            true,
        ],
        [
            "our create of a container the peer put something into",
            [action("shape.create", [["shape", "Sub_1"]])],
            peer({ joined: ["Sub_1"] }),
            true,
        ],
        [
            "our replace of a flow end the peer connected",
            [
                action("shape.replace", [
                    ["oldShape", "Task_A"],
                    ["newShape", "Task_A"],
                ]),
            ],
            peer({ joined: ["Task_A"] }),
            true,
        ],
        [
            "our move of a host the peer attached something to",
            [action("shape.move", [["shape", "Task_A"]])],
            peer({ joined: ["Task_A"] }),
            true,
        ],
        [
            "our resize of a container the peer took something from",
            [action("shape.resize", [["shape", "Sub_1"]])],
            peer({ joined: ["Sub_1"] }),
            true,
        ],
        [
            "our rename of a container the peer put something into",
            [
                action(
                    "element.updateLabel",
                    [["element", "Sub_1"]],
                    [{ owner: "Sub_1", key: "name", di: false }],
                ),
            ],
            peer({ joined: ["Sub_1"] }),
            false,
        ],
        [
            "our create beside the peer's element in the same container",
            [
                action("shape.create", [
                    ["shape", "Task_N"],
                    ["parent", "Sub_1"],
                ]),
            ],
            peer({ joined: ["Sub_1"] }),
            false,
        ],
        [
            "our move out of a container the peer put something into",
            [
                action("shape.move", [
                    ["shape", "Task_B"],
                    ["newParent", "Process_1"],
                    ["oldParent", "Sub_1"],
                ]),
            ],
            peer({ joined: ["Sub_1"] }),
            false,
        ],
        [
            "our flow between two elements the peer connected as well",
            [
                action("connection.create", [
                    ["connection", "Flow_N", ["Task_A", "Task_B"]],
                    ["source", "Task_A"],
                    ["target", "Task_B"],
                    ["parent", "Process_1"],
                ]),
            ],
            peer({ joined: ["Task_A", "Task_B", "Process_1"] }),
            false,
        ],
        [
            "our layout of a flow whose end the peer connected as well",
            [
                action("connection.reconnect", [
                    ["connection", "Flow_N", ["Task_A", "Task_B"]],
                    ["newSource", "Task_A"],
                ]),
            ],
            peer({ joined: ["Task_A"] }),
            false,
        ],
        [
            "a swap of the root the peer put something into",
            [
                action("canvas.updateRoot", [
                    ["newRoot", "Collaboration_1"],
                    ["oldRoot", "Process_1"],
                ]),
            ],
            peer({ joined: ["Process_1"] }),
            true,
        ],
        [
            "a swap for the root the peer put something into",
            [
                action("canvas.updateRoot", [
                    ["newRoot", "Collaboration_1"],
                    ["oldRoot", "Process_1"],
                ]),
            ],
            peer({ joined: ["Collaboration_1"] }),
            true,
        ],
        [
            "a swap of roots the peer left alone",
            [
                action("canvas.updateRoot", [
                    ["newRoot", "Collaboration_1"],
                    ["oldRoot", "Process_1"],
                ]),
            ],
            peer({ joined: ["Sub_1"] }),
            false,
        ],
    ])("%s: %s", (_name, actions, aspects, expected) => {
        expect(conflicts(actions, aspects)).toBe(expected);
    });
});

describe("stepConflicts with an element the peer replaced beside the one a step holds", () => {
    const replaced = peer({ existence: ["Task_1"], geometry: ["Task_1"] });

    it.each<[string, StackAction, boolean]>([
        [
            "a move of an event along its host",
            action("shape.move", [
                ["shape", "Boundary_1"],
                ["oldHost", "Task_1"],
                ["newHost", "Task_1"],
            ]),
            true,
        ],
        [
            "a move that stays in its container",
            action("shape.move", [
                ["shape", "Task_2"],
                ["oldParent", "Task_1"],
                ["newParent", "Task_1"],
            ]),
            true,
        ],
        [
            "a label edit whose command names the container",
            action("element.updateLabel", [
                ["element", "Task_2"],
                ["parent", "Task_1"],
            ]),
            true,
        ],
        [
            "a delete of an event that refers to it",
            bringing("shape.delete", "shape", "Undo_1", ["Undo_1_di"], ["Task_1"]),
            true,
        ],
        [
            "a move of an element that refers to it, which stays on the canvas",
            bringing("shape.move", "shape", "Undo_1", ["Undo_1_di"], ["Task_1"]),
            false,
        ],
        [
            "a property whose value refers to it",
            {
                ...action("element.updateProperties", [["element", "Undo_1"]]),
                brings: () => ({ ids: ["Definition_1"], references: ["Task_1"] }),
            },
            true,
        ],
    ])("%s: conflicts %s", (_name, stacked, expected) => {
        expect(conflicts([stacked], replaced)).toBe(expected);
    });

    it("keeps a delete whose element refers to one the peer moved or renamed", () => {
        const deleted = bringing("shape.delete", "shape", "Undo_1", [], ["Task_1"]);
        const changed = peer({
            geometry: ["Task_1"],
            joined: ["Task_1"],
            properties: ["Task_1#name"],
        });

        expect(conflicts([deleted], changed)).toBe(false);
    });
});

describe("actionHoldings", () => {
    it.each<[string, StackAction, string[]]>([
        [
            "a move inside a container holds the moved shape only",
            action("shape.move", [
                ["shape", "Task_B"],
                ["newParent", "Sub_1"],
                ["oldParent", "Sub_1"],
            ]),
            ["Task_B"],
        ],
        [
            "a move of several holds the moved shapes, not the drop target",
            action("elements.move", [
                ["shapes", "Task_B"],
                ["newParent", "Sub_1"],
            ]),
            ["Task_B"],
        ],
        [
            "a move into a container holds both containers",
            action("shape.move", [
                ["shape", "Task_B"],
                ["newParent", "Sub_1"],
                ["oldParent", "Process_1"],
            ]),
            ["Task_B", "Sub_1", "Process_1"],
        ],
        [
            "a move inside a container that leaves a host holds the host, not the container",
            action("shape.move", [
                ["shape", "Boundary_1"],
                ["newParent", "Sub_1"],
                ["oldParent", "Sub_1"],
                ["oldHost", "Task_Z"],
            ]),
            ["Boundary_1", "Task_Z"],
        ],
    ])("%s", (_name, stacked, geometry) => {
        expect([...actionHoldings(stacked).geometry].sort()).toEqual([...geometry].sort());
    });
});

describe("trimmedHistory", () => {
    const step = (id: string, undoable: boolean) => ({
        holdings: [actionHoldings(action("shape.move", [["shape", id]]))],
        undoable,
    });

    it.each<
        [
            string,
            readonly ReturnType<typeof step>[],
            readonly string[],
            { dropUndo: number; dropRedo: number },
        ]
    >([
        [
            "nothing conflicts",
            [step("A", true), step("B", true), step("C", false)],
            ["F"],
            { dropUndo: 0, dropRedo: 0 },
        ],
        [
            "the newest undo step conflicts: every undo step goes",
            [step("A", true), step("B", true), step("C", false)],
            ["B"],
            { dropUndo: 2, dropRedo: 0 },
        ],
        [
            "an older undo step conflicts: it and the older ones go",
            [step("A", true), step("B", true), step("C", true)],
            ["A"],
            { dropUndo: 1, dropRedo: 0 },
        ],
        [
            "two undo steps conflict: the cut is at the newer one",
            [step("A", true), step("B", true), step("C", true)],
            ["A", "B"],
            { dropUndo: 2, dropRedo: 0 },
        ],
        [
            "the first redo step conflicts: every redo step goes",
            [step("A", true), step("B", false), step("C", false)],
            ["B"],
            { dropUndo: 0, dropRedo: 2 },
        ],
        [
            "a later redo step conflicts: it and the later ones go",
            [step("A", true), step("B", false), step("C", false), step("D", false)],
            ["C"],
            { dropUndo: 0, dropRedo: 2 },
        ],
        [
            "both sides conflict",
            [step("A", true), step("B", true), step("C", false), step("D", false)],
            ["A", "D"],
            { dropUndo: 1, dropRedo: 1 },
        ],
    ])("%s", (_name, steps, geometry, expected) => {
        expect(trimmedHistory(steps, peer({ geometry }))).toEqual(expected);
    });
});

const NS =
    'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" ' +
    'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" ' +
    'xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" ' +
    'xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';

const text = (options: {
    startName?: string;
    taskX?: number;
    flowY?: number;
    labelX?: number;
    order?: "start-first" | "task-first";
    planeOrder?: "shapes-first" | "edge-first" | "task-first";
    startBody?: string;
    taskBody?: string;
    /** Another task with this id, and whether the lane lists it. */
    added?: string;
    addedBody?: string;
    error?: string;
    lane?: readonly string[];
}) => {
    const start = `<bpmn:startEvent id="Start_1" name="${options.startName ?? "Start"}">${options.startBody ?? ""}</bpmn:startEvent>`;
    const task = `<bpmn:task id="Task_1" name="Task">${options.taskBody ?? ""}</bpmn:task>`;
    const startShape = `
      <bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1">
        <dc:Bounds x="100" y="100" width="36" height="36" />
        <bpmndi:BPMNLabel><dc:Bounds x="${options.labelX ?? 106}" y="143" width="24" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>`;
    const taskShape = `
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">
        <dc:Bounds x="${options.taskX ?? 200}" y="78" width="100" height="80" />
      </bpmndi:BPMNShape>`;
    const shapes =
        options.planeOrder === "task-first" ? taskShape + startShape : startShape + taskShape;
    const edge = `
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint x="136" y="${options.flowY ?? 118}" />
        <di:waypoint x="200" y="${options.flowY ?? 118}" />
      </bpmndi:BPMNEdge>`;
    return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    ${options.lane ? `<bpmn:laneSet id="LaneSet_1"><bpmn:lane id="Lane_1">${options.lane.map((id) => `<bpmn:flowNodeRef>${id}</bpmn:flowNodeRef>`).join("")}</bpmn:lane></bpmn:laneSet>` : ""}
    ${options.order === "task-first" ? task + start : start + task}
    ${options.added ? `<bpmn:task id="${options.added}">${options.addedBody ?? ""}</bpmn:task>` : ""}
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_1" />
  </bpmn:process>
  ${options.error ? `<bpmn:error id="${options.error}" />` : ""}
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">${options.planeOrder === "edge-first" ? edge + shapes : shapes + edge}
      ${options.added ? `<bpmndi:BPMNShape id="${options.added}_di" bpmnElement="${options.added}"><dc:Bounds x="400" y="78" width="100" height="80" /></bpmndi:BPMNShape>` : ""}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
};

async function patchOf(
    live: Parameters<typeof text>[0],
    incoming: Parameters<typeof text>[0],
): Promise<Extract<PeerChange, { kind: "patch" }>> {
    const moddle = BpmnModdle() as unknown as {
        fromXML(xml: string, type: string): Promise<{ rootElement: unknown }>;
        create(type: string): ModdleElement;
    };
    const parse = async (xml: string) =>
        (await moddle.fromXML(xml, "bpmn:Definitions")).rootElement as unknown as ModdleElement;
    const change = comparePeerChange(await parse(text(live)), await parse(text(incoming)), (type) =>
        moddle.create(type),
    );
    if (change.kind !== "patch") throw new Error(change.reason);
    return change;
}

describe("peerAspectsOf", () => {
    it.each<
        [
            string,
            Parameters<typeof text>[0],
            readonly string[],
            readonly string[],
            readonly string[],
        ]
    >([
        ["a rename", { startName: "Begin" }, [], ["Start_1#name"], []],
        ["a move", { taskX: 240 }, ["Task_1"], [], []],
        ["changed waypoints", { flowY: 120 }, ["Flow_1"], [], []],
        ["a moved label", { labelX: 110 }, ["Start_1"], [], []],
        ["a re-placed label the patch reports", {}, ["Task_1"], [], ["Task_1"]],
        [
            "documentation, with the type of the element without an id it puts in place",
            { taskBody: "<bpmn:documentation>Notes</bpmn:documentation>" },
            [],
            ["Task_1#documentation", "Task_1#bpmn:Documentation"],
            [],
        ],
    ])("reports %s", async (_name, incoming, geometry, properties, cascade) => {
        const report = peerAspectsOf(await patchOf({}, incoming), cascadeOf({ placed: cascade }));

        expect(report).toEqual({
            kind: "complete",
            aspects: peer({ geometry, properties }),
        });
    });

    it.each<[string, Parameters<typeof text>[0]]>([
        ["a reordered list", { order: "task-first" }],
        ["a reordered plane", { planeOrder: "edge-first" }],
    ])("reports nothing of %s, which conflicts with no step", async (_name, incoming) => {
        expect(peerAspectsOf(await patchOf({}, incoming), cascadeOf())).toEqual({
            kind: "complete",
            aspects: peer({}),
        });
    });

    it.each<
        [string, Parameters<typeof text>[0], Parameters<typeof text>[0], Parameters<typeof peer>[0]]
    >([
        [
            "an added element with its DI, and its lane",
            { lane: ["Start_1"] },
            { lane: ["Start_1", "Task_2"], added: "Task_2" },
            {
                existence: ["Task_2", "Task_2_di"],
                geometry: ["Task_2", "Task_2_di"],
                joined: ["Lane_1"],
            },
        ],
        [
            "a removed element with its DI, and its lane",
            { lane: ["Start_1", "Task_2"], added: "Task_2" },
            { lane: ["Start_1"] },
            {
                existence: ["Task_2", "Task_2_di"],
                geometry: ["Task_2", "Task_2_di"],
                joined: ["Lane_1", "Task_2"],
                properties: ["Lane_1#flowNodeRef Task_2"],
            },
        ],
        [
            "the flow node a lane takes and the one it gives up, not the one that stays",
            { lane: ["Start_1", "Task_1"], added: "Task_2" },
            { lane: ["Task_1", "Task_2"], added: "Task_2" },
            {
                joined: ["Lane_1", "Start_1", "Task_2"],
                properties: ["Lane_1#flowNodeRef Start_1", "Lane_1#flowNodeRef Task_2"],
            },
        ],
        [
            "every flow node of an added lane",
            {},
            { lane: ["Start_1", "Task_1"] },
            {
                existence: ["LaneSet_1", "Lane_1"],
                geometry: ["LaneSet_1", "Lane_1"],
                joined: ["Start_1", "Task_1"],
            },
        ],
        [
            "every flow node of a removed lane",
            { lane: ["Start_1", "Task_1"] },
            {},
            {
                existence: ["LaneSet_1", "Lane_1"],
                geometry: ["LaneSet_1", "Lane_1"],
                joined: ["Start_1", "Task_1"],
            },
        ],
    ])("reports %s", async (_name, live, incoming, aspects) => {
        expect(peerAspectsOf(await patchOf(live, incoming), cascadeOf())).toEqual({
            kind: "complete",
            aspects: peer(aspects),
        });
    });

    it.each<[string, Parameters<typeof text>[0], Parameters<typeof text>[0], string[]]>([
        [
            "a property names",
            { startBody: '<bpmn:errorEventDefinition id="Definition_1" />', error: "Error_1" },
            {
                startBody: '<bpmn:errorEventDefinition id="Definition_1" errorRef="Error_1" />',
                error: "Error_1",
            },
            ["Error_1"],
        ],
        [
            "a definition without an id names",
            { error: "Error_1" },
            { startBody: '<bpmn:errorEventDefinition errorRef="Error_1" />', error: "Error_1" },
            ["Error_1"],
        ],
        [
            "an added element names",
            { error: "Error_1" },
            {
                error: "Error_1",
                added: "Task_2",
                addedBody:
                    '<bpmn:standardLoopCharacteristics id="Loop_1" /><bpmn:property id="Property_1" itemSubjectRef="Error_1" />',
            },
            ["Error_1"],
        ],
    ])("reports what %s as joined", async (_name, live, incoming, joined) => {
        const report = peerAspectsOf(await patchOf(live, incoming), cascadeOf());

        expect(report.kind === "complete" && [...report.aspects.joined]).toEqual(joined);
    });

    it("reports what the canvas patch drew anew, placed anew and joined", async () => {
        const cascade = cascadeOf({
            placed: ["Start_1"],
            redrawn: ["Flow_1"],
            joined: ["Process_1"],
        });

        expect(peerAspectsOf(await patchOf({}, {}), cascade)).toEqual({
            kind: "complete",
            aspects: peer({
                existence: ["Flow_1"],
                geometry: ["Start_1", "Flow_1"],
                joined: ["Process_1"],
            }),
        });
    });

    it.each<[string, Parameters<typeof text>[0], (edit: Record<string, unknown>) => void, string]>([
        [
            "a rename of an element without an id",
            { startName: "Begin" },
            (edit) => Object.assign(edit.element as object, { id: undefined }),
            "a name edit has no id",
        ],
        [
            "a move of a DI element that draws nothing",
            { taskX: 240 },
            (edit) => Object.assign(edit.di as object, { bpmnElement: undefined }),
            "a bounds edit has no id",
        ],
    ])("cannot report %s", async (_name, incoming, strip, reason) => {
        const change = await patchOf({}, incoming);
        strip(change.edits[0] as unknown as Record<string, unknown>);

        expect(peerAspectsOf(change, cascadeOf())).toEqual({ kind: "incomplete", reason });
    });

    it("reports a change inside an event's definition on the definition and on the list of the event that holds it", async () => {
        const timer = (body: string) =>
            `<bpmn:timerEventDefinition id="Timer_1">${body}</bpmn:timerEventDefinition>`;
        const change = await patchOf(
            { startBody: timer("") },
            { startBody: timer("<bpmn:timeDuration>PT1H</bpmn:timeDuration>") },
        );

        expect(peerAspectsOf(change, cascadeOf())).toEqual({
            kind: "complete",
            aspects: peer({
                properties: [
                    "Timer_1#timeDuration",
                    "Timer_1#bpmn:Expression",
                    "Start_1#eventDefinitions",
                ],
            }),
        });
    });

    it("reports a change of an element with an id inside one without by the type under the owner", async () => {
        const timer = (duration: string) =>
            `<bpmn:timerEventDefinition><bpmn:timeDuration id="Duration_1">${duration}</bpmn:timeDuration></bpmn:timerEventDefinition>`;
        const change = await patchOf({ startBody: timer("PT1H") }, { startBody: timer("PT2H") });

        expect(peerAspectsOf(change, cascadeOf())).toEqual({
            kind: "complete",
            aspects: peer({
                properties: [
                    "Duration_1#body",
                    "Start_1#bpmn:TimerEventDefinition.timeDuration",
                    "Start_1#eventDefinitions",
                ],
            }),
        });
    });

    it("reports the type of every element without an id inside the replaced one", async () => {
        const timer = (duration: string) =>
            `<bpmn:timerEventDefinition id="Timer_1">${duration}</bpmn:timerEventDefinition>`;
        const change = await patchOf(
            { startBody: timer("") },
            {
                startBody: timer(
                    "<bpmn:timeDuration><bpmn:documentation>Why</bpmn:documentation></bpmn:timeDuration>",
                ),
            },
        );
        const report = peerAspectsOf(change, cascadeOf());

        expect(report.kind).toBe("complete");
        if (report.kind !== "complete") return;
        expect([...report.aspects.properties].map(String)).toEqual(
            expect.arrayContaining(["Timer_1#bpmn:Expression", "Timer_1#bpmn:Documentation"]),
        );
    });

    it("cannot report a property whose owner has no id", async () => {
        const change = await patchOf(
            {},
            { taskBody: "<bpmn:documentation>Notes</bpmn:documentation>" },
        );
        Object.assign(change.edits[0]!, {
            keys: [{ owner: { $type: "bpmn:Task" }, key: "documentation" }],
        });

        expect(peerAspectsOf(change, cascadeOf())).toEqual({
            kind: "incomplete",
            reason: "documentation has an owner without an id",
        });
    });
});
