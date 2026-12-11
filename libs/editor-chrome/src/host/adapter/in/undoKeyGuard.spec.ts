// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installUndoKeyGuard } from "./undoKeyGuard";

const disposers: Array<() => void> = [];
const takeStep = vi.fn<(step: "undo" | "redo") => void>();
// jsdom ships no execCommand.
const execCommand = vi.fn<(commandId: string) => boolean>().mockReturnValue(true);

const OWN_UNDO = "own-undo";

function setup() {
    const dispose = installUndoKeyGuard({
        takeStep,
        undoesForItself: (surface) => surface.closest(`.${OWN_UNDO}`) !== null,
    });
    disposers.push(dispose);
    const reachedWindow = vi.fn();
    window.addEventListener("keydown", reachedWindow);
    disposers.push(() => window.removeEventListener("keydown", reachedWindow));
    return { reachedWindow, dispose };
}

function press(target: Element, init: KeyboardEventInit = UNDO): KeyboardEvent {
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
}

function append<K extends keyof HTMLElementTagNameMap>(tag: K, parent: Element = document.body) {
    return parent.appendChild(document.createElement(tag));
}

/** A canvas that undoes the key itself and prevents its default, as diagram-js's keyboard does. */
function canvasTakingTheKey(): { canvas: HTMLElement; seen: string[] } {
    const canvas = append("div");
    const seen: string[] = [];
    canvas.addEventListener("keydown", (event) => {
        seen.push(event.key);
        event.preventDefault();
    });
    return { canvas, seen };
}

/** An editable label that keeps every key to itself, as diagram-js's direct editing does. */
function labelEditor(): HTMLElement {
    const label = append("div");
    label.contentEditable = "true";
    label.addEventListener("keydown", (event) => event.stopPropagation());
    return label;
}

const UNDO = { key: "z", code: "KeyZ", ctrlKey: true };
const REDO = { key: "y", code: "KeyY", ctrlKey: true };

beforeEach(() => {
    takeStep.mockReset();
    execCommand.mockClear();
    document.execCommand = execCommand as unknown as typeof document.execCommand;
});

afterEach(() => {
    disposers.splice(0).forEach((dispose) => dispose());
    document.body.replaceChildren();
});

describe("installUndoKeyGuard", () => {
    it("keeps the canvas's own undo from the host's window and takes no second step", () => {
        const { reachedWindow } = setup();
        const { canvas, seen } = canvasTakingTheKey();

        press(canvas);

        expect(seen).toEqual(["z"]);
        expect(takeStep).not.toHaveBeenCalled();
        expect(reachedWindow).not.toHaveBeenCalled();
    });

    it.each([
        ["undo", UNDO],
        ["redo", REDO],
    ] as const)("takes the diagram's %s where nothing on the page took the key", (step, init) => {
        const { reachedWindow } = setup();
        const button = append("button");

        expect(press(button, init).defaultPrevented).toBe(true);

        expect(takeStep).toHaveBeenCalledExactlyOnceWith(step);
        expect(reachedWindow).not.toHaveBeenCalled();
    });

    it.each([
        ["a field", () => append("input")],
        ["a text area", () => append("textarea")],
        ["a label editor that keeps its keys", labelEditor],
    ])("runs the browser's text undo in %s, never the diagram's", (_, surface) => {
        const { reachedWindow } = setup();

        expect(press(surface()).defaultPrevented).toBe(true);

        expect(execCommand).toHaveBeenCalledExactlyOnceWith("undo");
        expect(takeStep).not.toHaveBeenCalled();
        expect(reachedWindow).not.toHaveBeenCalled();
    });

    it("leaves a surface that undoes for itself its own key, and keeps the key from the host", () => {
        const { reachedWindow } = setup();
        const panel = append("div");
        panel.className = OWN_UNDO;
        const field = append("input", panel);
        const seen: boolean[] = [];
        panel.addEventListener("keydown", (event) => seen.push(event.defaultPrevented));

        expect(press(field).defaultPrevented).toBe(false);

        expect(seen).toEqual([false]);
        expect(execCommand).not.toHaveBeenCalled();
        expect(takeStep).not.toHaveBeenCalled();
        expect(reachedWindow).not.toHaveBeenCalled();
    });

    it("takes no diagram step while a modal dialog is open, and keeps the key from the host", () => {
        const { reachedWindow } = setup();
        const dialog = append("div");
        dialog.setAttribute("aria-modal", "true");
        const button = append("button", dialog);

        press(button);

        expect(takeStep).not.toHaveBeenCalled();
        expect(reachedWindow).not.toHaveBeenCalled();
    });

    it("leaves every other key alone", () => {
        const { reachedWindow } = setup();
        const field = append("input");

        expect(press(field, { key: "c", code: "KeyC", ctrlKey: true }).defaultPrevented).toBe(
            false,
        );
        expect(press(field, { key: "z", code: "KeyZ" }).defaultPrevented).toBe(false);

        expect(reachedWindow).toHaveBeenCalledTimes(2);
        expect(takeStep).not.toHaveBeenCalled();
    });

    it("lets Ctrl+Shift+Y reach the host, which binds it to its Debug Console", () => {
        const { reachedWindow } = setup();

        press(append("button"), { key: "Y", code: "KeyY", ctrlKey: true, shiftKey: true });

        expect(reachedWindow).toHaveBeenCalledOnce();
        expect(takeStep).not.toHaveBeenCalled();
    });

    it("lets every key through once removed", () => {
        const { reachedWindow, dispose } = setup();

        dispose();
        press(append("button"));

        expect(reachedWindow).toHaveBeenCalledOnce();
        expect(takeStep).not.toHaveBeenCalled();
    });
});
