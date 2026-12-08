// The Miragon look of the canvas's bottom-left corner (Simulate and the lint chip), in the order Orca's
// BPMN editor loads the sheets: the theme first, then the package's, checked in Chromium.
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";
import "../../../../packages/bpmn-modeler/src/styles/themesWithoutElementTemplates.css";
import "../../../../packages/bpmn-modeler/src/styles/features/lint.css";

import { afterEach, describe, expect, it } from "vitest";

import { contrastRatio } from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

const roots: HTMLElement[] = [];

afterEach(() => roots.splice(0).forEach((root) => root.remove()));

function canvas(mode: "light" | "dark", lintState: "on" | "off" = "on", pressed = false) {
    const root = document.createElement("div");
    root.setAttribute("data-bpmn-theme", mode);
    root.innerHTML = `
        <div class="bjs-container">
            <div class="djs-container djs-parent bio-theme-parent bts-container">
                <div class="modeler-canvas-corner" data-corner="bottom-left">
                    <div class="modeler-island simulate-island">
                        <div class="bts-toggle-mode modeler-island-button modeler-simulate" role="button" aria-pressed="${pressed}">
                            <span class="simulate-start">Simulate</span>
                        </div>
                    </div>
                    <div class="modeler-island-chip lint-chip" data-state="${lintState}">
                        <button class="lint-switch" role="switch" aria-checked="${lintState === "on"}">
                            <span class="modeler-switch"></span><span>Lint</span>
                        </button>
                        <button class="bjsl-button" aria-pressed="true">
                            <span class="lint-count lint-count-warning"><svg></svg>1</span>
                        </button>
                    </div>
                </div>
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

describe("the Miragon bottom-left corner", () => {
    it("draws Simulate's island as glass in light and opaque in dark", () => {
        expect(hex(style(canvas("light"), ".simulate-island").backgroundColor)).toBe(
            "#FFFFFF/0.84",
        );
        expect(hex(style(canvas("dark"), ".simulate-island").backgroundColor)).toBe("#2F2F2F");
    });

    it("fills a running Simulate with the brand blue and white", () => {
        const button = style(canvas("light", "on", true), ".bts-toggle-mode");

        expect([hex(button.backgroundColor), hex(button.color)]).toEqual(["#335DE5", "#FFFFFF"]);
    });

    it("draws the switch on in the brand blue", () => {
        expect(hex(style(canvas("light"), ".modeler-switch").backgroundColor)).toBe("#335DE5");
    });

    it("lays a switched-off chip on the canvas with a dashed edge", () => {
        const chip = style(canvas("light", "off"), ".lint-chip");

        expect([hex(chip.backgroundColor), chip.borderTopStyle, hex(chip.borderTopColor)]).toEqual([
            "#F9F7F7",
            "dashed",
            "#8F8A8A",
        ]);
    });

    it("keeps the warning mark at 3:1 on the light glass", () => {
        const root = canvas("light");

        expect(
            contrastRatio(style(root, ".lint-count-warning svg").color, "#FFFFFF"),
        ).toBeGreaterThanOrEqual(3);
    });
});
