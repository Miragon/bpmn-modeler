import { describe, expect, it } from "vitest";

import type { DmnViewType } from "@miragon/bpmn-modeler-types/domain";

import { viewOwnsUndoInText } from "./textUndo";

describe("viewOwnsUndoInText", () => {
    it.each<{ view: DmnViewType; owns: boolean }>([
        { view: "decisionTable", owns: true },
        { view: "literalExpression", owns: true },
        { view: "drd", owns: false },
        { view: "boxedExpression", owns: false },
    ])("says $owns for the $view view", ({ view, owns }) => {
        expect(viewOwnsUndoInText(view)).toBe(owns);
    });
});
