import { describe, expect, it } from "vitest";

import { isEditorHistoryStep } from "./editorHistory";
import { EditorHistoryStepQuery } from "./modeler";

describe("the editor's history steps", () => {
    it.each([
        ["undo", true],
        ["redo", true],
        ["copy", false],
        ["Undo", false],
    ])("reads %s as a step: %s", (value, step) => {
        expect(isEditorHistoryStep(value)).toBe(step);
    });

    it("asks the page for one step", () => {
        expect(new EditorHistoryStepQuery("redo")).toMatchObject({
            type: "EditorHistoryStepQuery",
            step: "redo",
        });
    });
});
