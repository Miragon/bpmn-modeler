// The Miragon look of diagram-js's chrome on the canvas, in the order Orca's BPMN editor loads the
// sheets: the theme first, then the package's, checked in Chromium.
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";
import "../../../../packages/bpmn-modeler/src/styles/themesWithoutElementTemplates.css";

import { afterEach, describe, expect, it } from "vitest";

const roots: HTMLElement[] = [];

afterEach(() => roots.splice(0).forEach((root) => root.remove()));

function canvas(attributes: Record<string, string>): HTMLElement {
    const root = document.createElement("div");
    for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
    root.innerHTML = `
        <div class="bjs-container">
            <div class="djs-container djs-parent bio-theme-parent">
                <div class="djs-palette open"><div class="djs-palette-entries">
                    <div class="group"><div class="entry" data-action="hand-tool"></div></div>
                </div></div>
                <div class="djs-context-pad open"><div class="group"><div class="entry"></div></div></div>
                <div class="djs-popup"></div>
                <div class="djs-hover-tooltip-container"><div class="djs-hover-tooltip djs-hover-tooltip--right">
                    <span>Hand</span><kbd class="djs-palette-tooltip-shortcut">H</kbd>
                </div></div>
            </div>
        </div>`;
    document.body.append(root);
    roots.push(root);
    return root;
}

const style = (root: HTMLElement, selector: string) =>
    getComputedStyle(root.querySelector(selector)!);

/** `#RRGGBB`, or `#RRGGBB/alpha` when the colour lets the canvas through. */
function hex(colour: string): string {
    const context = document.createElement("canvas").getContext("2d")!;
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = colour;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
    const rgb =
        `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
    return alpha === 255 ? rgb : `${rgb}/${(alpha / 255).toFixed(2)}`;
}

describe("the Miragon canvas chrome", () => {
    it("draws the light palette as glass, edged and rounded, with dark glyphs", () => {
        const root = canvas({ "data-bpmn-theme": "light" });
        const palette = style(root, ".djs-palette");

        expect(hex(palette.backgroundColor)).toBe("#FFFFFF/0.84");
        expect(palette.backdropFilter).toBe("blur(8px)");
        expect(hex(palette.borderTopColor)).toBe("#E6E2E2");
        expect(palette.borderTopLeftRadius).toBe("12px");
        expect(hex(style(root, ".djs-palette .entry").color)).toBe("#1D1D1D");
        expect(style(root, ".djs-palette .entry").borderTopLeftRadius).toBe("6px");
    });

    it("draws the dark palette opaque and sharp, with light glyphs", () => {
        const root = canvas({ "data-bpmn-theme": "dark" });
        const palette = style(root, ".djs-palette");

        expect(hex(palette.backgroundColor)).toBe("#2F2F2F");
        expect(palette.backdropFilter).toBe("none");
        expect(hex(palette.borderTopColor)).toBe("#464646");
        expect(hex(style(root, ".djs-palette .entry").color)).toBe("#FFFFFF");
    });

    it("drops the glass and the shadow under high contrast", () => {
        const root = canvas({ "data-bpmn-theme": "light", "data-bpmn-contrast": "high" });
        const palette = style(root, ".djs-palette");

        expect(hex(palette.backgroundColor)).toBe("#FFFFFF");
        expect([palette.backdropFilter, palette.boxShadow]).toEqual(["none", "none"]);
    });

    it.each([
        ["light", "#FFFFFF", "#E6E2E2", "#F9F7F7"],
        ["dark", "#2F2F2F", "#464646", "#1D1D1D"],
    ])(
        "gives the %s tooltip the raised surface, an edge and the shortcut on the canvas",
        (mode, surface, line, canvasColour) => {
            const root = canvas({ "data-bpmn-theme": mode });
            const tooltip = style(root, ".djs-hover-tooltip");

            expect(hex(tooltip.backgroundColor)).toBe(surface);
            expect(hex(tooltip.borderTopColor)).toBe(line);
            expect(hex(style(root, ".djs-palette-tooltip-shortcut").backgroundColor)).toBe(
                canvasColour,
            );
        },
    );

    it("edges and rounds the popup, and puts the pad on the raised surface with text-coloured icons", () => {
        const root = canvas({ "data-bpmn-theme": "light" });

        expect(hex(style(root, ".djs-popup").borderTopColor)).toBe("#E6E2E2");
        expect(style(root, ".djs-popup").borderTopLeftRadius).toBe("12px");
        expect(hex(style(root, ".djs-context-pad .entry").backgroundColor)).toBe("#FFFFFF");
        expect(hex(style(root, ".djs-context-pad .entry").color)).toBe("#1D1D1D");
    });
});
