import { readFileSync } from "node:fs";
import { join } from "node:path";

import postcss from "postcss";
import { describe, expect, it } from "vitest";

import { deriveModelerBrandTokens } from "../../../../../scripts/derive-modeler-brand-tokens.mjs";

const read = (path: string) => readFileSync(join(__dirname, path), "utf8");

const VENDORED = read("cd-tokens.generated.css");
const DERIVED = read("modelerBrandTokens.generated.css");
const THEME = read("miragonModelerTheme.css");
const CANVAS = read("miragonCanvas.css").replace(/\/\*[\s\S]*?\*\//g, "");
const LIBRARY_SHEETS = [
    "node_modules/diagram-js/assets/diagram-js.css",
    "node_modules/bpmn-js/dist/assets/bpmn-js.css",
    "node_modules/diagram-js-minimap/assets/diagram-js-minimap.css",
].map((sheet) => read(`../../../../../../../${sheet}`));
const ROLES = read("../../../../../../modeler-browser/src/theme/modelerRoles.light.css");

// The packages leave the font roles unset, so each library keeps its own font without a theme.
const FONT_ROLES = ["--modeler-font", "--modeler-font-mono"];

const declaredNames = (css: string) =>
    [...new Set([...css.matchAll(/(--modeler-[\w-]+)\s*:/g)].map(([, name]) => name))].sort();

// The derived file's first line names its source; the cases compare what follows.
const derive = (css: string) =>
    deriveModelerBrandTokens(css).split("\n").slice(1).join("\n").trim();

describe("the brand tokens keyed on the modeler instances", () => {
    it("are the vendored tokens derived again, never edited by hand", () => {
        expect(DERIVED).toBe(deriveModelerBrandTokens(VENDORED));
    });

    it("key the light roles on every instance root and the dark roles on dark ones, in print too", () => {
        expect(
            derive(`:root { --cd-ui-text: #1D1D1D; }
@media screen { [data-cd-theme="dark"] { --cd-ui-text: #FFFFFF; color-scheme: dark; } }`),
        ).toBe(`[data-bpmn-theme], [data-dmn-theme] {
  --cd-ui-text: #1D1D1D;
}
[data-bpmn-theme="dark"], [data-dmn-theme="dark"] {
  --cd-ui-text: #FFFFFF;
}`);
    });

    it("key high contrast on each family's own contrast attribute, never mixing families", () => {
        expect(
            derive(`[data-cd-kontrast="hoch"] { --cd-ui-linie: #8F8A8A; }
[data-cd-theme="dark"][data-cd-kontrast="hoch"] { --cd-ui-kontur: #FFFFFF; }`),
        ).toBe(`[data-bpmn-contrast="high"], [data-dmn-contrast="high"] {
  --cd-ui-linie: #8F8A8A;
}
[data-bpmn-theme="dark"][data-bpmn-contrast="high"], [data-dmn-theme="dark"][data-dmn-contrast="high"] {
  --cd-ui-kontur: #FFFFFF;
}`);
    });

    it("drop what an instance attribute cannot express and every declaration that is no token", () => {
        expect(
            derive(`[data-cd-theme="light"], [data-cd-theme="system"] { --cd-ui-text: #1D1D1D; color-scheme: light; }
@media screen and (prefers-color-scheme: dark) { [data-cd-theme="system"] { --cd-ui-text: #FFFFFF; } }
@media screen { [data-cd-theme="dark"] ::selection { background-color: #383838; } }
:root:not([data-cd-theme="dark"]) .cd-nur-dunkel { display: none !important; }`),
        ).toBe(`[data-bpmn-theme="light"], [data-dmn-theme="light"] {
  --cd-ui-text: #1D1D1D;
}`);
    });

    it("keep forced colours on every instance root", () => {
        expect(
            derive(
                `@media (forced-colors: active) { [data-cd-theme], [data-cd-theme][data-cd-kontrast="hoch"] { --cd-ui-text: CanvasText; } }`,
            ),
        ).toBe(`@media (forced-colors: active) {
  [data-bpmn-theme], [data-dmn-theme], [data-bpmn-theme][data-bpmn-contrast="high"], [data-dmn-theme][data-dmn-contrast="high"] {
    --cd-ui-text: CanvasText;
  }
}`);
    });
});

describe("the Miragon modeler theme", () => {
    it("sets every role the packages declare, and the font roles they leave unset", () => {
        expect(declaredNames(THEME)).toEqual([...declaredNames(ROLES), ...FONT_ROLES].sort());
    });

    it("sets the chrome in Geist and code in Geist Mono, shipped with the theme", () => {
        expect(THEME).toMatch(/--modeler-font:\s*"Geist Variable", "Geist", [^;]+;/);
        expect(THEME).toMatch(/--modeler-font-mono:\s*"Geist Mono Variable", "Geist Mono", [^;]+;/);
        expect(THEME).toContain('@import "@fontsource-variable/geist/wght.css";');
        expect(THEME).toContain('@import "@fontsource-variable/geist-mono/wght.css";');
    });

    it("takes every other value from the brand tokens, never a raw colour or an IDE colour", () => {
        const values = [...THEME.matchAll(/(--modeler-[\w-]+)\s*:\s*([^;]+);/g)]
            .filter(([, role]) => !FONT_ROLES.includes(role))
            .map(([, , value]) => value.trim());

        expect(
            values.filter(
                (value) =>
                    !/^(var\(--cd-[\w-]+\)|none|blur\(8px\)|color-mix\(in srgb, var\(--cd-[\w-]+\) \d+%, var\(--cd-[\w-]+\)\))$/.test(
                        value,
                    ),
            ),
        ).toEqual([]);
    });

    // The design system's glass (§5.3): blurred only where the islands let the canvas through.
    it("blurs the islands in light only, opaque and sharp in dark and high contrast", () => {
        expect(THEME).toMatch(/--modeler-chrome-backdrop: blur\(8px\);/);
        expect(THEME).toMatch(
            /\[data-bpmn-theme="dark"\],\s*\[data-dmn-theme="dark"\],\s*\[data-bpmn-contrast="high"\],\s*\[data-dmn-contrast="high"\]\s*\{\s*--modeler-chrome-backdrop: none;\s*\}/,
        );
    });

    it("drops the shadows for high contrast, as the brand asks", () => {
        expect(THEME).toMatch(
            /\[data-bpmn-contrast="high"\],\s*\[data-dmn-contrast="high"\]\s*\{(\s*--modeler-shadow-\d: none;){3}\s*\}/,
        );
    });

    it("stays outside any layer, so it wins over the packages' neutral roles", () => {
        expect(THEME).not.toContain("@layer");
    });
});

describe("the Miragon canvas", () => {
    it("is part of the theme, so a host loads it with the roles", () => {
        expect(THEME).toContain('@import "./miragonCanvas.css";');
    });

    it("sets only variables the libraries declare", () => {
        const names = [...new Set([...CANVAS.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name))];

        expect(names.length).toBeGreaterThan(0);
        expect(
            names.filter((name) => !LIBRARY_SHEETS.some((sheet) => sheet.includes(`${name}:`))),
        ).toEqual([]);
    });

    it("reads only the modeler roles, never a raw colour, a brand token or an IDE colour", () => {
        expect(CANVAS).not.toMatch(/#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(|--cd-|--vscode-/i);
        expect(CANVAS).not.toContain("@layer");
    });
});

const LIBRARY_TOKENS = read("miragonLibraryTheme.css").replace(/\/\*[\s\S]*?\*\//g, "");
const PANEL = read("miragonPanel.css").replace(/\/\*[\s\S]*?\*\//g, "");
const DECISION_TABLE = read("miragonDecisionTable.css").replace(/\/\*[\s\S]*?\*\//g, "");
const library = (path: string) => read(`../../../../../../../node_modules/${path}`);
const PANEL_SHEETS = [
    "@bpmn-io/properties-panel/dist/assets/properties-panel.css",
    "bpmn-js-element-templates/dist/assets/element-templates.css",
].map(library);
const TOKEN_SHEETS = [
    "@bpmn-io/properties-panel/dist/assets/properties-panel.css",
    "dmn-js/dist/assets/dmn-js-shared.css",
].map(library);
const DECISION_TABLE_SHEETS = [
    "dmn-js/dist/assets/dmn-js-shared.css",
    "dmn-js/dist/assets/dmn-js-decision-table.css",
    "dmn-js/dist/assets/dmn-js-decision-table-controls.css",
    "dmn-js/dist/assets/dmn-js-literal-expression.css",
].map(library);
const TOKEN_MAPPING = read("../../../../../../modeler-browser/src/theme/libraryTheme.css").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
);

const THEME_SCOPE = ":is([data-bpmn-theme], [data-dmn-theme]) ";

/** The complex selectors of every rule that sets `property` to a value starting with `value`. */
const selectorsSetting = (css: string, property: string, value = "") => {
    const selectors: string[] = [];
    postcss.parse(css).walkRules((rule) => {
        if (
            rule.some(
                (node) =>
                    node.type === "decl" && node.prop === property && node.value.startsWith(value),
            )
        ) {
            selectors.push(
                ...rule.selectors.map((selector) => selector.replace(/\s+/g, " ").trim()),
            );
        }
    });
    return selectors;
};

describe.each([
    ["the brand's bpmn-io tokens", "miragonLibraryTheme.css", LIBRARY_TOKENS, TOKEN_SHEETS],
    ["the Miragon properties panel", "miragonPanel.css", PANEL, PANEL_SHEETS],
    [
        "the Miragon decision table",
        "miragonDecisionTable.css",
        DECISION_TABLE,
        DECISION_TABLE_SHEETS,
    ],
])("%s", (_, file, css, librarySheets) => {
    it("is part of the theme, so a host loads it with the roles", () => {
        expect(THEME).toContain(`@import "./${file}";`);
    });

    it("sets only variables its libraries declare", () => {
        const names = [...new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name))];

        expect(names.length).toBeGreaterThan(0);
        expect(
            names.filter((name) => !librarySheets.some((sheet) => sheet.includes(`${name}:`))),
        ).toEqual([]);
    });

    it("reads only the modeler roles, never a raw colour, a brand token or an IDE colour", () => {
        expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(|--cd-|--vscode-/i);
        expect(css).not.toContain("@layer");
    });
});

describe("the brand's bpmn-io tokens", () => {
    it("cover the roots the packages map, and only the tokens the packages leave to the libraries", () => {
        const brandSelectors = selectorsSetting(LIBRARY_TOKENS, "--bio-surface-subtle");
        const brandRoots = brandSelectors.map((selector) => selector.slice(THEME_SCOPE.length));
        const mappedRoots = selectorsSetting(
            TOKEN_MAPPING,
            "--bio-surface",
            "var(--modeler-surface-raised",
        );
        const roleMapped = [
            ...TOKEN_MAPPING.matchAll(/(--bio-[\w-]+):\s*var\(--modeler-(?!dark|contrast)/g),
        ].map(([, name]) => name);
        const brandSet = [...LIBRARY_TOKENS.matchAll(/(--bio-[\w-]+)\s*:/g)].map(
            ([, name]) => name,
        );

        expect(mappedRoots.length).toBeGreaterThan(0);
        expect(brandSelectors.filter((selector) => !selector.startsWith(THEME_SCOPE))).toEqual([]);
        expect(brandRoots).toEqual(mappedRoots);
        expect(brandSet.filter((name) => roleMapped.includes(name))).toEqual([]);
    });
});

const CHROME = read("miragonChrome.css").replace(/\/\*[\s\S]*?\*\//g, "");
const CHROME_MAPPING = read(
    "../../../../../../modeler-browser/src/theme/libraryChrome.css",
).replace(/\/\*[\s\S]*?\*\//g, "");

describe("the Miragon canvas chrome", () => {
    it("is part of the theme, so a host loads it with the roles", () => {
        expect(THEME).toContain('@import "./miragonChrome.css";');
    });

    it("sets only variables diagram-js declares", () => {
        const names = [...new Set([...CHROME.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name))];

        expect(names.length).toBeGreaterThan(0);
        expect(names.filter((name) => !LIBRARY_SHEETS[0].includes(`${name}:`))).toEqual([]);
    });

    it("reads only the modeler roles, never a raw colour, a brand token or an IDE colour", () => {
        expect(CHROME).not.toMatch(/#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(|--cd-|--vscode-/i);
        expect(CHROME).not.toContain("@layer");
    });

    it("restyles the canvases the packages' chrome mapping covers, and no other", () => {
        const scopes = (css: string) =>
            new Set(css.match(/\.(?:bjs-container|dmn-drd-container)\b/g));

        expect(scopes(CHROME).size).toBeGreaterThan(0);
        expect(scopes(CHROME)).toEqual(scopes(CHROME_MAPPING));
    });
});

const SIMULATION = read("miragonDmnSimulation.css").replace(/\/\*[\s\S]*?\*\//g, "");
const SIMULATION_LIBRARY = library("@emaarco/dmn-js-simulation/dist/assets/dmn-js-simulation.css");

describe("the Miragon decision simulation", () => {
    it("is part of the theme, so a host loads it with the roles", () => {
        expect(THEME).toContain('@import "./miragonDmnSimulation.css";');
    });

    it("sets only the variables the simulation reads", () => {
        const names = [...SIMULATION.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name);

        expect(names.length).toBeGreaterThan(0);
        expect(
            names.filter((name) => !new RegExp(`var\\(\\s*${name}\\b`).test(SIMULATION_LIBRARY)),
        ).toEqual([]);
    });

    it("reads only the modeler roles, never a raw colour, a brand token or an IDE colour", () => {
        expect(SIMULATION).not.toMatch(/#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(|--cd-|--vscode-/i);
        expect(SIMULATION).not.toContain("@layer");
    });
});
