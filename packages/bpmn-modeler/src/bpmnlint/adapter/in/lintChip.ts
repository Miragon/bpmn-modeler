import type { Translate } from "@miragon/bpmn-modeler-types";
import {
    CIRCLE_X,
    type CanvasCorner,
    type IconNode,
    islandIcon,
    TRIANGLE_ALERT,
} from "@miragon/bpmn-modeler-browser";

import { BOTTOM_LEFT_CORNER } from "../../../kernel/domain/kernelNames";
import { LINT_CHIP_TEXTS } from "../../domain/lintChipTexts";
import type { LintChip } from "../../port/lintChip";
import { type ButtonIssueCounts, LintingInternals } from "./upstreamInternals/lintingInternals";

interface Canvas {
    getContainer(): HTMLElement;
    focus(): void;
}

interface OptionalInjector {
    get<T>(name: string, strict: false): T | null;
}

// After token simulation's Simulate in the corner.
const CORNER_ORDER = 20;

/**
 * The lint chip in the canvas's bottom-left corner: a switch and bpmnlint's own summary button,
 * moved in and drawn as counts. The button keeps its vendor click, which shows or hides the marks.
 */
export class DomLintChip implements LintChip {
    static $inject = ["linting", "canvas", "translate", "injector"];

    private readonly element = document.createElement("div");

    private readonly lintSwitch = document.createElement("button");

    private readonly offNote = document.createElement("span");

    private readonly counts: HTMLButtonElement;

    private readonly listeners: Array<(enabled: boolean) => void> = [];

    private lastCounts: ButtonIssueCounts = { errors: 0, warnings: 0, infos: 0 };

    constructor(
        linting: unknown,
        canvas: Canvas,
        private readonly translate: Translate,
        injector: OptionalInjector,
    ) {
        const internals = new LintingInternals(linting);
        this.counts = internals.summaryButton();
        this.counts.removeAttribute("title");
        this.counts.dataset.tooltip = translate("Toggle linting overlays");
        internals.afterButtonState((counts) => this.drawCounts(counts, internals.isActive()));

        this.buildChip();
        // A pointer click hands the keyboard back to the canvas, as Simulate and the fit button do.
        // Captured: the click redraws the counts, which detaches the clicked icon before it bubbles.
        this.element.addEventListener(
            "click",
            (event) => {
                if (event.detail > 0 && (event.target as Element).closest("button")) {
                    canvas.focus();
                }
            },
            true,
        );
        const corner = injector.get<CanvasCorner>(BOTTOM_LEFT_CORNER, false);
        if (corner) {
            corner.add(this.element, CORNER_ORDER);
        } else {
            canvas.getContainer().append(this.element);
        }
    }

    showOn(): void {
        this.show(true);
    }

    showOff(): void {
        this.show(false);
    }

    hide(): void {
        this.element.hidden = true;
    }

    onSwitch(listener: (enabled: boolean) => void): void {
        this.listeners.push(listener);
    }

    private show(enabled: boolean): void {
        this.element.hidden = false;
        this.element.dataset.state = enabled ? "on" : "off";
        this.lintSwitch.setAttribute("aria-checked", String(enabled));
        this.counts.hidden = !enabled;
        this.offNote.hidden = enabled;
    }

    private buildChip(): void {
        this.element.className = "modeler-island-chip lint-chip";
        this.element.hidden = true;

        this.lintSwitch.type = "button";
        this.lintSwitch.className = "lint-switch";
        this.lintSwitch.setAttribute("role", "switch");
        this.lintSwitch.setAttribute("aria-checked", "false");
        this.lintSwitch.dataset.tooltip = this.translate(LINT_CHIP_TEXTS.switchTooltip);
        const track = document.createElement("span");
        track.className = "modeler-switch";
        track.setAttribute("aria-hidden", "true");
        const label = document.createElement("span");
        label.textContent = this.translate(LINT_CHIP_TEXTS.switchLabel);
        this.lintSwitch.append(track, label);
        this.lintSwitch.addEventListener("click", () => {
            const enabled = this.lintSwitch.getAttribute("aria-checked") !== "true";
            this.listeners.forEach((listener) => listener(enabled));
        });

        const separator = document.createElement("span");
        separator.className = "lint-chip-separator";
        separator.setAttribute("aria-hidden", "true");

        this.offNote.className = "lint-chip-off";
        this.offNote.textContent = this.translate(LINT_CHIP_TEXTS.off);
        this.offNote.hidden = true;

        this.element.append(this.lintSwitch, separator, this.counts, this.offNote);
    }

    // With the marks hidden the vendor counts nothing; the chip keeps what it last showed.
    private drawCounts(counts: ButtonIssueCounts, marksShown: boolean): void {
        if (marksShown) {
            this.lastCounts = counts;
        }
        const { errors, warnings } = this.lastCounts;
        this.counts.replaceChildren(
            this.count("error", CIRCLE_X, errors),
            this.count("warning", TRIANGLE_ALERT, warnings),
        );
        this.counts.setAttribute("aria-pressed", String(marksShown));
        this.counts.setAttribute(
            "aria-label",
            errors || warnings
                ? this.translate("{errors} Errors, {warnings} Warnings", {
                      errors: String(errors),
                      warnings: String(warnings),
                  })
                : this.translate("No Issues"),
        );
    }

    private count(kind: "error" | "warning", icon: IconNode, value: number): HTMLElement {
        const count = document.createElement("span");
        count.className = `lint-count lint-count-${kind}`;
        count.append(islandIcon(icon), String(value));
        return count;
    }
}
