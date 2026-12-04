import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "../../../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const FONTS = readFileSync(join(__dirname, "libraryFonts.css"), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
);

// Each library variable the sheet maps, with every library sheet that declares its default.
const DECLARED_IN: Record<string, string[]> = {
    "--popup-font-family": [
        "node_modules/diagram-js/assets/diagram-js.css",
        "node_modules/dmn-js/dist/assets/diagram-js.css",
    ],
    "--search-font-family": [
        "node_modules/diagram-js/assets/diagram-js.css",
        "node_modules/dmn-js/dist/assets/diagram-js.css",
    ],
    "--hover-tooltip-font-family": [
        "node_modules/diagram-js/assets/diagram-js.css",
        "node_modules/dmn-js/dist/assets/diagram-js.css",
    ],
    "--bjsl-font-family": ["node_modules/bpmn-js-bpmnlint/dist/assets/css/bpmn-js-bpmnlint.css"],
    "--bjs-font-family": ["node_modules/bpmn-js/dist/assets/bpmn-js.css"],
    "--font-family": ["node_modules/@bpmn-io/properties-panel/dist/assets/properties-panel.css"],
    "--font-family-monospace": [
        "node_modules/@bpmn-io/properties-panel/dist/assets/properties-panel.css",
    ],
    "--decision-table-font-family": [
        "node_modules/dmn-js-decision-table/assets/css/dmn-js-decision-table.css",
    ],
    "--literal-expression-font-family": [
        "node_modules/dmn-js-literal-expression/assets/css/dmn-js-literal-expression.css",
    ],
    "--literal-expression-font-family-monospace": [
        "node_modules/dmn-js-literal-expression/assets/css/dmn-js-literal-expression.css",
    ],
    "--drd-font-family-monospace": ["node_modules/dmn-js-drd/assets/css/dmn-js-drd.css"],
};

const normalized = (value: string) => value.replace(/["']/g, "").replace(/\s+/g, " ").trim();

/** `--name: var(--modeler-font…, fallback)` declarations in the sheet, from rules with a fallback. */
function mappings(): Array<{ name: string; role: string; fallback: string }> {
    return [
        ...FONTS.matchAll(/(--[\w-]+)\s*:\s*var\((--modeler-font(?:-mono)?)\s*,\s*([^;]+)\);/g),
    ].map(([, name, role, fallback]) => ({ name, role, fallback: normalized(fallback) }));
}

function libraryDefault(sheet: string, name: string): string | undefined {
    const match = read(sheet).match(new RegExp(`${name}\\s*:\\s*([^;]+);`));
    return match ? normalized(match[1]) : undefined;
}

describe("the library font mapping", () => {
    it("maps every library font variable it knows of", () => {
        expect([...new Set(mappings().map(({ name }) => name))].sort()).toEqual(
            Object.keys(DECLARED_IN).sort(),
        );
    });

    it.each(
        Object.entries(DECLARED_IN).flatMap(([name, sheets]) =>
            sheets.map((sheet) => [name, sheet]),
        ),
    )(
        "falls back to %s's own default in %s, so the neutral look keeps each library's font",
        (name, sheet) => {
            const fallbacks = mappings()
                .filter((mapping) => mapping.name === name)
                .map((mapping) => mapping.fallback);

            expect(fallbacks).toEqual(fallbacks.map(() => libraryDefault(sheet, name)));
        },
    );

    it("reads the mono role only for monospace variables", () => {
        expect(
            mappings().filter(
                ({ name, role }) => name.endsWith("monospace") !== role.endsWith("-mono"),
            ),
        ).toEqual([]);
    });

    it("doubles each library class, so it wins over the library sheet whatever the load order", () => {
        const selectors = [...FONTS.matchAll(/([^{}]+)\{/g)].flatMap(([, list]) =>
            list.split(",").map((selector) => selector.trim()),
        );

        expect(selectors.filter((selector) => !/^(\.[\w-]+)\1\b/.test(selector))).toEqual([]);
    });

    it("stays outside any layer, which would lose to the unlayered library sheets", () => {
        expect(FONTS).not.toContain("@layer");
    });
});
