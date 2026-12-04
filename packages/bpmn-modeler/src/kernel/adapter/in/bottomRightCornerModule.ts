import type { Translate } from "@miragon/bpmn-modeler-types";
import {
    type HoverTooltip,
    ViewCorner,
    type ViewCanvas,
    type ViewEventBus,
    type ZoomKeyboard,
} from "@miragon/bpmn-modeler-browser";
import HoverTooltipModule from "diagram-js/lib/features/hover-tooltip";

import { BOTTOM_RIGHT_CORNER } from "../../domain/kernelNames";

interface CornerEventBus extends ViewEventBus {
    on(event: string, priority: number, listener: () => void): void;
    on(event: string, listener: (event: never) => unknown): void;
}

interface Injector {
    get<T>(name: string, strict: false): T | undefined;
}

// After the bottom-left corner's attach at -1000, so it is the container's last child.
const AFTER_THE_LEFT_CORNER = -1001;
// Before Canvas removes its container at 500.
const BEFORE_THE_CANVAS = 1500;

/**
 * The canvas's bottom-right corner with the view island; its service is the `ViewIsland` view
 * tools join. The zoom keys go through diagram-js's keyboard (the viewer's and the diff panes'
 * included), so a surface built with `keyboard.bind: false` zooms by pointer and Tab only.
 */
function createBottomRightCorner(
    eventBus: CornerEventBus,
    canvas: ViewCanvas,
    translate: Translate,
    hoverTooltip: HoverTooltip,
    injector: Injector,
) {
    const corner = ViewCorner.create({
        canvas,
        eventBus,
        translate,
        hoverTooltip,
        keyboard: injector.get<ZoomKeyboard>("keyboard", false),
    });
    eventBus.on("diagram.init", AFTER_THE_LEFT_CORNER, () => corner.attach());
    eventBus.on("attach", () => corner.syncKeyHints());
    eventBus.on("diagram.destroy", BEFORE_THE_CANVAS, () => corner.dispose());
    return corner.island;
}
createBottomRightCorner.$inject = ["eventBus", "canvas", "translate", "hoverTooltip", "injector"];

export const BottomRightCornerModule = {
    __depends__: [HoverTooltipModule],
    __init__: [BOTTOM_RIGHT_CORNER],
    [BOTTOM_RIGHT_CORNER]: ["factory", createBottomRightCorner],
};
