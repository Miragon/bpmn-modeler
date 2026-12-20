// The DMN diff's markers over the neutral roles. The diff sheet loads before the theme sheet, the
// stricter order (the package's index loads it after), so a tie with the dark default paint would show.
import "./diff.css";
import "./themes.css";

import { afterEach, describe, expect, it } from "vitest";

import {
    contrastRatio,
    WCAG_NON_TEXT_CONTRAST,
} from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

type Kind = "added" | "removed" | "changed" | "layout-changed";
type Mode = "light" | "dark";

const LOOK: Record<Kind, { lightStroke: string; darkStroke: string; lightFill: string }> = {
    "added": { lightStroke: "text", darkStroke: "success", lightFill: "success-surface" },
    "removed": { lightStroke: "danger", darkStroke: "danger", lightFill: "danger-surface" },
    "changed": { lightStroke: "info", darkStroke: "info", lightFill: "info-surface" },
    "layout-changed": { lightStroke: "text", darkStroke: "warning", lightFill: "warning-surface" },
};
const KINDS = Object.keys(LOOK) as Kind[];
const PALETTE: [string, string][] = [
    ["added", "success"],
    ["removed", "danger"],
    ["changed", "info"],
    ["moved", "warning"],
    ["current", "interaction"],
];

const marked = (kind: Kind) => `
    <g class="djs-element djs-shape diff-${kind}" data-part="shape-${kind}"><g class="djs-visual">
        <rect style="stroke: rgb(34, 36, 42); stroke-width: 2px; fill: white"></rect>
    </g></g>
    <g class="djs-element djs-shape diff-${kind}" data-part="path-shape-${kind}"><g class="djs-visual">
        <path style="stroke: rgb(34, 36, 42); stroke-width: 2px; fill: white"></path>
    </g></g>
    <g class="djs-element djs-connection diff-${kind}" data-part="edge-${kind}"><g class="djs-visual">
        <path style="fill: none; stroke-width: 1px; stroke: rgb(34, 36, 42)"></path>
    </g></g>`;

const mounted: HTMLElement[] = [];

afterEach(() => mounted.splice(0).forEach((node) => node.remove()));

/** A pane as `DmnDiffViewer` builds it: the theme attributes sit on `.dmn-diff` itself. */
function pane(mode?: Mode, contrast?: "high") {
    const root = document.createElement("div");
    root.className = "dmn-diff";
    if (mode) root.setAttribute("data-dmn-theme", mode);
    if (contrast) root.setAttribute("data-dmn-contrast", contrast);
    root.innerHTML = `
        <div class="dmn-drd-container">
            <div class="djs-container djs-parent">
                <svg width="400" height="200">${KINDS.map(marked).join("")}</svg>
            </div>
        </div>`;
    document.body.append(root);
    mounted.push(root);
    const paint = (part: string) =>
        getComputedStyle(root.querySelector(`[data-part="${part}"] .djs-visual > *`)!);
    const resolved = (value: string) => {
        const probe = document.createElement("i");
        probe.style.color = value;
        root.append(probe);
        const colour = getComputedStyle(probe).color;
        probe.remove();
        return colour;
    };
    return {
        shape: (kind: Kind) => paint(`shape-${kind}`),
        pathShape: (kind: Kind) => paint(`path-shape-${kind}`),
        edge: (kind: Kind) => paint(`edge-${kind}`),
        role: (name: string) => resolved(`var(--modeler-${name})`),
        resolved,
    };
}

describe("the DMN diff palette", () => {
    it.each(["light", "dark"] as const)("reads the status roles in %s", (mode) => {
        const { role, resolved } = pane(mode);

        for (const [status, statusRole] of PALETTE) {
            expect(resolved(`var(--dmn-diff-${status})`), status).toBe(role(statusRole));
        }
    });

    it("falls back to the neutral light roles without a theme attribute", () => {
        const outside = pane();
        const light = pane("light");

        for (const [status] of PALETTE) {
            expect(outside.resolved(`var(--dmn-diff-${status})`), status).toBe(
                light.resolved(`var(--dmn-diff-${status})`),
            );
        }
    });
});

describe("the DRD diff markers", () => {
    it.each(KINDS)("tints a light %s decision and outlines it from the roles", (kind) => {
        const { shape, edge, role } = pane("light");

        expect(shape(kind).stroke).toBe(role(LOOK[kind].lightStroke));
        expect(shape(kind).fill).toBe(role(LOOK[kind].lightFill));
        expect(edge(kind).stroke).toBe(role(LOOK[kind].lightStroke));
    });

    it.each(KINDS)(
        "puts the status of a dark %s element on its stroke, over the dark default paint",
        (kind) => {
            const { shape, edge, role } = pane("dark");

            expect(shape(kind).stroke).toBe(role(LOOK[kind].darkStroke));
            expect(shape(kind).strokeWidth).toBe("3px");
            expect(edge(kind).stroke).toBe(role(LOOK[kind].darkStroke));
        },
    );

    // dmn-js draws a knowledge source's or a business knowledge model's body as a path.
    it.each(
        KINDS.flatMap((kind) => (["light", "dark"] as const).map((mode) => [kind, mode] as const)),
    )("marks a path body like a rect body: %s, in %s", (kind, mode) => {
        const { shape, pathShape } = pane(mode);
        const look = ({ stroke, strokeWidth, fill }: CSSStyleDeclaration) => ({
            stroke,
            strokeWidth,
            fill,
        });

        expect(look(pathShape(kind))).toEqual(look(shape(kind)));
    });

    it.each(KINDS)("draws a %s marker in neutral light without a theme attribute", (kind) => {
        const outside = pane();
        const light = pane("light");

        expect(outside.shape(kind).stroke).toBe(light.shape(kind).stroke);
        expect(outside.shape(kind).fill).toBe(light.shape(kind).fill);
        expect(outside.edge(kind).stroke).toBe(light.edge(kind).stroke);
    });

    it.each([
        ["light", undefined],
        ["light", "high"],
        ["dark", undefined],
        ["dark", "high"],
    ] as const)("keeps every marker at 3:1 in %s (contrast %s)", (mode, contrast) => {
        const { shape, edge, role } = pane(mode, contrast);

        for (const kind of KINDS) {
            // The outline sits on the shape's own fill: the tint in light, the plot in dark.
            expect(
                contrastRatio(shape(kind).stroke, shape(kind).fill),
                kind,
            ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
            expect(contrastRatio(edge(kind).stroke, role("canvas")), kind).toBeGreaterThanOrEqual(
                WCAG_NON_TEXT_CONTRAST,
            );
        }
    });
});
