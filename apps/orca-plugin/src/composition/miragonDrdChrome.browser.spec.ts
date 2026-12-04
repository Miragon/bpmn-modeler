// The Miragon look of the DRD's chrome on the canvas, in the order Orca's DMN editor loads the sheets:
// the page and theme sheets first, then the DMN package's, with dmn-js's own, checked in Chromium.
import "../../../../packages/bpmn-modeler/src/styles/default.css";
import "../../../../libs/editor-chrome/src/panel/adapter/in/panelChrome.css";
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";
import "./orcaEditor.css";
import "../../../../packages/dmn-modeler/src/styles/canvas.css";
import "../../../../libs/modeler-browser/src/canvasOverlays.css";
import "../../../../packages/dmn-modeler/src/styles/themes.css";
import "../../../../packages/dmn-modeler/src/styles/diff.css";

import { afterEach, describe, expect, it } from "vitest";

const roots: HTMLElement[] = [];

afterEach(() => roots.splice(0).forEach((root) => root.remove()));

function drd(mode: "light" | "dark"): HTMLElement {
    const root = document.createElement("div");
    root.setAttribute("data-dmn-theme", mode);
    root.innerHTML = `
        <div class="dmn-drd-container">
            <div class="djs-container djs-parent">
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
    const rgb = `#${[red, green, blue]
        .map((channel) => channel.toString(16).padStart(2, "0"))
        .join("")}`.toUpperCase();
    return alpha === 255 ? rgb : `${rgb}/${(alpha / 255).toFixed(2)}`;
}

describe("the Miragon DRD chrome", () => {
    it("draws the light DRD palette as glass, edged and rounded, with dark glyphs", () => {
        const root = drd("light");
        const palette = style(root, ".djs-palette");

        expect(hex(palette.backgroundColor)).toBe("#FFFFFF/0.84");
        expect(palette.backdropFilter).toBe("blur(8px)");
        expect(hex(palette.borderTopColor)).toBe("#E6E2E2");
        expect(palette.borderTopLeftRadius).toBe("12px");
        expect(hex(style(root, ".djs-palette .entry").color)).toBe("#1D1D1D");
    });

    it("draws the dark DRD palette opaque and sharp, with light glyphs", () => {
        const root = drd("dark");
        const palette = style(root, ".djs-palette");

        expect(hex(palette.backgroundColor)).toBe("#2F2F2F");
        expect(palette.backdropFilter).toBe("none");
        expect(hex(palette.borderTopColor)).toBe("#464646");
        expect(hex(style(root, ".djs-palette .entry").color)).toBe("#FFFFFF");
    });

    it("gives the DRD tooltip the raised surface and an edge, and edges its popup", () => {
        const root = drd("light");

        expect(hex(style(root, ".djs-hover-tooltip").backgroundColor)).toBe("#FFFFFF");
        expect(hex(style(root, ".djs-hover-tooltip").borderTopColor)).toBe("#E6E2E2");
        expect(hex(style(root, ".djs-popup").borderTopColor)).toBe("#E6E2E2");
    });

    it("sizes the tooltip in the border box dmn-js gives every element of the DRD", () => {
        const tooltip = drd("light").querySelector(".djs-hover-tooltip")!;

        expect(getComputedStyle(tooltip).boxSizing).toBe("border-box");
        expect(tooltip.getBoundingClientRect().height).toBe(1 + 4 + 18 + 4 + 1);
    });
});
