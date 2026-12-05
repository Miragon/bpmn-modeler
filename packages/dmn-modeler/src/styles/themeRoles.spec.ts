import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

const read = (sheet: string) => readFileSync(join(__dirname, sheet), "utf8");

function themeImportsOf(sheet: string): string[] {
    return [...read(sheet).matchAll(/@import\s+"[^"]*\/theme\/(\w+(?:\.\w+)?\.css)";/g)].map(
        ([, file]) => file,
    );
}

// The legacy builds strip the theme scope, so a role block for dark reaching the light sheet would
// land on :root and win there.
describe("theme roles in the legacy sheets", () => {
    it("give the light sheet the light roles only, and the library mappings", () => {
        expect(themeImportsOf("light-theme/index.css")).toEqual([
            "modelerRoles.light.css",
            "libraryFonts.css",
            "libraryCanvas.css",
            "libraryTheme.css",
            "island.css",
            "libraryChrome.css",
        ]);
    });

    it("give every dark sheet the dark roles after the light ones, and the library mappings", () => {
        expect(themeImportsOf("dark-theme/colors.css")).toEqual([
            "modelerRoles.light.css",
            "libraryFonts.css",
            "libraryCanvas.css",
            "libraryTheme.css",
            "island.css",
            "libraryChrome.css",
            "modelerRoles.dark.css",
            "libraryTheme.dark.css",
        ]);
    });
});

// The canvas sets itself apart from the IDE: the host picks the mode and contrast, never a colour.
describe("the DRD canvas's dark sheets", () => {
    it.each(["dark-theme/colors.css", "dark-theme/diagram-js.css", "dark-theme/simulation.css"])(
        "read no colour of the IDE's in %s",
        (sheet) => {
            expect(read(sheet)).not.toMatch(/--vscode-/);
        },
    );
});

// The palette, pad, popups and search read the roles through libraryChrome.css in every mode.
describe("the DRD's chrome on the canvas", () => {
    const source = (sheet: string) => read(sheet).replace(/\/\*[\s\S]*?\*\//g, "");

    it("leaves its variables to libraryChrome.css", () => {
        expect(source("dark-theme/diagram-js.css")).not.toMatch(
            /--(palette|popup|context-pad|search)-[\w-]+\s*:/,
        );
    });

    it("reads the `--dt-*` colours only for the definitions box, which leaves the canvas later", () => {
        const darkColourReaders = [
            ...source("dark-theme/diagram-js.css").matchAll(/([^{}]+)\{([^{}]*--dt-[^{}]*)\}/g),
        ].map(([, selector, body]) => ({ selector: selector.trim(), body }));
        const containerBlocks = darkColourReaders.filter(({ selector }) =>
            selector.endsWith(".dmn-drd-container"),
        );

        expect(darkColourReaders.length).toBeGreaterThan(0);
        expect(
            darkColourReaders.every(
                ({ selector }) =>
                    selector.includes("dmn-definitions") || selector.endsWith(".dmn-drd-container"),
            ),
        ).toBe(true);
        expect(
            containerBlocks.flatMap(({ body }) =>
                [...body.matchAll(/(--[\w-]+)\s*:/g)]
                    .map(([, name]) => name)
                    .filter((name) => !name.startsWith("--dmn-definitions-")),
            ),
        ).toEqual([]);
    });
});

// The views' colours come from the bpmn-io tokens on their roots, which read the roles; the table's dark
// sheet only fixes what that route gets wrong.
describe("the decision table's dark sheets", () => {
    const TABLE = read("dark-theme/decision-table.css")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\s+/g, " ")
        .replace(/\( /g, "(")
        .replace(/ \)/g, ")");
    const DMN_JS_TABLE = readFileSync(
        join(__dirname, "../../../../node_modules/dmn-js/dist/assets/dmn-js-decision-table.css"),
        "utf8",
    );
    const tableSwitches = () => [...new Set(TABLE.match(/--_modeler-dark-table-[\w-]+/g))].sort();
    const block = (selector: string) => {
        const start = TABLE.indexOf(`${selector} {`);
        return start < 0 ? "" : TABLE.slice(start, TABLE.indexOf("}", start));
    };

    it.each(["dark-theme/decision-table.css", "dark-theme/literal-expression.css"])(
        "read no transitional or IDE colour in %s",
        (sheet) => {
            expect(read(sheet)).not.toMatch(/--dt-|--vscode-/);
        },
    );

    it("drop the shared sheet, whose variables never reached a view", () => {
        expect(read("dark-theme/overrides.css")).not.toContain("shared.css");
    });

    it("set each table switch on a dark root and reset it on every root, so a nested light table stays dmn-js's", () => {
        const used = tableSwitches();

        expect(used.length).toBeGreaterThan(0);
        expect(
            [
                ...block(":where([data-dmn-theme])").matchAll(
                    /(--_modeler-dark-table-[\w-]+):\s*initial;/g,
                ),
            ]
                .map(([, name]) => name)
                .sort(),
        ).toEqual(used);
        expect(
            [...block('[data-dmn-theme="dark"]').matchAll(/(--_modeler-dark-table-[\w-]+):/g)]
                .map(([, name]) => name)
                .sort(),
        ).toEqual(used);
    });

    it("falls back to dmn-js's own value for every table variable it maps", () => {
        const mapped = [
            ...block('[data-dmn-theme="dark"] .dmn-decision-table-container').matchAll(
                /(--[\w-]+):\s*var\(--_modeler-dark-table-[\w-]+(?:,\s*([^;]+))?\);/g,
            ),
        ];

        expect(mapped.length).toBeGreaterThan(0);
        for (const [, name, fallback] of mapped) {
            const own = new RegExp(`${name}:\\s*([^;]+);`).exec(DMN_JS_TABLE)?.[1];
            // dmn-js reads --table-color but never declares it: light inherits the page's colour.
            expect(fallback?.trim(), name).toBe(own?.trim());
        }
    });
});

// The page and the divider belong to the hosts' page sheet; a client's page keeps its own look.
describe("the DMN package's sheets", () => {
    const leaves = (sheet: string): string[] => {
        const imports = [...read(sheet).matchAll(/@import\s+"(\.\/[^"]+)";/g)].map(([, path]) =>
            join(dirname(sheet), path),
        );
        return [sheet, ...imports.flatMap(leaves)];
    };

    it("style no page element and no host panel chrome", () => {
        const offenders = leaves("themes.css").filter((sheet) =>
            /(^|[\s,(])(:root[^{]*\s)?(html|body)\b|\.panel-resizer|\.properties-panel-parent/m.test(
                read(sheet).replace(/\/\*[\s\S]*?\*\//g, ""),
            ),
        );

        expect(offenders).toEqual([]);
    });

    it("read no colour of the dark palette's or the IDE's in the dark properties panel", () => {
        const panel = readFileSync(
            join(__dirname, "../../../../libs/modeler-browser/src/theme/propertiesPanel.dark.css"),
            "utf8",
        );

        expect(read("dark-theme/properties-panel.css")).toContain("propertiesPanel.dark.css");
        expect(panel).not.toMatch(/--dt-|--vscode-/);
    });
});
