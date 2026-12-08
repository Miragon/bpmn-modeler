import type { Translate } from "@miragon/bpmn-modeler-types";
import { CanvasCorner, type LifetimeEventBus } from "@miragon/bpmn-modeler-browser";
import HoverTooltipModule from "diagram-js/lib/features/hover-tooltip";
import PaletteTooltipComponent from "diagram-js/lib/features/palette/PaletteTooltipComponent";
import { html } from "diagram-js/lib/ui";

import { BOTTOM_LEFT_CORNER, BOTTOM_LEFT_CORNER_TEXTS } from "../../domain/kernelNames";

interface Canvas {
    getContainer(): HTMLElement;
}

interface HoverTooltip {
    add(config: {
        container: HTMLElement;
        selector: string;
        getContent(target: HTMLElement): unknown;
        getPosition(target: HTMLElement): { x: number; y: number; placement: string };
    }): void;
}

// After every module's diagram.init listener, so the palette and the islands are there.
const AFTER_EVERY_MODULE = -1000;
// Before Canvas removes its container at 500.
const BEFORE_THE_CANVAS = 1500;
// The tooltip keeps this far from its island.
const TOOLTIP_GAP = 8;

/**
 * diagram-js's hover tooltip renders on a timer it never clears on destroy, and then fails without
 * the canvas's container, so its own mouseout handler hides it while the canvas is still there.
 */
function cancelPendingTooltip(corner: HTMLElement): void {
    corner
        .querySelector("[data-tooltip]")
        ?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
}

/** The canvas's bottom-left corner: placed between the palette and the fit button, with the islands' tooltips. */
function createBottomLeftCorner(
    eventBus: LifetimeEventBus,
    canvas: Canvas,
    translate: Translate,
    hoverTooltip: HoverTooltip,
): CanvasCorner {
    const corner = CanvasCorner.create({
        corner: "bottom-left",
        label: translate(BOTTOM_LEFT_CORNER_TEXTS.label),
    });
    hoverTooltip.add({
        container: corner.element,
        selector: "[data-tooltip]",
        getContent: (target) =>
            html`<${PaletteTooltipComponent}
                title=${target.dataset.tooltip}
                shortcut=${target.dataset.shortcut}
            />`,
        getPosition: (target) => {
            const button = target.getBoundingClientRect();
            const island = (
                target.closest(".modeler-island, .modeler-island-chip") ?? target
            ).getBoundingClientRect();
            return {
                x: button.left + button.width / 2,
                y: island.top - TOOLTIP_GAP,
                placement: "top",
            };
        },
    });
    eventBus.on("diagram.init", AFTER_EVERY_MODULE, () => {
        const container = canvas.getContainer();
        corner.attach(container, container.querySelector(":scope > .fit-viewport-button"));
    });
    eventBus.on("diagram.destroy", BEFORE_THE_CANVAS, () => {
        cancelPendingTooltip(corner.element);
        corner.dispose();
    });
    return corner;
}
createBottomLeftCorner.$inject = ["eventBus", "canvas", "translate", "hoverTooltip"];

export const BottomLeftCornerModule = {
    __depends__: [HoverTooltipModule],
    __init__: [BOTTOM_LEFT_CORNER],
    [BOTTOM_LEFT_CORNER]: ["factory", createBottomLeftCorner],
};
