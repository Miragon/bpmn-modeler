import PaletteTooltipComponent from "diagram-js/lib/features/palette/PaletteTooltipComponent";
import { html } from "diagram-js/lib/ui";

export interface HoverTooltip {
    add(config: {
        container: HTMLElement;
        selector: string;
        getContent(target: HTMLElement): unknown;
        getPosition(target: HTMLElement): { x: number; y: number; placement: string };
    }): void;
}

// The tooltip keeps this far from its island.
const TOOLTIP_GAP = 8;

/** Shows a corner's `[data-tooltip]` buttons' names and keys above their island. */
export function registerCornerTooltips(hoverTooltip: HoverTooltip, corner: HTMLElement): void {
    hoverTooltip.add({
        container: corner,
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
}

/**
 * diagram-js's hover tooltip renders on a timer it never clears on destroy, and then fails without
 * the canvas's container, so its own mouseout handler hides it while the canvas is still there.
 */
export function cancelPendingTooltip(corner: HTMLElement): void {
    corner
        .querySelector("[data-tooltip]")
        ?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
}
