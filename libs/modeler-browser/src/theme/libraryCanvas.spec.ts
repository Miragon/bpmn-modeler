import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "../../../..");
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const read = (path: string) => withoutComments(readFileSync(join(ROOT, path), "utf8"));
const SHEET_PATH = join(__dirname, "libraryCanvas.css");
const CANVAS = existsSync(SHEET_PATH) ? withoutComments(readFileSync(SHEET_PATH, "utf8")) : "";

// Each rule of the sheet, with the library rule it overrides and every library sheet declaring that rule.
const LIBRARY_RULES: Record<string, { selector: string; sheets: string[] }> = {
    ".djs-parent.djs-parent": {
        selector: ".djs-parent",
        sheets: [
            "node_modules/diagram-js/assets/diagram-js.css",
            "node_modules/dmn-js/dist/assets/diagram-js.css",
        ],
    },
    ".bjs-container.bjs-container": {
        selector: ".bjs-container",
        sheets: ["node_modules/bpmn-js/dist/assets/bpmn-js.css"],
    },
    ".dmn-drd-container.dmn-drd-container": {
        selector: ".dmn-drd-container",
        sheets: ["node_modules/dmn-js/dist/assets/dmn-js-drd.css"],
    },
    ".djs-overlay .transaction-boundary": {
        selector: ".transaction-boundary",
        sheets: ["node_modules/camunda-transaction-boundaries/assets/transaction-boundaries.css"],
    },
};

const SWITCH_RESET = ":where([data-bpmn-theme]), :where([data-dmn-theme])";

// Token simulation reads these once with getComputedStyle, caches them and writes some into the
// diagram, so a role there would freeze in the mode of the first read and could reach an export.
const RUNTIME_READ =
    /--token-simulation-(primary|control-surface|element-|[\w-]*outgoing-flow|highlighted-scope)/;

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

/** `value` with every `var(--modeler-…, fallback)` and dark switch replaced by its fallback. */
function withoutRoles(value: string): string {
    const role = /var\(--_?modeler-/;
    let result = value;
    for (let start = result.search(role); start !== -1;) {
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
        start = result.search(role);
    }
    return normalized(result);
}

const mappingRules = () => [...blocks(CANVAS)].filter(([selector]) => selector !== SWITCH_RESET);

describe("the library canvas mapping", () => {
    it("overrides only the libraries' own canvas rules", () => {
        expect(mappingRules().map(([selector]) => selector)).toEqual(Object.keys(LIBRARY_RULES));
    });

    it("maps only variables each library declares, with the library's own value as the fallback", () => {
        const mismatches = mappingRules().flatMap(([selector, body]) => {
            const library = LIBRARY_RULES[selector];
            return [...declarations(body)].flatMap(([name, value]) =>
                library.sheets.flatMap((sheet) => {
                    const own = declarations(blocks(read(sheet)).get(library.selector) ?? "").get(
                        name,
                    );
                    return own === withoutRoles(value)
                        ? []
                        : [`${selector} ${name}: ${withoutRoles(value)} ≠ ${sheet}: ${own}`];
                }),
            );
        });

        expect(mappingRules().length).toBeGreaterThan(0);
        expect(mismatches).toEqual([]);
    });

    it("reads only the modeler roles, never a colour of its own, the brand's or the IDE's", () => {
        expect(CANVAS).not.toMatch(/#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(|--cd-|--vscode-/i);
        expect(CANVAS).not.toMatch(/@layer/);
    });

    it("resets every dark switch on each instance root", () => {
        const switches = new Set(CANVAS.match(/--_modeler-dark-[\w-]+/g));
        const reset = declarations(blocks(CANVAS).get(SWITCH_RESET) ?? "");

        expect(switches.size).toBeGreaterThan(0);
        expect([...reset.keys()].sort()).toEqual([...switches].sort());
        expect(new Set(reset.values())).toEqual(new Set(["initial"]));
    });

    it("leaves the variables token simulation reads at runtime alone", () => {
        expect(CANVAS).not.toMatch(RUNTIME_READ);
    });
});
