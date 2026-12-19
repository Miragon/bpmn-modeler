import { describe, expect, it } from "vitest";

import { historyKeyAction } from "./historyKeys";

const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);

describe("historyKeyAction", () => {
    it.each([
        ["Ctrl Z", { key: "z", code: "KeyZ", ctrlKey: true }, "undo"],
        ["⌘ Z", { key: "z", code: "KeyZ", metaKey: true }, "undo"],
        ["Ctrl Z on a QWERTZ layout", { key: "z", code: "KeyY", ctrlKey: true }, "undo"],
        ["Ctrl Z on a Cyrillic layout", { key: "я", code: "KeyZ", ctrlKey: true }, "undo"],
        ["Ctrl ⇧ Z", { key: "Z", code: "KeyZ", ctrlKey: true, shiftKey: true }, "redo"],
        ["⌘ ⇧ Z", { key: "Z", code: "KeyZ", metaKey: true, shiftKey: true }, "redo"],
        ["Ctrl Y", { key: "y", code: "KeyY", ctrlKey: true }, "redo"],
        [
            "Ctrl ⇧ Z on a QWERTZ layout",
            { key: "Z", code: "KeyY", ctrlKey: true, shiftKey: true },
            "redo",
        ],
        [
            "Ctrl ⇧ Z on a Cyrillic layout",
            { key: "Я", code: "KeyZ", ctrlKey: true, shiftKey: true },
            "redo",
        ],
        ["⌘ Y", { key: "y", code: "KeyY", metaKey: true }, "redo"],
    ])("reads %s as the host binds it", (_, init, action) => {
        expect(historyKeyAction(key(init))).toBe(action);
    });

    it.each([
        ["a plain Z", { key: "z", code: "KeyZ" }],
        ["⇧ Z", { key: "Z", code: "KeyZ", shiftKey: true }],
        ["Ctrl Alt Z, which is AltGr Z", { key: "z", code: "KeyZ", ctrlKey: true, altKey: true }],
        ["Ctrl X", { key: "x", code: "KeyX", ctrlKey: true }],
        [
            "Ctrl ⇧ Y, VS Code's Debug Console",
            { key: "Y", code: "KeyY", ctrlKey: true, shiftKey: true },
        ],
        ["⌘ ⇧ Y", { key: "Y", code: "KeyY", metaKey: true, shiftKey: true }],
        ["Ctrl ⇧ Y on a QWERTZ layout", { key: "Y", code: "KeyZ", ctrlKey: true, shiftKey: true }],
        [
            "Ctrl ⇧ Y on a Cyrillic layout",
            { key: "Н", code: "KeyY", ctrlKey: true, shiftKey: true },
        ],
        [
            "Ctrl Z while an IME composes",
            { key: "z", code: "KeyZ", ctrlKey: true, isComposing: true },
        ],
    ])("reads %s as no history step", (_, init) => {
        expect(historyKeyAction(key(init))).toBeUndefined();
    });
});
