import type { Translate } from "@miragon/bpmn-modeler-types";
import {
    type CanvasCorner,
    type IconNode,
    islandIcon,
    PLAY,
    SQUARE,
} from "@miragon/bpmn-modeler-browser";

import { BOTTOM_LEFT_CORNER } from "../../../kernel/domain/kernelNames";
import { SIMULATE_TEXTS } from "../../domain/simulateTexts";

interface Canvas {
    getContainer(): HTMLElement;
    focus(): void;
}

interface EventBus {
    on(event: "diagram.init", priority: number, listener: () => void): void;
    on(event: "tokenSimulation.toggleMode", listener: (event: { active: boolean }) => void): void;
}

interface OptionalInjector {
    get<T>(name: string, strict: false): T | null;
}

// After token simulation's ToggleMode appended its toggle (diagram.init, default priority).
const AFTER_THE_TOGGLE = 500;
// First in the corner.
const CORNER_ORDER = 10;

/**
 * Moves token simulation's own toggle into a glass island in the canvas's bottom-left corner and
 * labels it Simulate and Stop. The vendor keeps its click, its `T` and its event; this adds the
 * button semantics it lacks.
 */
class SimulateIsland {
    static $inject = ["eventBus", "canvas", "translate", "injector"];

    private button?: HTMLElement;

    constructor(
        eventBus: EventBus,
        private readonly canvas: Canvas,
        private readonly translate: Translate,
        private readonly injector: OptionalInjector,
    ) {
        eventBus.on("diagram.init", AFTER_THE_TOGGLE, () => this.rehostToggle());
        eventBus.on("tokenSimulation.toggleMode", ({ active }) => this.showSimulating(active));
    }

    private rehostToggle(): void {
        const corner = this.injector.get<CanvasCorner>(BOTTOM_LEFT_CORNER, false);
        const toggle = this.canvas
            .getContainer()
            .querySelector<HTMLElement>(":scope > .bts-toggle-mode");
        if (!corner || !toggle) {
            return;
        }
        const island = document.createElement("div");
        island.className = "modeler-island simulate-island";
        island.append(toggle);
        corner.add(island, CORNER_ORDER);
        this.button = toggle;

        toggle.classList.add("modeler-island-button", "modeler-simulate");
        toggle.setAttribute("role", "button");
        toggle.tabIndex = 0;
        toggle.setAttribute("aria-pressed", "false");
        toggle.dataset.tooltip = this.translate(SIMULATE_TEXTS.tooltip);
        // `T` is an editor action, which only an editable surface has.
        const hasShortcut = Boolean(this.injector.get("editorActions", false));
        if (hasShortcut) {
            toggle.setAttribute("aria-keyshortcuts", "T");
            toggle.dataset.shortcut = "T";
        }
        toggle.append(
            this.label("simulate-start", PLAY, this.translate(SIMULATE_TEXTS.start)),
            this.label("simulate-stop", SQUARE, this.translate(SIMULATE_TEXTS.stop)),
        );
        // The canvas's keyboard binding hears `T` only on the canvas, so the button answers it too.
        toggle.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " " || (hasShortcut && isPlainT(event))) {
                event.preventDefault();
                toggle.click();
            }
        });
        // A pointer click hands the keyboard back to the canvas, as the fit button does.
        toggle.addEventListener("click", (event) => {
            if (event.detail > 0) {
                this.canvas.focus();
            }
        });
    }

    private label(className: string, icon: IconNode, text: string): HTMLElement {
        const label = document.createElement("span");
        label.className = className;
        const name = document.createElement("span");
        name.textContent = text;
        label.append(islandIcon(icon), name);
        return label;
    }

    private showSimulating(active: boolean): void {
        this.button?.setAttribute("aria-pressed", String(active));
    }
}

function isPlainT(event: KeyboardEvent): boolean {
    return (
        event.key.toLowerCase() === "t" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey
    );
}

export const SimulateIslandModule = {
    __init__: ["simulateIsland"],
    simulateIsland: ["type", SimulateIsland],
};
