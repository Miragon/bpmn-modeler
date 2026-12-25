import { CommandRegistry } from "@theia/core/shared/@lumino/commands";
import { Menu } from "@theia/core/shared/@lumino/widgets";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    Object.defineProperty(globalThis, "DragEvent", {
        configurable: true,
        value: class extends Event {},
    });
});

import { WebviewMenuDismissContribution } from "./webview-menu-dismiss-contribution";

/** What Theia's `WebviewWidget` dispatches when the user presses the mouse inside a webview. */
function pressMouseInWebview(): void {
    document.dispatchEvent(new MouseEvent("mousedown", { clientX: 300, clientY: 200 }));
}

describe("WebviewMenuDismissContribution", () => {
    const contribution = new WebviewMenuDismissContribution();
    let menu: Menu;

    beforeEach(() => {
        contribution.onStart();
        const commands = new CommandRegistry();
        commands.addCommand("save", { label: "Save", execute: () => undefined });
        menu = new Menu({ commands });
        menu.addItem({ command: "save" });
        menu.open(0, 0);
    });

    afterEach(() => {
        contribution.onStop();
        menu.dispose();
    });

    it("closes an open menu when the user clicks into a webview", () => {
        expect(menu.isAttached).toBe(true);

        pressMouseInWebview();

        expect(menu.isAttached).toBe(false);
    });

    it("adds nothing to a click outside webviews, which brings its own pointer event", () => {
        const onPointerDown = vi.fn();
        document.addEventListener("pointerdown", onPointerDown);

        document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));

        expect(onPointerDown).not.toHaveBeenCalled();
        document.removeEventListener("pointerdown", onPointerDown);
    });

    it("stops with the application", () => {
        contribution.onStop();

        pressMouseInWebview();

        expect(menu.isAttached).toBe(true);
    });
});
