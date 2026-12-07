import type { Translate } from "@miragon/bpmn-modeler-types";
import {
    type CanvasCorner,
    type IconNode,
    islandIcon,
    PAUSE,
    PLAY,
    ROTATE_CCW,
    SCROLL_TEXT,
    X,
} from "@miragon/bpmn-modeler-browser";

import { BOTTOM_LEFT_CORNER } from "../../../kernel/domain/kernelNames";
import { SIMULATE_TEXTS } from "../../domain/simulateTexts";
import type { TrailStep, TrailStepKind } from "../../domain/simulationTrail";
import { SimulationRun, type SimulationRunState } from "./simulationRun";

interface Canvas {
    getContainer(): HTMLElement;
    focus(): void;
}

interface OptionalInjector {
    get<T>(name: string, strict: false): T | null;
}

interface Keyboard {
    addListener(
        priority: number,
        listener: (event: { keyEvent: KeyboardEvent }) => boolean | void,
    ): void;
}

// After Simulate (10), before the lint chip (20), which hides while the simulation is on.
const CORNER_ORDER = 15;
// Above token simulation's own keys (10000), so `L` opens this log and not the plugin's hidden one.
const ABOVE_THE_PLUGIN_KEYS = 10001;
const SVG = "http://www.w3.org/2000/svg";
const KIND_SHAPES: Record<TrailStepKind, readonly [string, Readonly<Record<string, string>>]> = {
    event: ["circle", { cx: "12", cy: "12", r: "8" }],
    gateway: ["path", { d: "M12 3 21 12 12 21 3 12Z" }],
    activity: ["rect", { x: "3", y: "6", width: "18", height: "12", rx: "3" }],
};

/**
 * The token simulation's controls while it is on: a toolbar island beside Stop (▶/❚❚, reset,
 * speed, log) and the log docked at the canvas's right. They replace the plugin's palette, speed
 * bar, scopes, notifications and log, which `tokenSimulationChrome.css` hides.
 */
class SimulationControls {
    static $inject = ["simulationRun", "canvas", "translate", "injector"];

    private readonly toolbar = document.createElement("div");

    private readonly play: HTMLButtonElement;

    private readonly reset: HTMLButtonElement;

    private readonly speed: HTMLButtonElement;

    private readonly logButton: HTMLButtonElement;

    private readonly log = document.createElement("section");

    private readonly rows = document.createElement("div");

    private logOpen = false;

    private readonly hasKeys: boolean;

    constructor(
        private readonly run: SimulationRun,
        private readonly canvas: Canvas,
        private readonly translate: Translate,
        injector: OptionalInjector,
    ) {
        // The plugin's keys are editor bindings, which only an editable surface has.
        this.hasKeys = Boolean(injector.get("editorActions", false));
        this.play = this.button("simulation-play", () => run.playPause());
        this.reset = this.button(
            "simulation-reset",
            () => run.reset(),
            ROTATE_CCW,
            SIMULATE_TEXTS.reset,
            "R",
        );
        this.speed = this.button("simulation-speed", () => run.cycleSpeed());
        this.speed.dataset.tooltip = translate(SIMULATE_TEXTS.speed);
        this.logButton = this.button(
            "simulation-log-toggle",
            () => this.showLog(!this.logOpen),
            SCROLL_TEXT,
            SIMULATE_TEXTS.log,
            "L",
        );
        this.buildToolbar();
        this.buildLog();

        const corner = injector.get<CanvasCorner>(BOTTOM_LEFT_CORNER, false);
        if (corner) {
            corner.add(this.toolbar, CORNER_ORDER);
        } else {
            canvas.getContainer().append(this.toolbar);
        }
        canvas.getContainer().append(this.log);
        injector
            .get<Keyboard>("keyboard", false)
            ?.addListener(ABOVE_THE_PLUGIN_KEYS, ({ keyEvent }) => this.onKey(keyEvent));
        run.onChange((state) => this.render(state));
        this.render(run.state);
    }

    private buildToolbar(): void {
        this.toolbar.className = "modeler-island simulation-controls";
        this.toolbar.setAttribute("role", "toolbar");
        this.toolbar.setAttribute("aria-label", this.translate(SIMULATE_TEXTS.controls));
        const divider = document.createElement("span");
        divider.className = "simulation-divider";
        this.toolbar.append(this.play, this.reset, this.speed, divider, this.logButton);
        // A pointer click hands the keyboard back to the canvas, as Simulate does.
        this.toolbar.addEventListener("click", (event) => {
            if (event.detail > 0 && (event.target as Element).closest("button")) {
                this.canvas.focus();
            }
        });
    }

    private buildLog(): void {
        this.log.className = "simulation-log";
        this.log.setAttribute("aria-label", this.translate(SIMULATE_TEXTS.log));
        const head = document.createElement("header");
        const title = document.createElement("span");
        title.textContent = this.translate(SIMULATE_TEXTS.log);
        const close = document.createElement("button");
        close.type = "button";
        close.className = "simulation-log-close";
        close.setAttribute("aria-label", this.translate(SIMULATE_TEXTS.closeLog));
        close.title = this.translate(SIMULATE_TEXTS.closeLog);
        close.append(islandIcon(X));
        close.addEventListener("click", () => {
            this.showLog(false);
            this.canvas.focus();
        });
        head.append(islandIcon(SCROLL_TEXT), title, close);
        this.rows.className = "simulation-log-rows";
        this.rows.setAttribute("role", "log");
        this.log.append(head, this.rows);
    }

    private button(
        className: string,
        onClick: () => void,
        icon?: IconNode,
        label?: string,
        shortcut?: string,
    ): HTMLButtonElement {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `modeler-island-button ${className}`;
        if (icon) {
            button.append(islandIcon(icon));
        }
        if (label) {
            this.name(button, label, shortcut);
        }
        button.addEventListener("click", onClick);
        return button;
    }

    private name(button: HTMLButtonElement, label: string, shortcut?: string): void {
        const text = this.translate(label);
        button.setAttribute("aria-label", text);
        button.dataset.tooltip = text;
        if (shortcut && this.hasKeys) {
            button.dataset.shortcut = shortcut;
            button.setAttribute("aria-keyshortcuts", shortcut);
        } else {
            delete button.dataset.shortcut;
            button.removeAttribute("aria-keyshortcuts");
        }
    }

    private render(state: SimulationRunState): void {
        if (!state.active) {
            this.logOpen = false;
        }
        this.toolbar.hidden = !state.active;
        // The plugin's own `paused` class outlives a reset and Stop, so the frame reads this one.
        this.canvas
            .getContainer()
            .classList.toggle("simulation-paused", state.active && state.paused);
        this.log.hidden = !(state.active && this.logOpen);
        this.renderPlay(state);
        this.reset.disabled = !state.canReset;
        const speed = `${state.speed === 0.5 ? "½" : state.speed}×`;
        this.speed.textContent = speed;
        this.speed.setAttribute("aria-label", `${this.translate(SIMULATE_TEXTS.speed)} ${speed}`);
        this.logButton.setAttribute("aria-pressed", String(this.logOpen));
        if (!this.log.hidden) {
            this.renderSteps(state.steps);
        }
    }

    private renderPlay(state: SimulationRunState): void {
        const playing = state.running && !state.paused;
        this.play.replaceChildren(islandIcon(playing ? PAUSE : PLAY));
        if (!state.running) {
            this.name(this.play, SIMULATE_TEXTS.play);
        } else {
            this.name(
                this.play,
                state.paused ? SIMULATE_TEXTS.resume : SIMULATE_TEXTS.pause,
                "Space",
            );
        }
    }

    private renderSteps(steps: readonly TrailStep[]): void {
        if (!steps.length) {
            const empty = document.createElement("div");
            empty.className = "simulation-log-empty";
            empty.textContent = this.translate(SIMULATE_TEXTS.emptyLog);
            this.rows.replaceChildren(empty);
            return;
        }
        this.rows.replaceChildren(
            ...steps.map((step, index) => SimulationControls.row(step, index === steps.length - 1)),
        );
        this.rows.scrollTop = this.rows.scrollHeight;
    }

    private showLog(open: boolean): void {
        this.logOpen = open;
        this.render(this.run.state);
    }

    // `L` toggles the log, Esc closes it, while the simulation is on. The plugin takes `L` with any
    // modifier for its hidden log, so those end here too.
    private onKey(keyEvent: KeyboardEvent): boolean | void {
        if (!this.run.state.active) {
            return;
        }
        if (keyEvent.key === "l" || keyEvent.key === "L") {
            if (!keyEvent.metaKey && !keyEvent.ctrlKey && !keyEvent.altKey) {
                this.showLog(!this.logOpen);
            }
            return true;
        }
        if (keyEvent.key === "Escape" && this.logOpen) {
            this.showLog(false);
            return true;
        }
    }

    private static row(step: TrailStep, current: boolean): HTMLElement {
        const row = document.createElement("div");
        row.className = current ? "simulation-log-row is-current" : "simulation-log-row";
        const number = document.createElement("span");
        number.className = "simulation-log-number";
        number.textContent = String(step.number);
        const name = document.createElement("span");
        name.className = "simulation-log-name";
        name.textContent = step.name;
        row.append(number, SimulationControls.kindIcon(step.kind), name);
        if (step.color) {
            const instance = document.createElement("span");
            instance.className = "simulation-log-instance";
            instance.style.background = step.color;
            row.append(instance);
        }
        return row;
    }

    private static kindIcon(kind: TrailStepKind): SVGSVGElement {
        const icon = document.createElementNS(SVG, "svg");
        icon.setAttribute("class", "simulation-log-kind");
        icon.setAttribute("viewBox", "0 0 24 24");
        icon.setAttribute("aria-hidden", "true");
        const [tag, attributes] = KIND_SHAPES[kind];
        const shape = document.createElementNS(SVG, tag);
        Object.entries(attributes).forEach(([name, value]) => shape.setAttribute(name, value));
        icon.append(shape);
        return icon;
    }
}

export const SimulationControlsModule = {
    __init__: ["simulationControls"],
    simulationRun: ["type", SimulationRun],
    simulationControls: ["type", SimulationControls],
};
