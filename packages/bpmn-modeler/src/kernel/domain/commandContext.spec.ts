import { describe, expect, it } from "vitest";

import { commandContextElement, type RefusedTyping, typingRefusedBy } from "./commandContext";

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

describe("typingRefusedBy", () => {
    it.each<{
        name: string;
        command: unknown;
        context: unknown;
        current: string | undefined;
        editorOpen?: boolean;
        typing: RefusedTyping;
    }>([
        {
            name: "a rename by code while no label editor is open",
            command: "element.updateLabel",
            context: { element: task, newLabel: "Review order" },
            current: "Check order",
            editorOpen: false,
            typing: { kind: "noTyping" },
        },
        {
            name: "a command that commits no label",
            command: "shape.move",
            context: { shape: task, newLabel: "x" },
            current: "Check order",
            typing: { kind: "noTyping" },
        },
        {
            name: "a label commit with a changed text",
            command: "element.updateLabel",
            context: { element: task, newLabel: "Review order" },
            current: "Check order",
            typing: { kind: "typedLabel", text: "Review order" },
        },
        {
            name: "a label commit of the text it opened with, as a resized label sends",
            command: "element.updateLabel",
            context: { element: task, newLabel: "Check order" },
            current: "Check order",
            typing: { kind: "unchangedLabel" },
        },
        {
            name: "a cleared label of an unnamed element",
            command: "element.updateLabel",
            context: { element: task, newLabel: null },
            current: undefined,
            typing: { kind: "unchangedLabel" },
        },
        {
            name: "a label the user cleared, which names no text",
            command: "element.updateLabel",
            context: { element: task, newLabel: null },
            current: "Check order",
            typing: { kind: "typedLabel", text: undefined },
        },
        {
            name: "a first label on an unnamed element",
            command: "element.updateLabel",
            context: { element: task, newLabel: "Ship" },
            current: undefined,
            typing: { kind: "typedLabel", text: "Ship" },
        },
        {
            name: "a label commit with a null context",
            command: "element.updateLabel",
            context: null,
            current: "Check order",
            typing: { kind: "noTyping" },
        },
        {
            name: "a label commit without a context",
            command: "element.updateLabel",
            context: undefined,
            current: "Check order",
            typing: { kind: "noTyping" },
        },
    ])("$name", ({ command, context, current, editorOpen = true, typing }) => {
        expect(typingRefusedBy(command, context, current, editorOpen)).toEqual(typing);
    });
});
