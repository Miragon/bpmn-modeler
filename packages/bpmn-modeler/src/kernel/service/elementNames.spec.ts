import { BpmnModdle } from "bpmn-moddle";
import { describe, expect, it } from "vitest";

import { ElementNames, shownNameOf } from "./elementNames";

const moddle = BpmnModdle();

interface DiagramElement {
    readonly id: string;
    readonly businessObject: unknown;
}

function shape(id: string, type: string, attrs: object = {}): DiagramElement {
    return { id, businessObject: moddle.create(type, { id, ...attrs }) };
}

function namesOf(elements: readonly DiagramElement[]): ElementNames {
    const registry = {
        getAll: () => elements,
        get: (id: string) => elements.find((element) => element.id === id),
    };
    return new ElementNames({
        liveService: <S>(name: string) =>
            name === "elementRegistry" ? (registry as S) : undefined,
    });
}

const task = shape("Task_1", "bpmn:Task", { name: "Check order" });
const group = shape("Group_1", "bpmn:Group", {
    categoryValueRef: moddle.create("bpmn:CategoryValue", { value: "Phase 2" }),
});
const annotation = shape("Note_1", "bpmn:TextAnnotation", { text: "Ask the warehouse" });
const process = shape("Process_1", "bpmn:Process", { name: "Order process" });
const startEventLabel = {
    id: "StartEvent_1_label",
    businessObject: moddle.create("bpmn:StartEvent", { id: "StartEvent_1", name: "Order in" }),
};

describe("shownNameOf", () => {
    it.each<{ name: string; element: DiagramElement | undefined; shown: string | undefined }>([
        { name: "a task by its name", element: task, shown: "Check order" },
        {
            name: "a group by its category value, as bpmn-js labels it",
            element: group,
            shown: "Phase 2",
        },
        { name: "a text annotation by its text", element: annotation, shown: "Ask the warehouse" },
        {
            name: "a process by its name, which bpmn-js draws no label for",
            element: process,
            shown: "Order process",
        },
        {
            name: "an external label by its element's name",
            element: startEventLabel,
            shown: "Order in",
        },
        {
            name: "a name with spaces around it, trimmed",
            element: shape("Task_2", "bpmn:Task", { name: "  Ship  " }),
            shown: "Ship",
        },
        {
            name: "a blank name as none",
            element: shape("Task_3", "bpmn:Task", { name: "  " }),
            shown: undefined,
        },
        {
            name: "a group without a category value as none",
            element: shape("Group_2", "bpmn:Group"),
            shown: undefined,
        },
        {
            name: "an element without a business object as none",
            element: { id: "root", businessObject: undefined },
            shown: undefined,
        },
        { name: "no element as none", element: undefined, shown: undefined },
    ])("reads $name", ({ element, shown }) => {
        expect(shownNameOf(element)).toBe(shown);
    });
});

describe("ElementNames", () => {
    it("keeps each shown name by registry and by business object id", () => {
        const names = namesOf([task, group, startEventLabel, shape("Flow_1", "bpmn:SequenceFlow")]);

        expect(Object.fromEntries(names.snapshot())).toEqual({
            Task_1: "Check order",
            Group_1: "Phase 2",
            StartEvent_1_label: "Order in",
            StartEvent_1: "Order in",
        });
    });

    it("finds a name by registry id, else by business object id", () => {
        const names = namesOf([group, startEventLabel]);

        expect(names.nameOf("Group_1")).toBe("Phase 2");
        expect(names.nameOf("StartEvent_1")).toBe("Order in");
        expect(names.nameOf("Task_9")).toBeUndefined();
    });

    it("names nothing without a registry", () => {
        const names = new ElementNames({ liveService: () => undefined });

        expect(names.snapshot().size).toBe(0);
        expect(names.nameOf("Task_1")).toBeUndefined();
    });
});
