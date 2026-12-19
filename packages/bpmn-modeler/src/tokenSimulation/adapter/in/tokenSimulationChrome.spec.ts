import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const CHROME = withoutComments(readFileSync(join(__dirname, "tokenSimulationChrome.css"), "utf8"));
const LIBRARY = withoutComments(
    readFileSync(
        createRequire(__filename).resolve(
            "bpmn-js-token-simulation/assets/css/bpmn-js-token-simulation.css",
        ),
        "utf8",
    ),
);

// Token simulation reads these once with getComputedStyle, caches them and writes some into the
// diagram, so a role there would freeze in the mode of the first read and could reach an export.
const RUNTIME_READ =
    /--token-simulation-(primary|control-surface|element-|[\w-]*outgoing-flow|highlighted-scope)/;

const declarations = (css: string, selector: RegExp) =>
    new Map(
        [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
            .filter(([, candidate]) => selector.test(candidate))
            .flatMap(([, , body]) => [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)])
            .map(([, name, value]) => [name, value.replace(/\s+/g, " ").trim()]),
    );

describe("token simulation's chrome", () => {
    const mapped = declarations(CHROME, /\.bts-container/);

    it("maps only the variables the plugin reads in CSS, never those it caches", () => {
        expect(mapped.size).toBeGreaterThan(0);
        expect([...mapped.keys()].filter((name) => RUNTIME_READ.test(name))).toEqual([]);
    });

    it("falls back to the plugin's own declaration", () => {
        const own = declarations(LIBRARY, /^\s*\.bts-container\s*$/);
        const mismatches = [...mapped].filter(
            ([name, value]) =>
                value.replace(/^var\(--modeler-[\w-]+, (.*)\)$/, "$1") !== own.get(name),
        );

        expect(mismatches).toEqual([]);
    });

    it("reads the roles only, and only inside a themed instance", () => {
        expect(CHROME).not.toMatch(/#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(|--cd-|--vscode-|--dt-/i);
        const unthemed = [...CHROME.matchAll(/([^{}]+)\{/g)]
            .flatMap(([, selector]) => selector.split(/,(?![^(]*\))/))
            .map((selector) => selector.trim())
            .filter((selector) => !selector.startsWith(":where([data-bpmn-theme])"));

        expect(unthemed).toEqual([]);
    });
});
