import { describe, expect, it } from "vitest";

import { type StoppedCommand, stoppedCommandWarning } from "./stoppedCommand";

const KEPT =
    "What it changed before the failure stays in the diagram and is saved with the next edit";

describe("stoppedCommandWarning", () => {
    it.each<{ stopped: StoppedCommand; warning: string }>([
        {
            stopped: { call: "execute", command: "shape.move", reason: "no parent" },
            warning: `Stopped the "shape.move" command after it failed: no parent. ${KEPT}`,
        },
        {
            stopped: { call: "undo", command: "element.updateLabel", reason: "x is undefined" },
            warning: `Stopped the undo of "element.updateLabel" after it failed: x is undefined. ${KEPT}`,
        },
        {
            stopped: { call: "redo", command: "connection.create", reason: "no source" },
            warning: `Stopped the redo of "connection.create" after it failed: no source. ${KEPT}`,
        },
    ])("names the $stopped.call that failed", ({ stopped, warning }) => {
        expect(stoppedCommandWarning(stopped)).toBe(warning);
    });
});
