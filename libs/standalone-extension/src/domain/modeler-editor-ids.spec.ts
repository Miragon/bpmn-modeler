import { describe, expect, it } from "vitest";

import { hasOwnUndoHistory } from "./modeler-editor-ids";

describe("hasOwnUndoHistory", () => {
    it.each([
        ["bpmn-modeler.bpmn", true],
        // dmn-js keeps one stack per view and clears it on a view switch.
        ["bpmn-modeler.dmn", false],
        ["bpmn-modeler.form", false],
        ["default", false],
        [undefined, false],
    ])("%s has an undo history of its own: %s", (viewType, expected) => {
        expect(hasOwnUndoHistory(viewType)).toBe(expected);
    });
});
