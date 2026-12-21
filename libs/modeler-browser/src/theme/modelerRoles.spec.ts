import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const LIGHT = readFileSync(join(__dirname, "modelerRoles.light.css"), "utf8");
const DARK = readFileSync(join(__dirname, "modelerRoles.dark.css"), "utf8");

const ROLES = [
    "canvas",
    "surface",
    "surface-raised",
    "hover",
    "plot",
    "line",
    "outline",
    "text",
    "text-subtle",
    "link",
    "focus",
    "interaction",
    "accent",
    "on-accent",
    "success",
    "warning",
    "warning-strong",
    "danger",
    "info",
    "success-surface",
    "warning-surface",
    "danger-surface",
    "info-surface",
    "radius-sm",
    "radius-md",
    "radius-lg",
    "shadow-1",
    "shadow-2",
    "shadow-3",
    "chrome-opacity",
    "chrome-backdrop",
].map((role) => `--modeler-${role}`);

const HIGH_CONTRAST_ROLES = ["--modeler-line", "--modeler-outline", "--modeler-text-subtle"];

function withoutComments(css: string): string {
    return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** The custom properties each rule declares, keyed by its normalised selector list. */
function rolesBySelector(css: string): Map<string, string[]> {
    const rules = new Map<string, string[]>();
    const body = withoutComments(css).replace(
        /^\s*@layer\s+modeler-roles\s*\{([\s\S]*)\}\s*$/,
        "$1",
    );
    for (const [, selector, declarations] of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const key = selector
            .split(",")
            .map((part) => part.trim())
            .join(", ");
        rules.set(
            key,
            [...declarations.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name),
        );
    }
    return rules;
}

describe("modeler roles", () => {
    const light = rolesBySelector(LIGHT);
    const dark = rolesBySelector(DARK);

    it("declares every role for both families in light", () => {
        expect(light.get(":where([data-bpmn-theme]), :where([data-dmn-theme])")?.sort()).toEqual(
            [...ROLES].sort(),
        );
    });

    it("declares every role for both families in dark", () => {
        expect(dark.get('[data-bpmn-theme="dark"], [data-dmn-theme="dark"]')?.sort()).toEqual(
            [...ROLES].sort(),
        );
    });

    // A neutral font would replace each library's own default; a theme sets them or the libraries keep theirs.
    it.each([
        ["light", LIGHT],
        ["dark", DARK],
    ])("leaves the font roles unset in the %s sheet", (_, css) => {
        expect(withoutComments(css)).not.toMatch(/--modeler-font/);
    });

    it("raises the subtle roles for high contrast in both modes", () => {
        expect(
            light
                .get(
                    '[data-bpmn-theme][data-bpmn-contrast="high"], [data-dmn-theme][data-dmn-contrast="high"]',
                )
                ?.sort(),
        ).toEqual([...HIGH_CONTRAST_ROLES].sort());
        expect([...dark.keys()]).toEqual(['[data-bpmn-theme="dark"], [data-dmn-theme="dark"]']);
    });

    it.each([
        ["light", LIGHT],
        ["dark", DARK],
    ])(
        "keeps the %s sheet inside the modeler-roles layer, so any unlayered theme wins",
        (_, css) => {
            expect(withoutComments(css).trim()).toMatch(/^@layer modeler-roles \{[\s\S]*\}$/);
        },
    );

    it.each([
        ["light", LIGHT],
        ["dark", DARK],
    ])("keeps the %s sheet neutral: no brand and no IDE colour", (_, css) => {
        expect(withoutComments(css)).not.toMatch(/--cd-|--vscode-/);
    });

    it.each([
        ["light", LIGHT],
        ["dark", DARK],
    ])("declares only roles in the %s sheet", (_, css) => {
        expect(withoutComments(css)).not.toMatch(/(^|[;{\s])(?!--)[a-z-]+\s*:\s*[^;{}]+;/);
    });
});
