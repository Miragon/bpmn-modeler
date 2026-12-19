import { createElement, islandIcon, PLAY, SQUARE } from "@miragon/bpmn-modeler-browser";
import { MutableDisposable } from "@miragon/bpmn-modeler-types";

import { SIMULATION_TEXTS } from "../../domain/simulationTexts";

/** The slice of a dmn-js view the island needs; `null` or `undefined` where a view has no such service. */
export interface SimulationViewer {
    get<T>(name: string, strict: false): T | null | undefined;
}

export interface SimulationBinding {
    viewer: SimulationViewer | undefined;
    /** Whether `T` on this view's canvas toggles the simulation, so the button may announce it. */
    shortcut: boolean;
    /** Where a pointer click hands the keyboard; the decision table has no canvas to take it. */
    focusCanvas?: () => void;
}

interface DmnSimulationService {
    toggle(active?: boolean): void;
    isActive(): boolean;
    isAvailable(): boolean;
}

interface SimulationEventBus {
    on(event: string, listener: (event: SimulationEvent) => void): void;
    off(event: string, listener: (event: SimulationEvent) => void): void;
}

interface SimulationEvent {
    active?: boolean;
    available?: boolean;
}

type Translate = (text: string) => string;

const FOCUSABLE = "input, select, textarea, button";

/**
 * Simulate in the bottom-left corner of the DRD and the decision tables. `@emaarco/dmn-js-simulation`
 * renders its one-row form into the bar after the button while the simulation runs; the island only
 * switches it, on whichever view it is bound to, and follows that view's state.
 */
export class DmnSimulateIsland {
    readonly element = createElement("div", "modeler-island simulate-island dmn-simulate-island");
    readonly bar = createElement("div", "dmn-simulation-bar");

    private readonly button = createElement("button", "modeler-island-button modeler-simulate");
    private readonly start = createElement("span", "simulate-start");
    private readonly stop = createElement("span", "simulate-stop");
    private readonly binding = new MutableDisposable();
    private simulation?: DmnSimulationService;
    private focusCanvas?: () => void;
    private startedFromKeyboard = false;
    private pendingFocus?: MutationObserver;

    constructor(translate: Translate) {
        this.button.type = "button";
        this.button.addEventListener("click", (event) => this.handleClick(event));
        this.button.setAttribute("aria-pressed", "false");
        this.start.append(islandIcon(PLAY), createElement("span", "simulate-label"));
        this.stop.append(islandIcon(SQUARE), createElement("span", "simulate-label"));
        this.button.append(this.start, this.stop);
        this.bar.addEventListener("keydown", (event) => this.handleBarKey(event));
        this.element.append(
            this.button,
            createElement("span", "modeler-island-separator"),
            this.bar,
        );
        this.element.hidden = true;
        this.relabel(translate);
    }

    /** Follows `viewer` instead of the view bound before; a view without the simulation hides the island. */
    bind({ viewer, shortcut, focusCanvas }: SimulationBinding): void {
        this.binding.set(undefined);
        this.stopWaitingForTheRow();
        this.focusCanvas = focusCanvas;
        this.announceShortcut(shortcut);
        const simulation = viewer?.get<DmnSimulationService>("dmnSimulation", false) ?? undefined;
        const eventBus = viewer?.get<SimulationEventBus>("eventBus", false) ?? undefined;
        this.simulation = simulation;
        this.element.hidden = !simulation?.isAvailable();
        this.showActive(simulation?.isActive() ?? false);
        if (!simulation || !eventBus) {
            return;
        }
        const onToggle = ({ active }: SimulationEvent) => this.showActive(Boolean(active));
        const onAvailability = ({ available }: SimulationEvent) => {
            this.element.hidden = !available;
        };
        eventBus.on("dmnSimulation.toggle", onToggle);
        eventBus.on("dmnSimulation.availability", onAvailability);
        this.binding.set(() => {
            eventBus.off("dmnSimulation.toggle", onToggle);
            eventBus.off("dmnSimulation.availability", onAvailability);
        });
    }

    /** Runs `work`, during which the library may render the row again, and refocuses the field that had the keyboard. */
    async keepFocusAcross<T>(work: () => Promise<T>): Promise<T> {
        const fields = [...this.bar.querySelectorAll(FOCUSABLE)];
        const focused = fields.indexOf(document.activeElement as Element);
        try {
            return await work();
        } finally {
            if (focused >= 0) {
                this.focusFieldOnceRendered(focused);
            }
        }
    }

    relabel(translate: Translate): void {
        this.start.lastElementChild!.textContent = translate(SIMULATION_TEXTS.start);
        this.stop.lastElementChild!.textContent = translate(SIMULATION_TEXTS.stop);
        this.button.dataset.tooltip = translate(SIMULATION_TEXTS.tooltip);
    }

    dispose(): void {
        this.binding.dispose();
        this.stopWaitingForTheRow();
        this.simulation = undefined;
        this.element.remove();
    }

    private handleClick(event: MouseEvent): void {
        const simulation = this.simulation;
        if (!simulation) {
            return;
        }
        // Enter and Space click with no pointer detail.
        const fromKeyboard = event.detail === 0;
        this.startedFromKeyboard = fromKeyboard && !simulation.isActive();
        simulation.toggle();
        if (!fromKeyboard) {
            this.focusCanvas?.();
        }
    }

    private showActive(active: boolean): void {
        this.button.setAttribute("aria-pressed", String(active));
        if (active && this.startedFromKeyboard) {
            this.focusFieldOnceRendered(0);
        } else if (!active) {
            this.stopWaitingForTheRow();
        }
        this.startedFromKeyboard = false;
    }

    // The library may render the row after its own event.
    private focusFieldOnceRendered(index: number): void {
        this.stopWaitingForTheRow();
        const focusField = () => {
            const field = this.bar.querySelectorAll<HTMLElement>(FOCUSABLE)[index];
            field?.focus();
            return Boolean(field);
        };
        if (focusField()) {
            return;
        }
        this.pendingFocus = new MutationObserver(() => {
            if (focusField()) {
                this.stopWaitingForTheRow();
            }
        });
        this.pendingFocus.observe(this.bar, { childList: true, subtree: true });
    }

    private stopWaitingForTheRow(): void {
        this.pendingFocus?.disconnect();
        this.pendingFocus = undefined;
    }

    // An open native dropdown keeps Escape to itself, so a select's Escape here means the row's.
    private handleBarKey(event: KeyboardEvent): void {
        if (event.key !== "Escape") {
            return;
        }
        event.preventDefault();
        this.simulation?.toggle(false);
        this.button.focus();
    }

    private announceShortcut(shortcut: boolean): void {
        if (shortcut) {
            this.button.setAttribute("aria-keyshortcuts", "T");
            this.button.dataset.shortcut = "T";
        } else {
            this.button.removeAttribute("aria-keyshortcuts");
            delete this.button.dataset.shortcut;
        }
    }
}
