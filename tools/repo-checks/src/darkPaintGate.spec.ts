import { readFileSync } from "node:fs";
import { join, normalize } from "node:path";

import postcss from "postcss";
import { describe, expect, it } from "vitest";

import { gateDarkPaint, gateDarkPaintSelector } from "../../../vite.shared";

const REPO_ROOT = normalize(join(__dirname, "../../.."));

function readRepoFile(path: string): string {
    return readFileSync(join(REPO_ROOT, path), "utf8");
}

function gate(css: string): string {
    return postcss([gateDarkPaint()]).process(css, { from: undefined }).css;
}

const DARK_PAINT_SHEETS = [
    "packages/bpmn-modeler/src/styles/dark-theme/diagram-js.css",
    "packages/bpmn-modeler/src/styles/dark-theme/minimap.css",
    "packages/dmn-modeler/src/styles/dark-theme/diagram-js.css",
];

const CANVAS_HOST_CONFIGS = [
    "apps/bpmn-webview/vite.config.mts",
    "apps/dmn-webview/vite.config.mts",
    "apps/orca-plugin/vite.editor.mts",
];

const STYLE_SUBSTRING = /\[\s*style\s*[*^$~|]=/;

describe("the gate of a dark default-paint selector", () => {
    it.each([
        [
            `[data-bpmn-theme="dark"] .djs-shape > .djs-visual > [style*="fill: white"]`,
            `.modeler-dark-paint:where([data-bpmn-theme="dark"]) .djs-shape > .djs-visual > [style*="fill: white"]`,
        ],
        [
            `[data-dmn-theme="dark"] defs marker > [style*="stroke: rgb(34, 36, 42)"]`,
            `.modeler-dark-paint:where([data-dmn-theme="dark"]) defs marker > [style*="stroke: rgb(34, 36, 42)"]`,
        ],
        [
            `[data-bpmn-theme=dark]>.djs-visual>[style^="fill"]`,
            `.modeler-dark-paint:where([data-bpmn-theme="dark"])>.djs-visual>[style^="fill"]`,
        ],
    ])("keys %s on the page's dark class at the same specificity", (selector, gated) => {
        expect(gateDarkPaintSelector(selector)).toBe(gated);
    });

    it.each([
        `[data-bpmn-theme="dark"] .djs-container`,
        `.djs-shape > .djs-visual > :first-child`,
        `.modeler-dark-paint:where([data-bpmn-theme="dark"]) .djs-visual > [style*="fill: white"]`,
    ])("leaves %s as it is", (selector) => {
        expect(gateDarkPaintSelector(selector)).toBe(selector);
    });

    it.each([
        `.djs-visual > [style*="fill: white"]`,
        `.bjs-container [data-bpmn-theme="dark"] .djs-visual > [style*="fill: white"]`,
        `[data-bpmn-theme="light"] .djs-visual > [style*="fill: white"]`,
    ])("refuses %s, which no dark root leads", (selector) => {
        expect(() => gateDarkPaintSelector(selector)).toThrow(/dark theme root/);
    });
});

describe("the host build's dark default-paint gate", () => {
    it("rewrites each selector of a rule and keeps its declarations", () => {
        expect(
            gate(
                `[data-bpmn-theme="dark"] .a > [style*="fill: white"], [data-bpmn-theme="dark"] .b { fill: red !important; }`,
            ),
        ).toBe(
            `.modeler-dark-paint:where([data-bpmn-theme="dark"]) .a > [style*="fill: white"], [data-bpmn-theme="dark"] .b { fill: red !important; }`,
        );
    });

    it.each(DARK_PAINT_SHEETS)("gates every style-substring selector of %s", (path) => {
        const root = postcss.parse(gate(readRepoFile(path)));
        const selectors: string[] = [];
        root.walkRules((rule) => {
            selectors.push(...rule.selectors.filter((selector) => STYLE_SUBSTRING.test(selector)));
        });

        expect(selectors.length).toBeGreaterThan(0);
        expect(
            selectors.filter((selector) => !selector.startsWith(".modeler-dark-paint:where(")),
        ).toEqual([]);
    });

    it.each(CANVAS_HOST_CONFIGS)("runs in %s", (path) => {
        expect(readRepoFile(path)).toMatch(/gateDarkPaint\(\)/);
    });
});
