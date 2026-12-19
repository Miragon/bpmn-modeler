import { describe, expect, it } from "vitest";
import type { ElementIdConvention, LintModule } from "../bpmnlint/port/lintOptions";
import { lintElementIdConvention } from "./lintModules";

describe("lintElementIdConvention", () => {
    const convention: ElementIdConvention = {
        prefixesFor: () => ["gateway"],
        case: { label: "camelCase", pattern: /^[a-z][a-zA-Z0-9]*$/ },
    };
    const module: LintModule = {
        createLintModule: () => ({}),
        createElementIdConvention: () => convention,
    };

    it.each([
        { name: "an in-page module", linting: { module }, expected: convention },
        {
            name: "an external module",
            linting: { module, results: "external" as const },
            expected: convention,
        },
        { name: "no linting", linting: false as const, expected: undefined },
        { name: "an omitted linting option", linting: undefined, expected: undefined },
        {
            name: "a module without the rule's convention",
            linting: { module: { createLintModule: () => ({}) } },
            expected: undefined,
        },
    ])("takes the lint rule's convention from $name", ({ linting, expected }) => {
        expect(lintElementIdConvention(linting)).toBe(expected);
    });
});
