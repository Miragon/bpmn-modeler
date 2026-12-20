import { describe, expect, it } from "vitest";

import { readSelectors } from "../adapter/out/postcssSelectorSource";
import {
    costRulesBroken,
    isCheckedStylesheet,
    type SelectorCostAllowList,
    type SelectorCostViolation,
    selectorCostViolations,
    staleAllowListEntries,
    unlistedViolations,
    violationMessage,
} from "./selectorCost";

// Parsed by the adapter, so the cases read as the CSS an author writes.
function rulesOf(selectorList: string) {
    return readSelectors("a.css", `${selectorList} {}`).flatMap(({ compounds }) =>
        costRulesBroken(compounds),
    );
}

describe("the selector cost rules", () => {
    it.each([
        ".a",
        "x",
        "[data-x]",
        "#a",
        ":where([a])",
        ":is(.a)",
        ".a::before",
        ".a:not(.b)",
        "[data-a] :is(.b)",
        ".a:hover",
        ".a *:is(.b)",
        ".p > :where(:is(.a))",
        ":root",
        ":focus-visible",
        ".a, :where([a]) .b",
    ])("files %s under a key", (selector) => {
        expect(rulesOf(selector)).toEqual([]);
    });

    it.each([
        ":where([a],[b])",
        ":is(.a,.b)",
        ".p :is(.a,.b)",
        ".p > :first-child",
        "*",
        ".a *",
        "*::before",
        ":not(.a)",
        ":has(> .a)",
        ":-webkit-any(.a)",
        ":hover",
        "::selection",
        "[class~=a]",
        ".a [style]",
        ":where(:is(.a, .b))",
        ".a :where(*)",
    ])("files %s under no key", (selector) => {
        expect(rulesOf(selector)).toEqual(["universal-rightmost"]);
    });

    it.each(['[style*="fill"]', '[style^="fill"]', '[style$="red"]', "[style~=fill]"])(
        "reads %s as a style substring on an unkeyed compound",
        (selector) => {
            expect(rulesOf(selector)).toEqual(["universal-rightmost", "style-substring"]);
        },
    );

    it.each([
        '.a > [style*="fill"].b',
        '[style*="fill"] .a',
        '.a:not([style^="fill"])',
        '.a:where(:is([style$="red"], .b))',
    ])("reads a style substring anywhere in %s", (selector) => {
        expect(rulesOf(selector)).toEqual(["style-substring"]);
    });

    it.each(['[style="fill: red"] .a', "[style] .a", '.a[data-style*="x"]'])(
        "reads no style substring in %s",
        (selector) => {
            expect(rulesOf(selector)).toEqual([]);
        },
    );
});

describe("the violations of a stylesheet", () => {
    it("lists each broken rule of each selector once, sorted by rule, file and selector", () => {
        const selectors = [
            ...readSelectors("b.css", ".x > * {} .ok {}"),
            ...readSelectors("a.css", "[style*=x] {} .p > *,\n  .p   > * {}"),
        ];

        expect(selectorCostViolations(selectors)).toEqual([
            { rule: "style-substring", file: "a.css", selector: "[style*=x]" },
            { rule: "universal-rightmost", file: "a.css", selector: ".p > *" },
            { rule: "universal-rightmost", file: "a.css", selector: "[style*=x]" },
            { rule: "universal-rightmost", file: "b.css", selector: ".x > *" },
        ]);
    });

    it("reads no keyframe selector", () => {
        expect(readSelectors("a.css", "@keyframes spin { from {} 50% {} to {} }")).toEqual([]);
    });

    it("reads the rules inside an at-rule", () => {
        expect(
            selectorCostViolations(readSelectors("a.css", "@media (min-width: 1px) { .a * {} }")),
        ).toEqual([{ rule: "universal-rightmost", file: "a.css", selector: ".a *" }]);
    });
});

describe("the allow-list", () => {
    const listed: SelectorCostViolation = {
        rule: "universal-rightmost",
        file: "a.css",
        selector: ".a *",
    };
    const added: SelectorCostViolation = {
        rule: "universal-rightmost",
        file: "a.css",
        selector: ".b *",
    };
    const sameSelectorOtherRule: SelectorCostViolation = { ...listed, rule: "style-substring" };
    const allowList: SelectorCostAllowList = {
        "universal-rightmost": { "a.css": [".a *", ".gone *"] },
        "style-substring": {},
        "renamed-rule": { "a.css": [".a *"] },
    };

    it("passes a listed violation and names the others", () => {
        expect(unlistedViolations([listed, added, sameSelectorOtherRule], allowList)).toEqual([
            added,
            sameSelectorOtherRule,
        ]);
    });

    it("names every entry no violation needs, under any rule name", () => {
        expect(staleAllowListEntries([listed], allowList)).toEqual([
            { rule: "universal-rightmost", file: "a.css", selector: ".gone *" },
            { rule: "renamed-rule", file: "a.css", selector: ".a *" },
        ]);
    });

    it.each([
        {
            violation: listed,
            parts: ["a.css", "`.a *`", "every element", "100k", "restyle", "class", ":where("],
        },
        {
            violation: sameSelectorOtherRule,
            parts: ["a.css", "`.a *`", "style attribute", "every", "restyle", "class"],
        },
    ])("tells the author why $violation.rule costs and how to fix it", ({ violation, parts }) => {
        const message = violationMessage(violation);

        for (const part of parts) {
            expect(message).toContain(part);
        }
    });
});

describe("the stylesheets the rules read", () => {
    it.each([
        "libs/modeler-browser/src/theme/island.css",
        "packages/bpmn-modeler/src/styles/diffView.css",
        "apps/bpmn-webview/src/adapter/in/mergeMarks.css",
        "apps/vscode-plugin/assets/reset.css",
    ])("reads %s", (path) => {
        expect(isCheckedStylesheet(path)).toBe(true);
    });

    it.each([
        "apps/add-ons-webview/src/adapter/in/styles/base.css",
        "apps/deployment-webview/src/adapter/in/styles/default.css",
        "apps/form-webview/src/adapter/in/styles/index.css",
        "apps/intellij-plugin/src/test/resources/webview/test-asset.css",
        "apps/vscode-plugin/test/smoke/fixtures/plugin.css",
        "libs/x/src/__fixtures__/a.css",
        "docs/.vitepress/theme/custom.css",
        "libs/modeler-browser/src/theme/island.ts",
    ])("skips %s", (path) => {
        expect(isCheckedStylesheet(path)).toBe(false);
    });
});
