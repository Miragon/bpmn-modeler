import type { Translate } from "@miragon/bpmn-modeler-types";
import {
    cancelPendingTooltip,
    CanvasCorner,
    type HoverTooltip,
    type LifetimeEventBus,
    registerCornerTooltips,
} from "@miragon/bpmn-modeler-browser";
import HoverTooltipModule from "diagram-js/lib/features/hover-tooltip";

import { BOTTOM_LEFT_CORNER, BOTTOM_LEFT_CORNER_TEXTS } from "../../domain/kernelNames";

interface Canvas {
    getContainer(): HTMLElement;
}

// After every module's diagram.init listener, so the palette and the islands are there.
const AFTER_EVERY_MODULE = -1000;
// Before Canvas removes its container at 500.
const BEFORE_THE_CANVAS = 1500;

/** The canvas's bottom-left corner: placed between the palette and the bottom-right corner, with the islands' tooltips. */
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
    registerCornerTooltips(hoverTooltip, corner.element);
    eventBus.on("diagram.init", AFTER_EVERY_MODULE, () => {
        const container = canvas.getContainer();
        // Before the bottom-right corner, whichever module attaches first: the Tab order runs left to right.
        corner.attach(container, container.querySelector(':scope > [data-corner="bottom-right"]'));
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
