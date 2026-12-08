import { describe, expect, it } from "vitest";

import { hostKeepsZoomKeys, zoomKeyAction } from "./zoomKeys";

const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);

describe("zoomKeyAction", () => {
    it.each([
        ["⌘ +", { key: "+", code: "Equal", metaKey: true, shiftKey: true }, "zoomIn"],
        ["⌘ =", { key: "=", code: "Equal", metaKey: true }, "zoomIn"],
        ["⌘ numpad +", { key: "+", code: "NumpadAdd", metaKey: true }, "zoomIn"],
        ["⌘ -", { key: "-", code: "Minus", metaKey: true }, "zoomOut"],
        ["⌘ ⇧ - (_)", { key: "_", code: "Minus", metaKey: true, shiftKey: true }, "zoomOut"],
        ["⌘ numpad -", { key: "-", code: "NumpadSubtract", metaKey: true }, "zoomOut"],
        ["⌘ 0", { key: "0", code: "Digit0", metaKey: true }, "zoomReset"],
        ["⌘ 0 on an AZERTY layout", { key: "à", code: "Digit0", metaKey: true }, "zoomReset"],
        ["⇧1 on a US layout", { key: "!", code: "Digit1", shiftKey: true }, "fit"],
        ["⇧1 on an AZERTY layout", { key: "1", code: "Digit1", shiftKey: true }, "fit"],
    ])("reads %s on macOS", (_, init, action) => {
        expect(zoomKeyAction(key(init), "mac")).toBe(action);
    });

    it.each([
        ["Ctrl =", { key: "=", code: "Equal", ctrlKey: true }, "zoomIn"],
        ["Ctrl -", { key: "-", code: "Minus", ctrlKey: true }, "zoomOut"],
        ["Ctrl 0", { key: "0", code: "Digit0", ctrlKey: true }, "zoomReset"],
        ["Ctrl numpad 0", { key: "0", code: "Numpad0", ctrlKey: true }, "zoomReset"],
    ])("reads %s elsewhere", (_, init, action) => {
        expect(zoomKeyAction(key(init), "other")).toBe(action);
    });

    it.each([
        ["+ without ⌘", { key: "+", code: "Equal", shiftKey: true }],
        ["⌘ ⌥ +", { key: "+", code: "Equal", metaKey: true, altKey: true }],
        // VS Code's Go Back and Go Forward on macOS.
        ["⌃ -", { key: "-", code: "Minus", ctrlKey: true }],
        ["⌃ ⇧ -", { key: "_", code: "Minus", ctrlKey: true, shiftKey: true }],
        ["⌘ ⌃ +", { key: "+", code: "Equal", metaKey: true, ctrlKey: true }],
        // ⇧0 types "=" on a German layout.
        ["⌘ ⇧ 0 on a German layout", { key: "=", code: "Digit0", metaKey: true, shiftKey: true }],
        ["⇧1 with ⌘", { key: "!", code: "Digit1", shiftKey: true, metaKey: true }],
        ["1 without ⇧", { key: "1", code: "Digit1" }],
        ["⌘ A", { key: "a", code: "KeyA", metaKey: true }],
        ["an IME composition", { key: "+", code: "Equal", metaKey: true, isComposing: true }],
    ])("ignores %s on macOS", (_, init) => {
        expect(zoomKeyAction(key(init), "mac")).toBeUndefined();
    });

    it.each([
        ["⌘ = (the Windows key)", { key: "=", code: "Equal", metaKey: true }],
        // Ctrl+Insert copies; NumLock off turns numpad 0 into Insert.
        ["Ctrl numpad Insert", { key: "Insert", code: "Numpad0", ctrlKey: true }],
    ])("ignores %s elsewhere", (_, init) => {
        expect(zoomKeyAction(key(init), "other")).toBeUndefined();
    });

    it("reads the platform the page runs on by default", () => {
        const zoomIn = key({ key: "=", code: "Equal", metaKey: true, ctrlKey: false });
        const expected = /mac/i.test(navigator.platform) ? "zoomIn" : undefined;

        expect(zoomKeyAction(zoomIn)).toBe(expected);
    });

    it("knows a host that keeps the zoom keys by its marked ancestor", () => {
        const host = document.createElement("html");
        const canvas = host.appendChild(document.createElement("div"));
        expect(hostKeepsZoomKeys(canvas)).toBe(false);

        host.setAttribute("data-zoom-key-hints", "off");

        expect(hostKeepsZoomKeys(canvas)).toBe(true);
    });
});
