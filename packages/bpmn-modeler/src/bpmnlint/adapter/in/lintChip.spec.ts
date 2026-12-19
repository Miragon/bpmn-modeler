import { CanvasCorner } from "@miragon/bpmn-modeler-browser";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DomLintChip } from "./lintChip";

interface Issues {
    errors: number;
    warnings: number;
    infos: number;
}

/** bpmn-js-bpmnlint's `linting`, as far as the chip and the internals adapter touch it. */
function vendorLinting(container: HTMLElement) {
    const button = document.createElement("button");
    button.className = "bjsl-button bjsl-button-inactive";
    button.title = "Toggle linting overlays";
    container.append(button);
    const vendor = {
        active: true,
        _button: button,
        _issues: {},
        _overlayIds: {},
        lint: () => Promise.resolve({}),
        update: () => undefined,
        isActive(): boolean {
            return this.active;
        },
        _formatIssues: () => ({}),
        _createElementIssues: () => undefined,
        _clearOverlays: () => undefined,
        _updateButton: () => undefined,
        _fireComplete: () => undefined,
        // The vendor's own: state classes and its sentence as the content.
        _setButtonState({ errors, warnings }: Issues): void {
            const state = !vendor.isActive()
                ? "inactive"
                : (errors && "error") || (warnings && "warning") || "success";
            button.className = `bjsl-button bjsl-button-${state}`;
            button.innerHTML = `<span>${errors} Errors, ${warnings} Warnings</span>`;
        },
    };
    return vendor;
}

const containers: HTMLElement[] = [];

afterEach(() => containers.splice(0).forEach((container) => container.remove()));

function mount(withCorner: boolean) {
    const container = document.createElement("div");
    container.className = "djs-container";
    document.body.append(container);
    containers.push(container);
    const linting = vendorLinting(container);
    const corner = withCorner ? CanvasCorner.create({ corner: "bottom-left", label: "x" }) : null;
    corner?.attach(container);
    const chip = new DomLintChip(
        linting,
        { getContainer: () => container, focus: vi.fn() },
        (template, replacements) =>
            Object.entries(replacements ?? {}).reduce(
                (text, [key, value]) => text.replace(`{${key}}`, value),
                template,
            ),
        { get: <T>(_name: string, _strict: false) => corner as T | null },
    );
    const element = container.querySelector<HTMLElement>(".lint-chip")!;
    const lintSwitch = element.querySelector<HTMLButtonElement>(".lint-switch")!;
    return { container, linting, chip, element, lintSwitch, corner };
}

describe("the lint chip", () => {
    it("sits in the bottom-left corner and holds bpmnlint's own button, the only one in the canvas", () => {
        const { container, linting, element, corner } = mount(true);

        expect(element.parentElement).toBe(corner!.element);
        expect(element.contains(linting._button)).toBe(true);
        expect(container.querySelectorAll(".bjsl-button")).toHaveLength(1);
        expect(
            container.querySelector(".lint-toolbar, .lint-off-button, .lint-disabled-chip"),
        ).toBeNull();
    });

    it("falls back to the canvas container on a canvas without the corner", () => {
        const { container, element } = mount(false);

        expect(element.parentElement).toBe(container);
    });

    it("is hidden until linting is on or switched off", () => {
        const { chip, element } = mount(true);
        expect(element.hidden).toBe(true);

        chip.showOn();
        expect(element.hidden).toBe(false);

        chip.hide();
        expect(element.hidden).toBe(true);
    });

    it("shows the switch on with the counts, or off with a note instead of them", () => {
        const { chip, element, lintSwitch, linting } = mount(true);

        chip.showOn();
        expect(element.dataset.state).toBe("on");
        expect(lintSwitch.getAttribute("role")).toBe("switch");
        expect(lintSwitch.getAttribute("aria-checked")).toBe("true");
        expect(linting._button.hidden).toBe(false);

        chip.showOff();
        expect(element.dataset.state).toBe("off");
        expect(lintSwitch.getAttribute("aria-checked")).toBe("false");
        expect(linting._button.hidden).toBe(true);
        expect(element.querySelector<HTMLElement>(".lint-chip-off")?.hidden).toBe(false);
        expect(element.querySelector(".lint-chip-off")?.textContent).toBe("Lint off");
    });

    it("tells its listener the state the switch asks for", () => {
        const { chip, lintSwitch } = mount(true);
        const asked: boolean[] = [];
        chip.onSwitch((enabled) => asked.push(enabled));

        chip.showOn();
        lintSwitch.click();
        chip.showOff();
        lintSwitch.click();

        expect(asked).toEqual([false, true]);
    });

    it("draws the counts with icons and names them with bpmnlint's sentence, keeping its state class", () => {
        const { linting } = mount(true);

        linting._setButtonState({ errors: 1, warnings: 2, infos: 0 });

        const counts = [...linting._button.querySelectorAll(".lint-count")].map((count) => [
            count.className,
            count.textContent,
            Boolean(count.querySelector("svg")),
        ]);
        expect(counts).toEqual([
            ["lint-count lint-count-error", "1", true],
            ["lint-count lint-count-warning", "2", true],
        ]);
        expect(linting._button.getAttribute("aria-label")).toBe("1 Errors, 2 Warnings");
        expect(linting._button.classList).toContain("bjsl-button-error");
        expect(linting._button.getAttribute("aria-pressed")).toBe("true");
        expect(linting._button.hasAttribute("title")).toBe(false);
    });

    it("keeps the last counts, dimmed, while the issue marks are hidden", () => {
        const { linting } = mount(true);
        linting._setButtonState({ errors: 1, warnings: 2, infos: 0 });

        linting.active = false;
        linting._setButtonState({ errors: 0, warnings: 0, infos: 0 });

        expect(
            [...linting._button.querySelectorAll(".lint-count")].map((c) => c.textContent),
        ).toEqual(["1", "2"]);
        expect(linting._button.getAttribute("aria-pressed")).toBe("false");
        expect(linting._button.classList).toContain("bjsl-button-inactive");
    });
});
