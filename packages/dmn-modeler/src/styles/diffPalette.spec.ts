import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dmnCss = readFileSync(join(__dirname, "diff.css"), "utf8");
const bpmnCss = readFileSync(
    join(__dirname, "../../../bpmn-modeler/src/styles/diffView.css"),
    "utf8",
);
const legendCss = readFileSync(
    join(__dirname, "../../../../libs/modeler-browser/src/diffLegend.css"),
    "utf8",
);

/** The role a status property reads, e.g. `--modeler-success`. */
function legendRole(name: string): string | undefined {
    return new RegExp(`--diff-legend-${name}: var\\((--modeler-[\\w-]+)`).exec(legendCss)?.[1];
}

function dmnRole(name: string): string | undefined {
    return new RegExp(`--dmn-diff-${name}: var\\((--modeler-[\\w-]+)`).exec(dmnCss)?.[1];
}

/** The declarations of the one rule with exactly this selector, whitespace aside. */
function ruleFor(css: string, selector: string): string | undefined {
    const matches = css
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .split("}")
        .map((rule) => rule.split("{"))
        .filter(([head, body]) => body !== undefined && selectorOf(head!) === selector)
        .map(([, body]) => body!.replace(/\s+/g, " ").trim());
    expect(matches.length, `rules for ${selector}`).toBeLessThanOrEqual(1);
    return matches[0];
}

/** A rule's selector, without an at-rule such as `@import` before it. */
function selectorOf(head: string): string {
    return head.split(";").pop()!.replace(/\s+/g, " ").trim();
}

const SHAPE = (kind: string) => `.djs-shape.diff-${kind} .djs-visual > :nth-child(1)`;
const LIGHT_BPMN_SHAPE = (kind: string) =>
    `.djs-shape.diff-${kind}:not([data-bpmn-theme="dark"] *) .djs-visual > :nth-child(1)`;
// The DRD's shape bodies, named so the rules key on a tag; `:where()` keeps the BPMN weight.
const DMN_SHAPE = (scope: string, kind: string) =>
    ["rect", "path"]
        .map(
            (body) => `${scope} .djs-shape.diff-${kind} .djs-visual > :where(${body}):nth-child(1)`,
        )
        .join(", ");
const DMN_IN_LIGHT = '.dmn-diff:not([data-dmn-theme="dark"], [data-dmn-theme="dark"] *)';
const DMN_IN_DARK = '.dmn-diff:is([data-dmn-theme="dark"], [data-dmn-theme="dark"] *)';

describe("the DMN diff palette", () => {
    it.each(["added", "removed", "changed", "layout-changed"])(
        "outlines and tints a %s shape like the BPMN diff, in light and dark",
        (kind) => {
            const outline = ruleFor(bpmnCss, SHAPE(kind));
            const lightFill = ruleFor(bpmnCss, LIGHT_BPMN_SHAPE(kind));
            const darkOutline = ruleFor(bpmnCss, `[data-bpmn-theme="dark"] ${SHAPE(kind)}`);

            expect([outline, lightFill, darkOutline]).not.toContain(undefined);
            expect(ruleFor(dmnCss, DMN_SHAPE(".dmn-diff", kind))).toBe(outline);
            expect(ruleFor(dmnCss, DMN_SHAPE(DMN_IN_LIGHT, kind))).toBe(lightFill);
            expect(ruleFor(dmnCss, DMN_SHAPE(DMN_IN_DARK, kind))).toBe(darkOutline);
        },
    );

    it.each(["added", "removed", "changed", "layout-changed"])(
        "colours a %s requirement in dark mode like a BPMN connection",
        (kind) => {
            const bpmnDark = ruleFor(
                bpmnCss,
                `[data-bpmn-theme="dark"] .djs-connection.diff-${kind} .djs-visual path`,
            );
            const bpmnColor = /^stroke: (var\(--modeler-[^;]+\)) !important;$/.exec(
                bpmnDark ?? "",
            )?.[1];

            expect(bpmnColor).toBeDefined();
            expect(ruleFor(dmnCss, `${DMN_IN_DARK} .djs-connection.diff-${kind}`)).toBe(
                `--dmn-diff-edge: ${bpmnColor};`,
            );
        },
    );

    it("outlines the current change like the BPMN diff", () => {
        expect(dmnRole("current")).toBe(
            /\.diff-selected \.djs-visual \{\s*filter: drop-shadow\(\s*0 0 6px var\((--modeler-[\w-]+)/.exec(
                bpmnCss,
            )?.[1],
        );
    });

    it.each(["added", "removed", "changed", "moved"])(
        "gives the legend's %s swatch the DMN status role",
        (kind) => {
            expect(legendRole(kind)).toBeDefined();
            expect(legendRole(kind)).toBe(dmnRole(kind));
        },
    );
});

describe("the shared diff legend's stylesheet", () => {
    // The theme attributes carry high contrast, so a high contrast IDE theme in light mode keeps a light bar.
    it("paints no fill in high contrast and hovers with an outline instead", () => {
        const highContrast = ruleFor(
            legendCss,
            [
                '[data-bpmn-contrast="high"] .diff-legend',
                '[data-bpmn-contrast="high"] .diff-legend-theme',
                '[data-dmn-contrast="high"] .diff-legend',
                '[data-dmn-contrast="high"] .diff-legend-theme',
            ].join(", "),
        );

        expect(highContrast).toBeDefined();

        expect(highContrast).toContain("--diff-legend-primary-surface: transparent;");
        expect(highContrast).toContain("--diff-legend-primary-hover: transparent;");
        expect(highContrast).toContain("--diff-legend-button-hover: transparent;");
        expect(highContrast).toMatch(/--diff-legend-button-hover-outline: 1px dashed/);
    });

    // The legend hides its parts with the hidden attribute, which any author `display` rule overrides.
    it("hides the legend and every part it marks hidden", () => {
        expect(legendCss).toMatch(
            /\.diff-legend\[hidden\],\s*\.diff-legend \[hidden\]\s*\{\s*display: none;/,
        );
    });
});
