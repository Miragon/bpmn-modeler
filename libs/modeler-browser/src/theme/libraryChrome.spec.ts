import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "../../../..");
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const read = (path: string) => withoutComments(readFileSync(join(ROOT, path), "utf8"));
const sheet = (name: string) => {
    const path = join(__dirname, name);
    return existsSync(path) ? withoutComments(readFileSync(path, "utf8")) : "";
};
const CHROME = sheet("libraryChrome.css");
const ISLAND = sheet("island.css");

const DIAGRAM_JS_SHEETS = [
    "node_modules/diagram-js/assets/diagram-js.css",
    "node_modules/dmn-js/dist/assets/diagram-js.css",
];
const THEMED = ":where([data-bpmn-theme], [data-dmn-theme])";
const VARIABLES = `${THEMED} :is(.bjs-container, .dmn-drd-container) .djs-parent.djs-parent`;
const SWITCH_RESET = ":where([data-bpmn-theme]), :where([data-dmn-theme])";
const SCOPES = [
    THEMED,
    ":where([data-bpmn-theme])",
    ":where([data-dmn-theme])",
    '[data-bpmn-contrast="high"]',
    '[data-dmn-contrast="high"]',
];

// The variables whose neutral light role equals diagram-js's own value, by role.
const ROLE_OF: Record<string, string> = {
    "--palette-entry-color": "--modeler-text",
    "--palette-entry-hover-color": "--modeler-interaction",
    "--palette-entry-selected-color": "--modeler-interaction",
    "--palette-separator-color": "--modeler-line",
    "--context-pad-entry-background-color": "--modeler-surface-raised",
    "--context-pad-entry-hover-background-color": "--modeler-hover",
    "--popup-background-color": "--modeler-surface-raised",
    "--popup-button-background-color": "--modeler-surface-raised",
    "--popup-button-hover-background-color": "--modeler-hover",
    "--popup-entry-selected-background-color": "--modeler-hover",
    "--popup-entry-selected-color": "--modeler-text",
    "--popup-tab-hover-color": "--modeler-text",
    "--popup-tab-active-color": "--modeler-text",
    "--popup-description-color": "--modeler-text-subtle",
    "--popup-disabled-color": "--modeler-text-subtle",
    "--popup-header-entry-selected-color": "--modeler-interaction",
    "--popup-tab-active-border-color": "--modeler-interaction",
    "--popup-header-group-divider-color": "--modeler-line",
    "--popup-search-border-color": "--modeler-line",
    "--popup-search-focus-border-color": "--modeler-focus",
    "--popup-tab-focus-border-color": "--modeler-focus",
    "--search-container-background-color": "--modeler-surface-raised",
    "--search-input-border-color": "--modeler-line",
    "--search-input-focus-border-color": "--modeler-focus",
    "--search-result-hover-background-color": "--modeler-hover",
    "--input-border-radius": "--modeler-radius-sm",
    // Deliberately inexact: bpmn-io's faintest grey misses 4.5:1 as text.
    "--popup-entry-title-color": "--modeler-text-subtle",
    "--popup-no-results-color": "--modeler-text-subtle",
    "--popup-tab-color": "--modeler-text-subtle",
    "--search-result-secondary-color": "--modeler-text-subtle",
};

// The variables no light role matches: light keeps diagram-js's value, dark reads a switch.
const DARK_SWITCH_OF: Record<string, string> = {
    "--popup-search-focus-background-color": "--_modeler-dark-chrome-hover",
    "--search-input-focus-background-color": "--_modeler-dark-chrome-hover",
    "--popup-tab-strip-border-color": "--_modeler-dark-chrome-line",
    "--hover-tooltip-background-color": "--_modeler-dark-chrome-hover",
    "--hover-tooltip-color": "--_modeler-dark-chrome-text",
    "--palette-tooltip-shortcut-background-color": "--_modeler-dark-chrome-canvas",
};

const normalized = (value: string) =>
    value.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim();

function blocks(css: string): Map<string, string> {
    const rules = new Map<string, string>();
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        rules.set(normalized(selector), body);
    }
    return rules;
}

function declarations(body: string): Map<string, string> {
    return new Map(
        [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [
            name,
            normalized(value),
        ]),
    );
}

/** `value` with its leading `var(--modeler-…|--_modeler-…, fallback)` replaced by the fallback. */
function fallbackOf(value: string): string {
    const match = /^var\(--_?modeler-[\w-]+, (.*)\)$/.exec(value);
    return match ? match[1] : value;
}

const mapped = () => declarations(blocks(CHROME).get(VARIABLES) ?? "");

describe("the library chrome mapping", () => {
    it("maps diagram-js's chrome variables to the agreed roles", () => {
        const byRole = [...mapped()].filter(([, value]) => !value.includes("--_modeler-dark-"));

        expect(
            Object.fromEntries(byRole.map(([name, value]) => [name, value.slice(4).split(",")[0]])),
        ).toEqual(ROLE_OF);
    });

    it("reads a dark switch for the variables no light role matches", () => {
        const bySwitch = [...mapped()].filter(([, value]) => value.includes("--_modeler-dark-"));

        expect(
            Object.fromEntries(
                bySwitch.map(([name, value]) => [name, value.slice(4).split(",")[0]]),
            ),
        ).toEqual(DARK_SWITCH_OF);
    });

    it("falls back to diagram-js's own declaration in both copies the packages load", () => {
        const mismatches = [...mapped()].flatMap(([name, value]) =>
            DIAGRAM_JS_SHEETS.flatMap((path) => {
                const own = declarations(blocks(read(path)).get(".djs-parent") ?? "").get(name);
                return own === fallbackOf(value) ? [] : [`${path} ${name}: ${own} ≠ ${value}`];
            }),
        );

        expect(mapped().size).toBeGreaterThan(0);
        expect(mismatches).toEqual([]);
    });

    it("maps no `--bio-*` token: other components read them on the canvas", () => {
        expect([...blocks(CHROME).values()].join("")).not.toMatch(/--bio-[\w-]+\s*:/);
    });

    it("resets every dark switch on each instance root", () => {
        const switches = new Set(CHROME.match(/--_modeler-dark-[\w-]+/g));
        const reset = declarations(blocks(CHROME).get(SWITCH_RESET) ?? "");

        expect(switches.size).toBeGreaterThan(0);
        expect([...reset.keys()].sort()).toEqual([...switches].sort());
        expect(new Set(reset.values())).toEqual(new Set(["initial"]));
    });

    // The breadcrumbs and token simulation's corner are BPMN's.
    it("restyles the BPMN and the DRD canvas alike, but for their own chrome", () => {
        const ownChrome = /bjs-breadcrumbs|bts-toggle-mode/;
        const oneCanvasOnly = [...blocks(CHROME).keys()].filter(
            (selector) =>
                selector !== SWITCH_RESET &&
                !ownChrome.test(selector) &&
                !(selector.includes(".bjs-container") && selector.includes(".dmn-drd-container")),
        );

        expect(oneCanvasOnly).toEqual([]);
    });

    // The panel's root view replaced dmn-js's definitions box.
    it("places no definitions box", () => {
        expect(
            [...blocks(CHROME).keys()].filter((selector) => selector.includes("dmn-definitions")),
        ).toEqual([]);
    });
});

describe("the island", () => {
    it("keeps the switch's track and knob drawn under forced colours, off as well as on", () => {
        const forced = ISLAND.slice(ISLAND.indexOf("@media (forced-colors: active)"));
        const switchRule = forced.match(/\.modeler-switch\s*\{([^}]*)\}/)?.[1] ?? "";
        const knobRule = forced.match(/\.modeler-switch::after\s*\{([^}]*)\}/)?.[1] ?? "";

        expect(switchRule).toMatch(/forced-color-adjust:\s*none/);
        expect(switchRule).toMatch(/outline:\s*1px solid CanvasText/);
        expect(knobRule).toMatch(/background:\s*CanvasText/);
    });

    it("draws the DRD's palette wherever it draws BPMN's", () => {
        const lists = [...blocks(ISLAND).keys()].map((list) =>
            topLevelSelectors(list).map((selector) => selector.trim()),
        );
        const bpmnPalette = lists.flatMap((list) =>
            list
                .filter((selector) => selector.includes(".bjs-container .djs-palette"))
                .map((selector) => ({ list, selector })),
        );

        expect(bpmnPalette.length).toBeGreaterThan(0);
        expect(
            bpmnPalette
                .filter(
                    ({ list, selector }) =>
                        !list.includes(selector.replace(".bjs-container", ".dmn-drd-container")),
                )
                .map(({ selector }) => selector),
        ).toEqual([]);
    });

    // A rule after a list is weighed against the list's one weight, as `:is()` gave all its members.
    it("gives each of our own selectors in a palette list the palette selectors' weight", () => {
        const weight = (selector: string) =>
            selector.replace(/:where\([^()]*\)/g, "").match(/\.[\w-]|\[|:(?!:)/g)?.length ?? 0;
        const lists = [...blocks(ISLAND).keys()]
            .map((list) => topLevelSelectors(list).map((selector) => selector.trim()))
            .filter((list) => list.some((selector) => selector.includes(".djs-palette")));
        const offWeight = lists.flatMap((list) => {
            const palette = weight(list.find((selector) => selector.includes(".djs-palette"))!);
            return list.filter((selector) => weight(selector) !== palette);
        });

        expect(lists.length).toBeGreaterThan(0);
        expect(offWeight).toEqual([]);
    });

    it("paints the island with roles only and carries its glass in two roles", () => {
        expect(ISLAND).toMatch(
            /color-mix\(\s*in srgb,\s*var\(--modeler-surface-raised\) var\(--modeler-chrome-opacity\),\s*transparent\s*\)/,
        );
        expect(ISLAND).toMatch(/backdrop-filter: var\(--modeler-chrome-backdrop\)/);
    });

    it("keeps the island's grid and the bottom-right stack as constants on the instance roots", () => {
        expect(declarations(blocks(ISLAND).get(SWITCH_RESET) ?? "")).toEqual(
            new Map([
                ["--modeler-island-inset", "12px"],
                ["--modeler-island-row", "40px"],
                ["--modeler-island-target", "32px"],
                ["--modeler-watermark-width", "53px"],
                ["--modeler-watermark-height", "21px"],
                [
                    "--modeler-watermark-bottom",
                    "calc(var(--modeler-island-inset) + (var(--modeler-island-row) - var(--modeler-watermark-height)) / 2)",
                ],
                [
                    "--modeler-view-corner-right",
                    "calc(var(--modeler-island-inset) + var(--modeler-watermark-width) + 12px)",
                ],
                [
                    "--modeler-above-islands",
                    "calc(var(--modeler-island-inset) + var(--modeler-island-row) + 8px)",
                ],
            ]),
        );
    });

    it("draws a focus ring inside the dense island, inside the active ring, wider in high contrast", () => {
        expect(ISLAND).toMatch(
            /:focus-visible \{\s*outline: 2px solid var\(--modeler-focus\);\s*outline-offset: -2px;/,
        );
        expect(ISLAND).toMatch(/highlighted-entry:focus-visible \{\s*outline-offset: -5px;/);
        expect(ISLAND).toMatch(/outline-width: 3px;\s*outline-offset: -3px;/);
        expect(ISLAND).toMatch(/highlighted-entry:focus-visible \{\s*outline-offset: -6px;/);
    });
});

/** The selectors of a list, split only at the commas outside parentheses. */
function topLevelSelectors(list: string): string[] {
    const selectors = [""];
    let depth = 0;
    for (const character of list) {
        depth += character === "(" ? 1 : character === ")" ? -1 : 0;
        if (character === "," && depth === 0) {
            selectors.push("");
        } else {
            selectors[selectors.length - 1] += character;
        }
    }
    return selectors;
}

describe.each([
    ["libraryChrome.css", () => CHROME],
    ["island.css", () => ISLAND],
])("%s", (_, css) => {
    it("reads no colour of its own, the brand's, the IDE's or the dark palette's", () => {
        expect(css()).not.toMatch(/#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(|--cd-|--vscode-|--dt-/i);
        expect(css()).not.toMatch(/@layer/);
    });

    // The legacy sheets strip the attribute to :root, where the rules then apply page-wide.
    it("styles only inside a themed instance or a high-contrast one, so an unthemed embedder keeps diagram-js's look", () => {
        const selectors = [...blocks(css()).keys()]
            .flatMap((selector) => topLevelSelectors(selector.replace(/^@media[^{]*\{/, "")))
            .map((selector) => selector.trim());

        expect(selectors.length).toBeGreaterThan(0);
        expect(
            selectors.filter((selector) => !SCOPES.some((scope) => selector.startsWith(scope))),
        ).toEqual([]);
    });

    it("sets none of the radius variables token simulation reads on the same element", () => {
        expect(css()).not.toMatch(/--(button|surface)-border-radius\s*:/);
    });

    it("leaves the variables token simulation reads at runtime alone", () => {
        expect(css()).not.toMatch(/--token-simulation-/);
    });
});
