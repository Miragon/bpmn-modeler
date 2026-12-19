import { describe, expect, it } from "vitest";

import { formatErrors } from "./errors";

describe("formatErrors", () => {
    it("renders each entry as its own bullet line", () => {
        expect(formatErrors(["unknown attribute <foo>", "unresolved reference <Flow_1>"])).toBe(
            "\n- unknown attribute <foo>\n- unresolved reference <Flow_1>",
        );
    });

    it("renders the message of the warning objects bpmn-js reports despite its string[] typing", () => {
        const importWarnings = [{ message: "unresolved reference <Flow_1>", element: {} }];

        expect(formatErrors(importWarnings)).toBe("\n- unresolved reference <Flow_1>");
    });

    it("renders nothing for an empty or missing list", () => {
        expect(formatErrors([])).toBe("");
        expect(formatErrors(undefined as unknown as string[])).toBe("");
    });

    it("names the first ten and counts the rest", () => {
        const warnings = Array.from({ length: 13 }, (_, index) => ({ message: `w${index}` }));

        const lines = formatErrors(warnings).split("\n").slice(1);

        expect(lines).toHaveLength(11);
        expect(lines[9]).toBe("- w9");
        expect(lines[10]).toBe("- and 3 more");
    });

    it("counts no rest at exactly ten", () => {
        const warnings = Array.from({ length: 10 }, (_, index) => `w${index}`);

        expect(formatErrors(warnings)).not.toContain("more");
    });
});
