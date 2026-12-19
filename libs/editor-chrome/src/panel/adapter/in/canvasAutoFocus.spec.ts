// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";

import {
    createStartupCanvasFocus,
    installCanvasAutoFocus,
    type StartupCanvasFocus,
} from "./canvasAutoFocus";

describe("installCanvasAutoFocus", () => {
    const focusCanvas = vi.fn();
    let scheduledCallbacks: Array<() => void>;
    let dispose: (() => void) | undefined;

    const schedule = (callback: () => void): void => {
        scheduledCallbacks.push(callback);
    };
    const runScheduled = (): void => {
        scheduledCallbacks.splice(0).forEach((callback) => callback());
    };
    const install = (): void => {
        dispose = installCanvasAutoFocus({ focusCanvas, schedule });
    };

    function focusNewInput(): HTMLInputElement {
        const input = document.createElement("input");
        document.body.append(input);
        input.focus();
        return input;
    }

    beforeEach(() => {
        scheduledCallbacks = [];
        focusCanvas.mockReset();
        vi.spyOn(document, "hasFocus").mockReturnValue(false);
    });

    afterEach(() => {
        dispose?.();
        dispose = undefined;
        document.body.replaceChildren();
        vi.restoreAllMocks();
    });

    it("focuses the canvas when the window gains focus with nothing focused", () => {
        install();

        window.dispatchEvent(new FocusEvent("focus"));
        runScheduled();

        expect(focusCanvas).toHaveBeenCalledOnce();
    });

    it("keeps focus on an already focused input", () => {
        install();
        focusNewInput();

        window.dispatchEvent(new FocusEvent("focus"));
        runScheduled();

        expect(focusCanvas).not.toHaveBeenCalled();
    });

    it("keeps focus that lands between the window focus and the scheduled check", () => {
        install();

        window.dispatchEvent(new FocusEvent("focus"));
        focusNewInput();
        runScheduled();

        expect(focusCanvas).not.toHaveBeenCalled();
    });

    it("focuses the canvas on install when the document already has focus", () => {
        vi.mocked(document.hasFocus).mockReturnValue(true);

        install();
        runScheduled();

        expect(focusCanvas).toHaveBeenCalledOnce();
    });

    it("does not focus the canvas on install when the document has no focus", () => {
        install();
        runScheduled();

        expect(focusCanvas).not.toHaveBeenCalled();
    });

    it("stops reacting to window focus after dispose", () => {
        install();
        dispose?.();

        window.dispatchEvent(new FocusEvent("focus"));
        runScheduled();

        expect(focusCanvas).not.toHaveBeenCalled();
    });
});

describe("createStartupCanvasFocus", () => {
    const focusCanvas = vi.fn();
    let startupFocus: StartupCanvasFocus;
    let hasFocus: MockInstance<() => boolean>;

    beforeEach(() => {
        focusCanvas.mockReset();
        hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
        startupFocus = createStartupCanvasFocus(focusCanvas);
    });

    afterEach(() => {
        startupFocus.dispose();
        document.body.replaceChildren();
        document.body.removeAttribute("tabindex");
        vi.restoreAllMocks();
    });

    it("focuses a ready canvas when nothing in the page is focused", () => {
        startupFocus.canvasReady();

        startupFocus.hostAskedForFocus();

        expect(focusCanvas).toHaveBeenCalledOnce();
    });

    it("re-focuses the element the user left focused instead of a ready canvas", () => {
        const input = document.createElement("input");
        document.body.append(input);
        input.focus();
        const focusSpy = vi.spyOn(input, "focus");
        startupFocus.canvasReady();

        startupFocus.hostAskedForFocus();

        expect(focusSpy).toHaveBeenCalledOnce();
        expect(focusCanvas).not.toHaveBeenCalled();
    });

    it("holds the focus on the page until the canvas is ready, then moves it there", () => {
        startupFocus.hostAskedForFocus();

        expect(document.activeElement).toBe(document.body);
        expect(document.body.tabIndex).toBe(-1);
        expect(focusCanvas).not.toHaveBeenCalled();

        startupFocus.canvasReady();

        expect(focusCanvas).toHaveBeenCalledOnce();
        expect(document.body.hasAttribute("tabindex")).toBe(false);
    });

    it("keeps a control the user focused while the page loads instead of holding the page", () => {
        hasFocus.mockReturnValue(true);
        const input = document.createElement("input");
        document.body.append(input);
        input.focus();
        const focusSpy = vi.spyOn(input, "focus");

        startupFocus.hostAskedForFocus();

        expect(focusSpy).toHaveBeenCalledOnce();
        expect(document.activeElement).toBe(input);
        expect(document.body.hasAttribute("tabindex")).toBe(false);

        startupFocus.canvasReady();

        expect(document.activeElement).toBe(input);
        expect(focusCanvas).not.toHaveBeenCalled();
    });

    it("leaves the focus where the user took it after the page held it", () => {
        hasFocus.mockReturnValue(true);
        startupFocus.hostAskedForFocus();

        hasFocus.mockReturnValue(false);
        startupFocus.canvasReady();

        expect(focusCanvas).not.toHaveBeenCalled();
        expect(document.body.hasAttribute("tabindex")).toBe(false);
    });

    it("leaves the focus where the user took it after it reached the page later", () => {
        startupFocus.hostAskedForFocus();
        window.dispatchEvent(new FocusEvent("focus"));

        startupFocus.canvasReady();

        expect(focusCanvas).not.toHaveBeenCalled();
    });

    it("stops watching the page's focus once the canvas is ready", () => {
        const addListener = vi.spyOn(window, "addEventListener");
        const removeListener = vi.spyOn(window, "removeEventListener");
        const readyStartupFocus = createStartupCanvasFocus(focusCanvas);
        const pageFocusListener = addListener.mock.calls.find(([type]) => type === "focus")?.[1];

        readyStartupFocus.canvasReady();

        expect(pageFocusListener).toBeDefined();
        expect(removeListener).toHaveBeenCalledWith("focus", pageFocusListener);
    });

    it("stops watching the page's focus after dispose", () => {
        startupFocus.hostAskedForFocus();
        startupFocus.dispose();
        window.dispatchEvent(new FocusEvent("focus"));

        startupFocus.canvasReady();

        expect(focusCanvas).toHaveBeenCalledOnce();
    });
});
