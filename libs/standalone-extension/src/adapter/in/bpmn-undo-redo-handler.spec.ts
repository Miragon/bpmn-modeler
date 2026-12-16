import { describe, expect, it, vi } from "vitest";

vi.mock("@theia/core/lib/browser/shell/application-shell", () => ({
    ApplicationShell: Symbol("ApplicationShell"),
}));

import { BpmnUndoRedoHandler } from "./bpmn-undo-redo-handler";

// Theia's custom-editor handler, which undoes the shared document, and its DOM input handler.
const CUSTOM_EDITOR_PRIORITY = 190;
const DOM_INPUT_PRIORITY = 1000;

function createHandler(currentWidget: unknown) {
    const executeCommand = vi.fn().mockResolvedValue(undefined);
    const handler = new BpmnUndoRedoHandler();
    Object.assign(handler, {
        shell: { currentWidget },
        commands: { executeCommand },
    });
    return { handler, executeCommand };
}

describe("BpmnUndoRedoHandler", () => {
    it("runs before the custom-editor handler and after a focused text input", () => {
        const { handler } = createHandler(undefined);

        expect(handler.priority).toBeGreaterThan(CUSTOM_EDITOR_PRIORITY);
        expect(handler.priority).toBeLessThan(DOM_INPUT_PRIORITY);
    });

    it("takes the BPMN editor's tab", () => {
        const diagram = { viewType: "bpmn-modeler.bpmn" };
        const { handler } = createHandler(diagram);

        expect(handler.select()).toBe(diagram);
    });

    it.each([
        ["a DMN editor", { viewType: "bpmn-modeler.dmn" }],
        ["a text editor", {}],
        ["no widget", undefined],
    ])("leaves %s to Theia", (_, widget) => {
        const { handler } = createHandler(widget);

        expect(handler.select()).toBeUndefined();
    });

    it.each([
        ["undo", "bpmn-modeler.undoInDiagram"],
        ["redo", "bpmn-modeler.redoInDiagram"],
    ] as const)("runs %s on the diagram's own history", (step, command) => {
        const { handler, executeCommand } = createHandler({ viewType: "bpmn-modeler.bpmn" });

        handler[step]();

        expect(executeCommand).toHaveBeenCalledExactlyOnceWith(command);
    });
});
