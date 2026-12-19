// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installHostEditorActions } from "./hostEditorActions";

const trigger = vi.fn<(action: "undo" | "redo") => void>();

// jsdom ships no execCommand; stub it so the native-text-undo fallback is observable.
const execCommand = vi.fn<(commandId: string) => boolean>().mockReturnValue(true);

beforeEach(() => {
    trigger.mockReset();
    execCommand.mockClear();
    document.execCommand = execCommand as unknown as typeof document.execCommand;
    document.body.innerHTML = "";
    installHostEditorActions((action) => trigger(action));
});

afterEach(() => {
    delete window.__modelerTriggerEditorAction;
});

describe("installHostEditorActions", () => {
    it("runs undo when no text surface is focused", () => {
        window.__modelerTriggerEditorAction!("undo");
        expect(trigger).toHaveBeenCalledWith("undo");
    });

    it("runs redo when no text surface is focused", () => {
        window.__modelerTriggerEditorAction!("redo");
        expect(trigger).toHaveBeenCalledWith("redo");
    });

    it("runs native text undo instead while an input owns the caret", () => {
        const input = document.createElement("input");
        document.body.appendChild(input);
        input.focus();

        window.__modelerTriggerEditorAction!("undo");

        expect(trigger).not.toHaveBeenCalled();
        expect(execCommand).toHaveBeenCalledWith("undo");
    });

    it("runs native text redo instead while a contenteditable surface owns the caret", () => {
        const editable = document.createElement("div");
        editable.contentEditable = "true";
        editable.tabIndex = 0;
        document.body.appendChild(editable);
        editable.focus();

        window.__modelerTriggerEditorAction!("redo");

        expect(trigger).not.toHaveBeenCalled();
        expect(execCommand).toHaveBeenCalledWith("redo");
    });
});

describe("installHostEditorActions for a text surface the modeler undoes itself", () => {
    const editable = () => {
        const surface = document.createElement("div");
        surface.contentEditable = "true";
        surface.tabIndex = 0;
        document.body.appendChild(surface);
        surface.focus();
        return surface;
    };

    it.each(["undo", "redo"] as const)(
        "runs %s on the modeler instead of the browser's text undo",
        (action) => {
            const surface = editable();
            installHostEditorActions((requested) => trigger(requested), {
                modelerUndoesIn: (candidate) => candidate === surface,
            });

            window.__modelerTriggerEditorAction!(action);

            expect(trigger).toHaveBeenCalledWith(action);
            expect(execCommand).not.toHaveBeenCalled();
        },
    );

    it("still leaves another text surface to the browser's text undo", () => {
        editable();
        installHostEditorActions((requested) => trigger(requested), {
            modelerUndoesIn: () => false,
        });

        window.__modelerTriggerEditorAction!("undo");

        expect(trigger).not.toHaveBeenCalled();
        expect(execCommand).toHaveBeenCalledWith("undo");
    });

    it("asks the modeler only about the surface that holds the caret", () => {
        const input = document.createElement("input");
        document.body.appendChild(input);
        input.focus();
        const modelerUndoesIn = vi.fn(() => false);
        installHostEditorActions((requested) => trigger(requested), { modelerUndoesIn });

        window.__modelerTriggerEditorAction!("undo");

        expect(modelerUndoesIn).toHaveBeenCalledExactlyOnceWith(input);
    });
});

describe("the uninstaller installHostEditorActions returns", () => {
    it("removes the hook", () => {
        const uninstall = installHostEditorActions((action) => trigger(action));

        uninstall();

        expect(window.__modelerTriggerEditorAction).toBeUndefined();
    });

    it("keeps a hook that a later install put in its place", () => {
        const uninstallFirst = installHostEditorActions((action) => trigger(action));
        installHostEditorActions((action) => trigger(action));
        const second = window.__modelerTriggerEditorAction;

        uninstallFirst();

        expect(window.__modelerTriggerEditorAction).toBe(second);
    });
});
