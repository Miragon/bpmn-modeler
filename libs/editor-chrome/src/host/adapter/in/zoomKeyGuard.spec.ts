// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { installZoomKeyGuard, type ZoomKeyGuardOptions } from "./zoomKeyGuard";

const disposers: Array<() => void> = [];

function setup(options: ZoomKeyGuardOptions = {}) {
    const dispose = installZoomKeyGuard({ platform: "other", ...options });
    disposers.push(dispose);
    const reachedWindow = vi.fn();
    window.addEventListener("keydown", reachedWindow);
    disposers.push(() => window.removeEventListener("keydown", reachedWindow));
    return { reachedWindow, dispose };
}

function press(target: Element, init: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
}

/** A canvas whose diagram-js keyboard takes the zoom keys, as the view island's listener does. */
function canvasTakingZoomKeys(): { canvas: HTMLElement; seen: boolean[] } {
    const canvas = document.body.appendChild(document.createElement("div"));
    const seen: boolean[] = [];
    canvas.addEventListener("keydown", (event) => {
        seen.push(event.defaultPrevented);
        event.preventDefault();
    });
    return { canvas, seen };
}

const ZOOM_IN = { key: "=", code: "Equal", ctrlKey: true };
const ZOOM_OUT = { key: "-", code: "Minus", ctrlKey: true };
const RESET = { key: "0", code: "Digit0", ctrlKey: true };

afterEach(() => {
    disposers.splice(0).forEach((dispose) => dispose());
    document.body.replaceChildren();
});

describe("installZoomKeyGuard", () => {
    it("keeps zoom in and out from the host's window, in a field as on the page", () => {
        const { reachedWindow } = setup();
        const field = document.body.appendChild(document.createElement("input"));

        expect(press(field, ZOOM_IN).defaultPrevented).toBe(true);
        expect(press(document.body, ZOOM_OUT).defaultPrevented).toBe(true);

        expect(reachedWindow).not.toHaveBeenCalled();
    });

    it("lets the canvas take the chord first, untouched", () => {
        setup();
        const { canvas, seen } = canvasTakingZoomKeys();

        press(canvas, ZOOM_IN);

        expect(seen).toEqual([false]);
    });

    it("keeps the reset from the host only where the canvas took it, so the IDE keeps its own 0", () => {
        const { reachedWindow } = setup();
        const { canvas } = canvasTakingZoomKeys();
        const field = document.body.appendChild(document.createElement("input"));

        press(canvas, RESET);
        expect(reachedWindow).not.toHaveBeenCalled();
        expect(press(field, RESET).defaultPrevented).toBe(false);
        expect(reachedWindow).toHaveBeenCalledOnce();
    });

    it("keeps the reset everywhere where the host zooms the page with it", () => {
        const { reachedWindow } = setup({ resetEverywhere: true });
        const field = document.body.appendChild(document.createElement("input"));

        expect(press(field, RESET).defaultPrevented).toBe(true);
        expect(reachedWindow).not.toHaveBeenCalled();
    });

    it("counts only the platform's command modifier", () => {
        const { reachedWindow } = setup({ platform: "mac" });

        expect(press(document.body, ZOOM_OUT).defaultPrevented).toBe(false);
        expect(
            press(document.body, { key: "-", code: "Minus", metaKey: true }).defaultPrevented,
        ).toBe(true);
        expect(reachedWindow).toHaveBeenCalledOnce();
    });

    it("leaves ⇧1 and every other key alone", () => {
        const { reachedWindow } = setup();
        const field = document.body.appendChild(document.createElement("input"));

        expect(press(field, { key: "!", code: "Digit1", shiftKey: true }).defaultPrevented).toBe(
            false,
        );
        expect(press(field, { key: "a", code: "KeyA", ctrlKey: true }).defaultPrevented).toBe(
            false,
        );

        expect(reachedWindow).toHaveBeenCalledTimes(2);
    });

    it("stands aside while a modal dialog is open", () => {
        const { reachedWindow } = setup();
        const dialog = document.body.appendChild(document.createElement("div"));
        dialog.setAttribute("aria-modal", "true");

        expect(press(dialog, ZOOM_IN).defaultPrevented).toBe(false);
        expect(reachedWindow).toHaveBeenCalledOnce();
    });

    it("lets every key through once removed", () => {
        const { reachedWindow, dispose } = setup();

        dispose();
        press(document.body, ZOOM_IN);

        expect(reachedWindow).toHaveBeenCalledOnce();
    });
});
