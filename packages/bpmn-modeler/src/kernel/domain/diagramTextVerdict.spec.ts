import { describe, expect, it } from "vitest";
import { isUnreadableText } from "@miragon/bpmn-modeler-types/domain";

import { rejectedText } from "./diagramTextVerdict";

const warning = (message: string) => ({ message, context: {} });

describe("rejectedText", () => {
    it.each([
        {
            stage: "notWellFormed" as const,
            line: "The editor cannot parse the text: unclosed tag",
        },
        {
            stage: "nothingToDraw" as const,
            line: "The text has no diagram the editor can draw: unclosed tag",
        },
    ])("says why the $stage text was rejected, with the upstream message", ({ stage, line }) => {
        const cause = new Error("unclosed tag");

        const verdict = rejectedText(stage, cause.message, [warning("w")], cause);

        expect(verdict.kind).toBe("rejected");
        expect(verdict.stage).toBe(stage);
        expect(verdict.error.message).toBe(`${line}\n- w`);
        expect(verdict.error.cause).toBe(cause);
        expect(isUnreadableText(verdict.error)).toBe(true);
    });
});
