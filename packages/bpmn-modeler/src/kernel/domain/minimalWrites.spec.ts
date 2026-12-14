import { describe, expect, it } from "vitest";

import {
    isBareElement,
    labelAfterRename,
    type RenameStep,
    type SemanticElement,
    semanticParentFor,
    withoutUnchangedLanes,
} from "./minimalWrites";

const SUPER_TYPES: Record<string, readonly string[]> = {
    "bpmn:Task": ["bpmn:FlowElement"],
    "bpmn:SequenceFlow": ["bpmn:FlowElement"],
    "bpmn:TextAnnotation": ["bpmn:Artifact"],
};

interface Node extends SemanticElement {
    $parent?: unknown;
    processRef?: unknown;
    laneSets?: unknown[];
    childLaneSet?: unknown;
}

function node(type: string, properties: Partial<Node> = {}): Node {
    return {
        ...properties,
        $instanceOf: (asked: string) => asked === type || !!SUPER_TYPES[type]?.includes(asked),
    };
}

/** Builds a label as moddle does: `$` members and references are not enumerable. */
function label(set: { bounds?: object; labelStyle?: object; attrs?: object } = {}): object {
    const element = {};
    Object.defineProperty(element, "$type", { value: "bpmndi:BPMNLabel", enumerable: true });
    Object.defineProperty(element, "$attrs", { value: { ...set.attrs } });
    Object.defineProperty(element, "$parent", { writable: true, value: undefined });
    if (set.bounds) Object.assign(element, { bounds: set.bounds });
    if (set.labelStyle) Object.defineProperty(element, "labelStyle", { value: set.labelStyle });
    return element;
}

describe("isBareElement", () => {
    it.each([
        { name: "a fresh label", element: label(), bare: true },
        { name: "a label with bounds", element: label({ bounds: {} }), bare: false },
        { name: "a label with a style reference", element: label({ labelStyle: {} }), bare: false },
        {
            name: "a label with a foreign attribute",
            element: label({ attrs: { "color:color": "#205022" } }),
            bare: false,
        },
    ])("calls $name bare: $bare", ({ element, bare }) => {
        expect(isBareElement(element)).toBe(bare);
    });
});

describe("labelAfterRename", () => {
    const fresh = label();
    const kept = label({ bounds: {} });
    const coloured = label({ attrs: { "color:color": "#205022" } });

    it.each<{
        name: string;
        step: RenameStep;
        before: object | undefined;
        now: object | undefined;
        expected: object | undefined;
    }>([
        {
            name: "drops a bare label a rename added",
            step: "executed",
            before: undefined,
            now: fresh,
            expected: undefined,
        },
        {
            name: "keeps a label the element had",
            step: "executed",
            before: fresh,
            now: fresh,
            expected: fresh,
        },
        {
            name: "keeps a label with bounds that appeared",
            step: "executed",
            before: undefined,
            now: kept,
            expected: kept,
        },
        {
            name: "keeps no label when none came",
            step: "executed",
            before: undefined,
            now: undefined,
            expected: undefined,
        },
        {
            name: "keeps the removal of a cleared name's label",
            step: "executed",
            before: coloured,
            now: undefined,
            expected: undefined,
        },
        {
            name: "drops a bare label an undo added",
            step: "reverted",
            before: undefined,
            now: fresh,
            expected: undefined,
        },
        {
            name: "gives back a coloured label an undo replaced",
            step: "reverted",
            before: coloured,
            now: fresh,
            expected: coloured,
        },
        {
            name: "gives back a label an undo left out",
            step: "reverted",
            before: kept,
            now: undefined,
            expected: kept,
        },
    ])("$name", ({ step, before, now, expected }) => {
        expect(labelAfterRename(step, before, now)).toBe(expected);
    });
});

describe("semanticParentFor", () => {
    const laneSet = node("bpmn:LaneSet");
    const process = node("bpmn:Process", { laneSets: [laneSet] });
    const participant = node("bpmn:Participant", { processRef: process });
    const otherProcess = node("bpmn:Process", { laneSets: [] });
    const otherParticipant = node("bpmn:Participant", { processRef: otherProcess });
    const subProcess = node("bpmn:SubProcess");
    const childLaneSet = node("bpmn:LaneSet");
    const parentLane = node("bpmn:Lane", { childLaneSet });
    const collaboration = node("bpmn:Collaboration");
    const processless = node("bpmn:Participant");
    const laneless = node("bpmn:Participant", { processRef: node("bpmn:Process") });

    it.each<{ name: string; element: Node; newParent: Node | null | undefined; expected: unknown }>(
        [
            {
                name: "a task staying in its pool's process",
                element: node("bpmn:Task", { $parent: process }),
                newParent: participant,
                expected: process,
            },
            {
                name: "a flow staying in its pool's process",
                element: node("bpmn:SequenceFlow", { $parent: process }),
                newParent: participant,
                expected: process,
            },
            {
                name: "an annotation staying in its pool's process",
                element: node("bpmn:TextAnnotation", { $parent: process }),
                newParent: participant,
                expected: process,
            },
            {
                name: "a lane staying in its pool's lane set",
                element: node("bpmn:Lane", { $parent: laneSet }),
                newParent: participant,
                expected: laneSet,
            },
            {
                name: "a lane staying in its parent lane",
                element: node("bpmn:Lane", { $parent: childLaneSet }),
                newParent: parentLane,
                expected: childLaneSet,
            },
            {
                name: "a task moving to another pool",
                element: node("bpmn:Task", { $parent: process }),
                newParent: otherParticipant,
                expected: otherParticipant,
            },
            {
                name: "a lane moving to another pool",
                element: node("bpmn:Lane", { $parent: laneSet }),
                newParent: otherParticipant,
                expected: otherParticipant,
            },
            {
                name: "a task moving into a sub-process",
                element: node("bpmn:Task", { $parent: process }),
                newParent: subProcess,
                expected: subProcess,
            },
            {
                name: "a task moving out of a sub-process",
                element: node("bpmn:Task", { $parent: subProcess }),
                newParent: participant,
                expected: participant,
            },
            {
                name: "an annotation moving to the collaboration",
                element: node("bpmn:TextAnnotation", { $parent: process }),
                newParent: collaboration,
                expected: collaboration,
            },
            {
                name: "a pool staying in its collaboration",
                element: node("bpmn:Participant", { $parent: collaboration }),
                newParent: collaboration,
                expected: collaboration,
            },
            {
                name: "a new task",
                element: node("bpmn:Task"),
                newParent: participant,
                expected: participant,
            },
            {
                name: "a deleted task",
                element: node("bpmn:Task", { $parent: process }),
                newParent: undefined,
                expected: undefined,
            },
            {
                name: "a task bpmn-js deletes with a null parent",
                element: node("bpmn:Task", { $parent: process }),
                newParent: null,
                expected: null,
            },
            {
                name: "a task bpmn-js re-adds after a deletion",
                element: node("bpmn:Task", { $parent: null }),
                newParent: participant,
                expected: participant,
            },
            {
                name: "a lane moving into a pool whose process has no lane set yet",
                element: node("bpmn:Lane", { $parent: laneSet }),
                newParent: laneless,
                expected: laneless,
            },
            {
                name: "a data input, which bpmn-js unwraps itself",
                element: node("bpmn:DataInput", { $parent: process }),
                newParent: participant,
                expected: participant,
            },
            {
                name: "a lane in a pool without a process",
                element: node("bpmn:Lane", { $parent: laneSet }),
                newParent: processless,
                expected: processless,
            },
        ],
    )("hands bpmn-js the right parent for $name", ({ element, newParent, expected }) => {
        expect(semanticParentFor(element, newParent)).toBe(expected);
    });
});

describe("withoutUnchangedLanes", () => {
    it.each([
        {
            name: "drops a flow node staying in its lane",
            updates: [{ flowNode: "Task_1", remove: ["Lane_1"], add: ["Lane_1"] }],
            expected: [],
        },
        {
            name: "keeps a move to another lane",
            updates: [{ flowNode: "Task_1", remove: ["Lane_1"], add: ["Lane_2"] }],
            expected: [{ flowNode: "Task_1", remove: ["Lane_1"], add: ["Lane_2"] }],
        },
        {
            name: "keeps only the changed lanes of nested lanes",
            updates: [
                { flowNode: "Task_1", remove: ["Lane_1", "Lane_1a"], add: ["Lane_1", "Lane_1b"] },
            ],
            expected: [{ flowNode: "Task_1", remove: ["Lane_1a"], add: ["Lane_1b"] }],
        },
        {
            name: "keeps the unwiring from a removed lane",
            updates: [{ flowNode: "Task_1", remove: ["Lane_1"], add: [] }],
            expected: [{ flowNode: "Task_1", remove: ["Lane_1"], add: [] }],
        },
        {
            name: "keeps a first lane",
            updates: [{ flowNode: "Task_1", remove: [], add: ["Lane_1"] }],
            expected: [{ flowNode: "Task_1", remove: [], add: ["Lane_1"] }],
        },
    ])("$name", ({ updates, expected }) => {
        expect(withoutUnchangedLanes(updates)).toEqual(expected);
    });
});
