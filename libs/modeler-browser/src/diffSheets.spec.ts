import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "../../..");
const read = (path: string) =>
    readFileSync(join(ROOT, path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// `fallsBack`: the sheet reaches pages or elements without a theme attribute (the published packages, the
// panes' <body>), so each role it reads falls back to its neutral light value.
const SHEETS: readonly { path: string; fallsBack: boolean; highContrast?: string[] }[] = [
    {
        path: "libs/modeler-browser/src/diffLegend.css",
        fallsBack: true,
        highContrast: ['[data-bpmn-contrast="high"]', '[data-dmn-contrast="high"]'],
    },
    { path: "packages/bpmn-modeler/src/styles/diffView.css", fallsBack: true },
    { path: "packages/bpmn-modeler/src/styles/diff.css", fallsBack: true },
    { path: "packages/dmn-modeler/src/styles/diff.css", fallsBack: true },
    { path: "apps/dmn-webview/src/adapter/in/diff.css", fallsBack: true },
    { path: "apps/bpmn-webview/src/adapter/in/mergeBar.css", fallsBack: false },
    {
        path: "apps/bpmn-webview/src/adapter/in/mergeTooltip.css",
        fallsBack: false,
        highContrast: ['[data-bpmn-contrast="high"]'],
    },
    { path: "apps/bpmn-webview/src/adapter/in/mergeMarks.css", fallsBack: false },
    {
        path: "apps/bpmn-webview/src/adapter/in/mergeOutcomeCard.css",
        fallsBack: false,
        highContrast: ['[data-bpmn-contrast="high"]'],
    },
    { path: "apps/bpmn-webview/src/adapter/in/mergePickContextPad.css", fallsBack: false },
];

// The font roles have no neutral value: their fallback is the font a page has without the theme.
const ROLES_WITHOUT_NEUTRAL_VALUE = new Set(["--modeler-font", "--modeler-font-mono"]);

const NEUTRAL_LIGHT_ROLES = new Map(
    [
        ...read("libs/modeler-browser/src/theme/modelerRoles.light.css")
            .split("}")[0]!
            .matchAll(/(--modeler-[\w-]+):\s*([^;]+);/g),
    ].map(([, role, value]) => [role!, normalise(value!)]),
);

function normalise(value: string): string {
    return value.replace(/\s+/g, " ").trim();
}

interface RoleRead {
    readonly role: string;
    readonly fallback?: string;
    readonly text: string;
}

/** Every `var(--modeler-…)` in the sheet, with its fallback, balanced parentheses included. */
function roleReads(css: string): RoleRead[] {
    return [...css.matchAll(/var\((--modeler-[\w-]+)/g)].map((match) => {
        let depth = 0;
        let end = match.index!;
        for (; end < css.length; end++) {
            if (css[end] === "(") depth++;
            if (css[end] === ")" && --depth === 0) break;
        }
        const text = css.slice(match.index!, end + 1);
        const comma = text.indexOf(",");
        const fallback = comma < 0 ? undefined : normalise(text.slice(comma + 1, -1));
        return { role: match[1]!, fallback, text };
    });
}

/** The comma-separated selectors of every rule. */
function selectorsOf(css: string): string[] {
    return [...css.matchAll(/([^{};]+)\{/g)].flatMap(([, list]) =>
        list!
            .trim()
            .split(/,(?![^(]*\))/)
            .map((part) => part.replace(/\s+/g, " ").trim()),
    );
}

function withoutFallbacks(css: string): string {
    return roleReads(css).reduce((rest, { role, text }) => rest.replace(text, `var(${role})`), css);
}

const COLOUR_LITERAL =
    /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|(?<![-\w])(?:white|black|red|green|blue|gr[ae]y|orange|yellow)(?![-\w])/i;

describe.each(SHEETS)("$path", ({ path, fallsBack, highContrast }) => {
    const css = read(path);

    it("reads no IDE colour, no body class of VS Code, no transitional or brand token", () => {
        expect(css).not.toMatch(/vscode/);
        expect(css).not.toMatch(/--dt-|--cd-/);
        expect(css).not.toMatch(/Geist/);
    });

    it("holds no colour of its own: every colour is a role", () => {
        const roleOnly = withoutFallbacks(css)
            .replace(/url\(#[\w-]+\)/g, "")
            // Darkening a role towards black is a formula over the role, not a colour of its own.
            .replace(/%,\s*black\s*\)/g, "%)");

        expect(roleOnly).not.toMatch(COLOUR_LITERAL);
    });

    it(`falls back to the neutral light value of each role it reads${fallsBack ? ", always" : ""}`, () => {
        for (const { role, fallback, text } of roleReads(css)) {
            if (ROLES_WITHOUT_NEUTRAL_VALUE.has(role)) {
                if (fallsBack) expect(fallback, text).toBeDefined();
                continue;
            }
            if (fallsBack || fallback !== undefined) {
                expect(fallback, text).toBe(NEUTRAL_LIGHT_ROLES.get(role));
            }
        }
    });

    it("keys every high contrast rule on the instance's contrast attribute, no media query or class", () => {
        const contrastSelectors = selectorsOf(css).filter((selector) => /contrast/i.test(selector));

        expect(css).not.toMatch(/@media[^{]*(contrast|forced-colors)/);
        for (const selector of contrastSelectors) {
            expect(selector).toMatch(/^(:is\()?\[data-(bpmn|dmn)-contrast="high"\]/);
            expect(selector.replace(/\[data-(bpmn|dmn)-contrast="high"\]/g, "")).not.toMatch(
                /contrast/i,
            );
        }
    });

    it.runIf(highContrast)("themes high contrast for both modelers it serves", () => {
        for (const attribute of highContrast!) expect(css).toContain(attribute);
    });
});

describe("the diff legend's look properties", () => {
    const colourAndShapeDeclarations = [
        ...read("libs/modeler-browser/src/diffLegend.css").matchAll(
            /(--diff-legend-[\w-]+):\s*([^;]+);/g,
        ),
    ]
        .map(([, name, value]) => [name!, normalise(value!)] as const)
        .filter(([name]) => name !== "--diff-legend-font-weight");

    it.each(colourAndShapeDeclarations)("%s reads a role", (_name, value) => {
        expect(value).toMatch(/var\(--modeler-|var\(--diff-legend-|^(?:transparent|none)$/);
    });
});
