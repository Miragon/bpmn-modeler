import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "../../../..");
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const read = (path: string) => withoutComments(readFileSync(path, "utf8"));
const sheet = (name: string) => read(join(__dirname, name));
const MAPPING = sheet("libraryTheme.css");
const DARK = sheet("libraryTheme.dark.css");

// The components whose `--bio-*` read the roles; each component's restyle adds its root.
const ROOTS = [
    ".bio-properties-panel.bio-theme-parent",
    ".bio-properties-panel-popup.bio-theme-parent",
    ".bio-properties-panel-tooltip.bio-theme-parent",
    ".djs-minimap.bio-theme-parent",
    ".dmn-decision-table-container.bio-theme-parent",
    ".dmn-literal-expression-container.bio-theme-parent",
    ".dmn-boxed-expression-container.bio-theme-parent",
];

// The tokens whose neutral light role is bpmn-io's own value; later restyles rely on these rows.
const ROLE_OF: Record<string, string> = {
    "--bio-surface": "--modeler-surface-raised",
    "--bio-surface-overlay": "--modeler-surface-raised",
    "--bio-surface-medium": "--modeler-hover",
    "--bio-text": "--modeler-text",
    "--bio-text-subtle": "--modeler-text-subtle",
    "--bio-border": "--modeler-line",
    "--bio-primary": "--modeler-interaction",
    "--bio-neutral": "--modeler-text-subtle",
    "--bio-danger": "--modeler-danger",
    "--bio-danger-surface-subtle": "--modeler-danger-surface",
    "--bio-info": "--modeler-info",
    "--bio-focus": "--modeler-focus",
    "--bio-radius-sm": "--modeler-radius-sm",
    "--bio-radius-md": "--modeler-radius-md",
    "--bio-radius-lg": "--modeler-radius-lg",
};

// Every sheet the packages load whose `.bio-theme-parent` block reaches the roots above.
const LIBRARY_SHEETS = [
    "@bpmn-io/properties-panel/dist/assets/properties-panel.css",
    "bpmn-js-element-templates/dist/assets/element-templates.css",
    "diagram-js/assets/diagram-js.css",
    "dmn-js/dist/assets/diagram-js.css",
    "dmn-js/dist/assets/dmn-js-shared.css",
    "bpmn-js/dist/assets/bpmn-js.css",
    "bpmn-js-token-simulation/assets/css/bpmn-js-token-simulation.css",
    "bpmn-js-bpmnlint/dist/assets/css/bpmn-js-bpmnlint.css",
    "diagram-js-minimap/assets/diagram-js-minimap.css",
    "camunda-transaction-boundaries/assets/transaction-boundaries.css",
].map((path) => join(ROOT, "node_modules", path));

const SWITCH_RESET = ":where([data-bpmn-theme]), :where([data-dmn-theme])";
const HIGH_CONTRAST = '[data-bpmn-contrast="high"], [data-dmn-contrast="high"]';
const PANEL_ROOT = ".bio-properties-panel.bio-theme-parent";

const normalized = (value: string) =>
    value.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim();

function blocks(css: string): Array<[string, Map<string, string>]> {
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [
        normalized(selector),
        new Map(
            [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [
                name,
                normalized(value),
            ]),
        ),
    ]);
}

const block = (css: string, selector: string) =>
    blocks(css).find(([candidate]) => candidate === selector)?.[1] ?? new Map<string, string>();

/** `value` with every role or switch, `var(--modeler-…, fallback)` or `var(--_modeler-…, fallback)`, replaced by its fallback. */
function withoutRoles(value: string): string {
    let result = value;
    const nextRole = () => result.search(/var\(--_?modeler-/);
    for (let start = nextRole(); start !== -1;) {
        let depth = 0;
        let comma = -1;
        let end = start + "var(".length;
        for (; end < result.length; end++) {
            const character = result[end];
            if (character === "(") depth++;
            else if (character === ")" && depth-- === 0) break;
            else if (character === "," && depth === 0 && comma === -1) comma = end;
        }
        const fallback = comma === -1 ? "" : result.slice(comma + 1, end).trim();
        result = result.slice(0, start) + fallback + result.slice(end + 1);
        start = nextRole();
    }
    return normalized(result);
}

const tokens = () => block(MAPPING, ROOTS.join(", "));
const switchesRead = (prefix: string) =>
    new Set(MAPPING.match(new RegExp(`--_modeler-${prefix}-[\\w-]+`, "g")));

describe("the bpmn-io theme token mapping", () => {
    it("maps its tokens on the listed component roots only", () => {
        expect(blocks(MAPPING).map(([selector]) => selector)).toEqual([
            SWITCH_RESET,
            ROOTS.join(", "),
            PANEL_ROOT,
            HIGH_CONTRAST,
        ]);
    });

    it("reads the agreed role for every token whose neutral light role is bpmn-io's", () => {
        const direct = [...tokens()].filter(([, value]) => !value.includes("--_modeler-dark-"));

        expect(
            Object.fromEntries(direct.map(([name, value]) => [name, value.slice(4).split(",")[0]])),
        ).toEqual(ROLE_OF);
    });

    it("falls back to the libraries' own value, so the neutral light look stays bpmn-io's", () => {
        const libraryTokens = LIBRARY_SHEETS.map((path) => block(read(path), ".bio-theme-parent"));
        const mismatches = [...tokens()].flatMap(([name, value]) => {
            const own = libraryTokens.flatMap((declared) => declared.get(name) ?? []);
            return own.length > 0 && own.every((declaration) => declaration === withoutRoles(value))
                ? []
                : [`${name}: ${withoutRoles(value)} ≠ ${own.join(" | ") || "undeclared"}`];
        });

        expect(mismatches).toEqual([]);
    });

    it("falls back to the panel's own declarations on the panel root", () => {
        const library = read(LIBRARY_SHEETS[0]);
        const own = new Map([
            ...block(library, ".bio-theme-parent"),
            ...block(library, ".bio-properties-panel"),
        ]);
        const mismatches = [...block(MAPPING, PANEL_ROOT)].flatMap(([name, value]) =>
            own.get(name) === withoutRoles(value) ? [] : [`${name}: ${withoutRoles(value)}`],
        );

        expect(block(MAPPING, PANEL_ROOT).size).toBeGreaterThan(0);
        expect(mismatches).toEqual([]);
    });

    it("keeps dmn-js's danger text in light and reads the danger role in dark", () => {
        expect(tokens().get("--bio-danger-text")).toBe(
            "var(--_modeler-dark-bio-danger-text, hsl(360, 100%, 35%))",
        );
        expect(
            block(DARK, '[data-bpmn-theme="dark"], [data-dmn-theme="dark"]').get(
                "--_modeler-dark-bio-danger-text",
            ),
        ).toBe("var(--modeler-danger)");
    });

    it("reads no colour of the brand's, the IDE's or the dark palette's", () => {
        expect(MAPPING + DARK).not.toMatch(/#[0-9a-f]{3,8}\b|--cd-|--vscode-|--dt-/i);
        expect(DARK).not.toMatch(/\b(rgb|hsl)a?\(/);
        expect(MAPPING + DARK).not.toMatch(/@layer/);
    });

    it("gives every dark switch it reads a dark value and resets it on each instance root", () => {
        const dark = block(DARK, '[data-bpmn-theme="dark"], [data-dmn-theme="dark"]');
        const reset = block(MAPPING, SWITCH_RESET);

        expect([...dark.keys()].sort()).toEqual([...switchesRead("dark")].sort());
        expect([...reset.keys()].sort()).toEqual(
            [...switchesRead("dark"), ...switchesRead("contrast")].sort(),
        );
        expect(new Set(reset.values())).toEqual(new Set(["initial"]));
    });

    it("raises the faint edges and text in high contrast through switches it resets", () => {
        expect([...block(MAPPING, HIGH_CONTRAST).keys()].sort()).toEqual(
            [...switchesRead("contrast")].sort(),
        );
        expect(switchesRead("contrast").size).toBeGreaterThan(0);
    });
});
