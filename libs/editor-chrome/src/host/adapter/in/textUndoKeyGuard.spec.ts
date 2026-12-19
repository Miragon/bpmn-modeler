// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installTextUndoKeyGuard } from "./textUndoKeyGuard";

const disposers: Array<() => void> = [];
// jsdom ships no execCommand.
const execCommand = vi.fn<(commandId: string) => boolean>().mockReturnValue(true);

const OWN_UNDO = "own-undo";
const UNDO = { key: "z", code: "KeyZ", ctrlKey: true };
const REDO = { key: "Z", code: "KeyZ", ctrlKey: true, shiftKey: true };
const REDO_Y = { key: "y", code: "KeyY", ctrlKey: true };

function setup() {
    const dispose = installTextUndoKeyGuard({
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

function contentEditable(): HTMLElement {
    const surface = append("div");
    surface.contentEditable = "true";
    return surface;
}

beforeEach(() => {
    execCommand.mockClear();
    document.execCommand = execCommand as unknown as typeof document.execCommand;
});

afterEach(() => {
    disposers.splice(0).forEach((dispose) => dispose());
    document.body.replaceChildren();
});

describe("installTextUndoKeyGuard", () => {
    it.each([
        ["undo", "a field", UNDO, () => append("input")],
        ["redo", "a search field", REDO, () => Object.assign(append("input"), { type: "search" })],
        ["redo", "a text area", REDO_Y, () => append("textarea")],
        ["undo", "an editable element", UNDO, contentEditable],
    ] as const)(
        "runs the browser's %s in %s and keeps the key from the host",
        (step, _, init, surface) => {
            const { reachedWindow } = setup();

            expect(press(surface(), init).defaultPrevented).toBe(true);

            expect(execCommand).toHaveBeenCalledExactlyOnceWith(step);
            expect(reachedWindow).not.toHaveBeenCalled();
        },
    );

    it("keeps the key from the field's own listeners, which might take a second step", () => {
        setup();
        const field = append("input");
        const seenByField = vi.fn();
        field.addEventListener("keydown", seenByField);

        press(field);

        expect(seenByField).not.toHaveBeenCalled();
    });

    it("leaves the key outside a text field to the page and its host", () => {
        const { reachedWindow } = setup();

        expect(press(append("button")).defaultPrevented).toBe(false);

        expect(execCommand).not.toHaveBeenCalled();
        expect(reachedWindow).toHaveBeenCalledOnce();
    });

    it("leaves a surface that undoes for itself its own key", () => {
        setup();
        const panel = append("div");
        panel.className = OWN_UNDO;
        const field = append("input", panel);
        const seenByPanel = vi.fn();
        panel.addEventListener("keydown", seenByPanel);

        expect(press(field).defaultPrevented).toBe(false);

        expect(seenByPanel).toHaveBeenCalledOnce();
        expect(execCommand).not.toHaveBeenCalled();
    });

    it.each([
        ["another chord", { key: "c", code: "KeyC", ctrlKey: true }],
        ["Z without the command modifier", { key: "z", code: "KeyZ" }],
        [
            "Ctrl+Shift+Y, the host's Debug Console",
            { key: "Y", code: "KeyY", ctrlKey: true, shiftKey: true },
        ],
    ])("leaves %s in a field alone", (_, init) => {
        const { reachedWindow } = setup();

        expect(press(append("input"), init).defaultPrevented).toBe(false);

        expect(execCommand).not.toHaveBeenCalled();
        expect(reachedWindow).toHaveBeenCalledOnce();
    });

    it("lets every key through once removed", () => {
        const { reachedWindow, dispose } = setup();

        dispose();
        press(append("input"));

        expect(execCommand).not.toHaveBeenCalled();
        expect(reachedWindow).toHaveBeenCalledOnce();
    });
});
