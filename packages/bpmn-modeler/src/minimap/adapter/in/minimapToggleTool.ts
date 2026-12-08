import { islandIcon, MAP, type ViewIsland } from "@miragon/bpmn-modeler-browser";

import { BOTTOM_RIGHT_CORNER } from "../../../kernel/domain/kernelNames";

interface Canvas {
    getContainer(): HTMLElement;
    focus(): void;
}

interface EventBus {
    on(event: string, priority: number, listener: () => void): void;
    on(event: string, listener: () => void): void;
}

interface Injector {
    get<T>(name: string, strict: false): T | undefined;
}

// After the minimap and before the corner attaches.
const BEFORE_THE_CORNERS = 0;
const VIEW_TOOLS_FIRST = 10;

/**
 * diagram-js-minimap's own toggle, moved into the view island: the library keeps its click, its
 * texts and `aria-expanded`. Its `title` would double the island's tooltip, so it becomes the
 * button's name.
 */
class MinimapToggleTool {
    static $inject = ["eventBus", "canvas", "injector"];

    constructor(eventBus: EventBus, canvas: Canvas, injector: Injector) {
        const island = injector.get<ViewIsland>(BOTTOM_RIGHT_CORNER, false);
        if (!island) return;
        eventBus.on("diagram.init", BEFORE_THE_CORNERS, () => {
            const toggle = canvas
                .getContainer()
                .querySelector<HTMLButtonElement>(":scope > .djs-minimap > .toggle");
            if (!toggle) return;
            toggle.classList.add("modeler-island-button");
            toggle.append(islandIcon(MAP));
            const nameFromTitle = () => {
                const name = toggle.getAttribute("title");
                if (name === null) return;
                toggle.setAttribute("aria-label", name);
                toggle.dataset.tooltip = name;
                toggle.removeAttribute("title");
            };
            nameFromTitle();
            eventBus.on("minimap.toggle", () => {
                nameFromTitle();
                // The open tooltip would still name the old action; the next hover shows the new one.
                toggle.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
            });
            // A pointer click hands the keyboard back to the canvas, as the island's own buttons do.
            toggle.addEventListener("click", (event) => {
                if (event.detail > 0) canvas.focus();
            });
            island.addTool(toggle, VIEW_TOOLS_FIRST);
        });
    }
}

export const MinimapToggleToolModule = {
    __init__: ["minimapToggleTool"],
    minimapToggleTool: ["type", MinimapToggleTool],
};
