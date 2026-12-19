import { afterEach, describe, expect, it } from "vitest";

import { DIFF_MARKERS, DIFF_SELECTED_MARKER } from "@miragon/bpmn-modeler-types";

/** WCAG's 3:1 for graphics; the contrast helper comes from the spec, as a fixture may not reach outside the package. */
const WCAG_NON_TEXT_CONTRAST = 3;

type Kind = keyof typeof DIFF_MARKERS;
type Mode = "light" | "dark";

// Light tints the fill and draws green and amber as a text contour; dark puts the status on the stroke.
const LOOK: Record<Kind, { lightStroke: string; darkStroke: string; lightFill: string }> = {
    added: { lightStroke: "text", darkStroke: "success", lightFill: "success-surface" },
    removed: { lightStroke: "danger", darkStroke: "danger", lightFill: "danger-surface" },
    changed: { lightStroke: "info", darkStroke: "info", lightFill: "info-surface" },
    layoutChanged: { lightStroke: "text", darkStroke: "warning", lightFill: "warning-surface" },
};
const KINDS = Object.keys(LOOK) as Kind[];

// bpmn-js's default paint, which the dark sheet recolours by value.
const markedElements = (marker: string) => `
    <g class="djs-element djs-shape ${marker}" data-part="shape-${marker}"><g class="djs-visual">
        <rect style="stroke: rgb(34, 36, 42); stroke-width: 2px; fill: white"></rect>
    </g></g>
    <g class="djs-element djs-connection ${marker}" data-part="flow-${marker}"><g class="djs-visual">
        <path style="fill: none; stroke-width: 2px; stroke: rgb(34, 36, 42)"></path>
    </g></g>`;

const mounted: HTMLElement[] = [];

function pane(attributes: Record<string, string>) {
    const root = document.createElement("div");
    for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
    root.innerHTML = `
        <div class="bjs-container">
            <div class="djs-container djs-parent">
                <svg width="400" height="200">
                    ${[...Object.values(DIFF_MARKERS), DIFF_SELECTED_MARKER].map(markedElements).join("")}
                </svg>
            </div>
        </div>`;
    document.body.append(root);
    mounted.push(root);
    const paint = (part: string) =>
        getComputedStyle(root.querySelector(`[data-part="${part}"] .djs-visual > *`)!);
    return {
        root,
        shape: (kind: Kind) => paint(`shape-${DIFF_MARKERS[kind]}`),
        flow: (kind: Kind) => paint(`flow-${DIFF_MARKERS[kind]}`),
        glow: () =>
            getComputedStyle(
                root.querySelector(`[data-part="shape-${DIFF_SELECTED_MARKER}"] .djs-visual`)!,
            ).filter,
        role: (name: string) => resolved(root, `var(--modeler-${name})`),
    };
}

function resolved(element: HTMLElement, value: string): string {
    const probe = document.createElement("i");
    probe.style.color = value;
    element.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

const themed = (mode: Mode, contrast?: "high") => ({
    "data-bpmn-theme": mode,
    ...(contrast ? { "data-bpmn-contrast": contrast } : {}),
});

/** The diff markers' look, for one bundle's sheets in that bundle's order. */
export function describeDiffMarkers(
    bundle: string,
    contrastRatio: (foreground: string, background: string) => number,
): void {
    describe(`the diff markers in the ${bundle}`, () => {
        afterEach(() => mounted.splice(0).forEach((node) => node.remove()));

        it.each(KINDS)("tints a light %s shape and outlines it from the roles", (kind) => {
            const { shape, flow, role } = pane(themed("light"));

            expect(shape(kind).stroke).toBe(role(LOOK[kind].lightStroke));
            expect(shape(kind).fill).toBe(role(LOOK[kind].lightFill));
            expect(shape(kind).strokeWidth).toBe("2px");
            expect(flow(kind).stroke).toBe(role(LOOK[kind].lightStroke));
        });

        it.each(KINDS)(
            "puts the status of a dark %s element on its stroke, over the dark default paint",
            (kind) => {
                const { shape, flow, role } = pane(themed("dark"));

                expect(shape(kind).stroke).toBe(role(LOOK[kind].darkStroke));
                expect(shape(kind).strokeWidth).toBe("3px");
                expect(shape(kind).fill).toBe(role("plot"));
                expect(flow(kind).stroke).toBe(role(LOOK[kind].darkStroke));
            },
        );

        // A `DiffViewer` sets no theme attribute: the markers fall back to the neutral light roles.
        it.each(KINDS)("draws a %s marker in neutral light outside any instance root", (kind) => {
            const outside = pane({});
            const light = pane(themed("light"));

            expect(outside.shape(kind).stroke).toBe(light.shape(kind).stroke);
            expect(outside.shape(kind).fill).toBe(light.shape(kind).fill);
            expect(outside.flow(kind).stroke).toBe(light.flow(kind).stroke);
        });

        it.each(["light", "dark"] as const)(
            "lets the current change glow in the interaction role, %s",
            (mode) => {
                const { glow, role } = pane(themed(mode));

                expect(glow()).toContain(role("interaction"));
            },
        );

        it.each([
            ["light", undefined],
            ["light", "high"],
            ["dark", undefined],
            ["dark", "high"],
        ] as const)("keeps every marker at 3:1 in %s (contrast %s)", (mode, contrast) => {
            const { shape, flow, role } = pane(themed(mode, contrast));

            // A shape's outline sits on its own fill, the tint in light and the plot in dark; a flow on the canvas.
            for (const kind of KINDS) {
                expect(
                    contrastRatio(shape(kind).stroke, shape(kind).fill),
                    kind,
                ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
                expect(
                    contrastRatio(flow(kind).stroke, role("canvas")),
                    kind,
                ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
            }
        });
    });
}
