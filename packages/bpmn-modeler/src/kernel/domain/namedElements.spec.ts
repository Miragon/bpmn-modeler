import { describe, expect, it } from "vitest";

import { isDiagramElement, namedIn } from "./namedElements";

const shape = { id: "Task_1", businessObject: {} };
const other = { id: "Task_2", businessObject: {}, incoming: [shape] };
const moddle = { $type: "bpmn:Task", id: "Task_3" };

describe("namedIn", () => {
    it.each<{ name: string; value: unknown; named: unknown[] }>([
        { name: "an element itself", value: shape, named: [shape] },
        { name: "a moddle element", value: moddle, named: [moddle] },
        {
            name: "elements in lists and plain objects, each once",
            value: { shapes: [shape, other], closure: { allShapes: { Task_1: shape } } },
            named: [shape, other],
        },
        { name: "no neighbour of an element", value: { target: other }, named: [other] },
        {
            name: "nothing inside a class instance",
            value: { map: new Map([[1, shape]]) },
            named: [],
        },
        { name: "nothing in a value", value: { x: 1, hover: null, text: "Task_1" }, named: [] },
    ])("finds $name", ({ value, named }) => {
        expect([...namedIn(value)]).toEqual(named);
    });

    it("ends on a cycle", () => {
        const context: Record<string, unknown> = { shape };
        context.self = context;

        expect([...namedIn(context)]).toEqual([shape]);
    });
});

describe("isDiagramElement", () => {
    it.each([
        [shape, true],
        [moddle, false],
        [{ id: "Task_1" }, false],
        [undefined, false],
    ])("says of %j: %s", (value, expected) => {
        expect(isDiagramElement(value)).toBe(expected);
    });
});
