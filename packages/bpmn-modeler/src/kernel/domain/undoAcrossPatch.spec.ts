import { BpmnModdle } from "bpmn-moddle";
import { describe, expect, it } from "vitest";

import type { ModdleElement } from "@miragon/bpmn-modeler-diff/domain";

import { comparePeerChange, type PeerChange } from "./peerChange";
import {
    actionHoldings,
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
    properties: new Set(aspects.properties),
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
    ${options.order === "task-first" ? task + start : start + task}
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">${options.planeOrder === "edge-first" ? edge + shapes : shapes + edge}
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
    };
    const parse = async (xml: string) =>
        (await moddle.fromXML(xml, "bpmn:Definitions")).rootElement as unknown as ModdleElement;
    const change = comparePeerChange(await parse(text(live)), await parse(text(incoming)));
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
            "documentation, with every key of the element without an id it holds",
            { taskBody: "<bpmn:documentation>Notes</bpmn:documentation>" },
            [],
            [
                "Task_1#documentation",
                ...["id", "documentation", "extensionDefinitions", "extensionElements"].map(
                    (key) => `Task_1#bpmn:Documentation.${key}`,
                ),
                "Task_1#bpmn:Documentation.text",
                "Task_1#bpmn:Documentation.textFormat",
            ],
            [],
        ],
    ])("reports %s", async (_name, incoming, geometry, properties, cascade) => {
        const report = peerAspectsOf(await patchOf({}, incoming), new Set(cascade));

        expect(report).toEqual({
            kind: "complete",
            aspects: peer({ geometry, properties }),
        });
    });

    it.each<[string, Parameters<typeof text>[0], string]>([
        ["a reordered list", { order: "task-first" }, "Process_1.flowElements is reordered"],
        ["a reordered plane", { planeOrder: "edge-first" }, "Plane_1 is reordered"],
        [
            "a plane reordered before its last element",
            { planeOrder: "task-first" },
            "Plane_1 is reordered",
        ],
    ])("cannot report %s", async (_name, incoming, reason) => {
        expect(peerAspectsOf(await patchOf({}, incoming), new Set())).toEqual({
            kind: "incomplete",
            reason,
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

        expect(peerAspectsOf(change, new Set())).toEqual({ kind: "incomplete", reason });
    });

    it("reports a change inside an event's definition on the definition and on the list of the event that holds it", async () => {
        const timer = (body: string) =>
            `<bpmn:timerEventDefinition id="Timer_1">${body}</bpmn:timerEventDefinition>`;
        const change = await patchOf(
            { startBody: timer("") },
            { startBody: timer("<bpmn:timeDuration>PT1H</bpmn:timeDuration>") },
        );

        expect(peerAspectsOf(change, new Set())).toEqual({
            kind: "complete",
            aspects: peer({
                properties: [
                    "Timer_1#timeDuration",
                    ...[
                        "id",
                        "documentation",
                        "extensionDefinitions",
                        "extensionElements",
                        "body",
                    ].map((key) => `Timer_1#bpmn:Expression.${key}`),
                    "Start_1#eventDefinitions",
                ],
            }),
        });
    });

    it("reports a change of an element with an id inside one without by the type under the owner", async () => {
        const timer = (duration: string) =>
            `<bpmn:timerEventDefinition><bpmn:timeDuration id="Duration_1">${duration}</bpmn:timeDuration></bpmn:timerEventDefinition>`;
        const change = await patchOf({ startBody: timer("PT1H") }, { startBody: timer("PT2H") });

        expect(peerAspectsOf(change, new Set())).toEqual({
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

    it("reports every key of an element without an id inside the replaced one", async () => {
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
        const report = peerAspectsOf(change, new Set());

        expect(report.kind).toBe("complete");
        if (report.kind !== "complete") return;
        expect([...report.aspects.properties].map(String)).toEqual(
            expect.arrayContaining(["Timer_1#bpmn:Documentation.text"]),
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

        expect(peerAspectsOf(change, new Set())).toEqual({
            kind: "incomplete",
            reason: "documentation has an owner without an id",
        });
    });
});
