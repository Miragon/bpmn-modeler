import { describe, expect, it } from "vitest";
import { isUnreadableText } from "@miragon/bpmn-modeler-types/domain";

import { describeImportWarnings, rejectedText } from "./diagramTextVerdict";

const warning = (message: string) => ({ message, context: {} });

describe("describeImportWarnings", () => {
    it("names each warning by its message, one per line", () => {
        expect(describeImportWarnings([warning("unresolved reference <A>"), "plain"])).toBe(
            "\n- unresolved reference <A>\n- plain",
        );
    });

    it("says nothing without warnings", () => {
        expect(describeImportWarnings([])).toBe("");
    });

    it("names the first ten and counts the rest", () => {
        const warnings = Array.from({ length: 13 }, (_, index) => warning(`w${index}`));

        const lines = describeImportWarnings(warnings).split("\n").slice(1);

        expect(lines).toHaveLength(11);
        expect(lines[9]).toBe("- w9");
        expect(lines[10]).toBe("- and 3 more");
    });

    it("counts no rest at exactly ten", () => {
        const warnings = Array.from({ length: 10 }, (_, index) => warning(`w${index}`));

        expect(describeImportWarnings(warnings)).not.toContain("more");
    });
});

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
