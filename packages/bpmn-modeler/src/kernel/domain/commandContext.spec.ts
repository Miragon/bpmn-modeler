import { describe, expect, it } from "vitest";

import { commandContextElement } from "./commandContext";

const task = { id: "Task_1" };
const flow = { id: "Flow_1" };

describe("commandContextElement", () => {
    it.each([
        { name: "element", context: { element: task } },
        { name: "shape", context: { shape: task } },
        { name: "connection", context: { connection: task } },
        { name: "the first of elements", context: { elements: [task, flow] } },
        { name: "the first of shapes", context: { shapes: [task, flow] } },
    ])("reads $name", ({ context }) => {
        expect(commandContextElement(context)).toBe(task);
    });

    it("prefers the single element over a list", () => {
        expect(commandContextElement({ elements: [flow], element: task })).toBe(task);
    });

    it.each([undefined, null, "Task_1", {}, { element: { name: "no id" } }, { elements: [] }])(
        "names none for %j",
        (context) => {
            expect(commandContextElement(context)).toBeUndefined();
        },
    );
});
