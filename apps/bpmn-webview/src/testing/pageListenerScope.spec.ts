import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PageListenerScope } from "./pageListenerScope";

describe("the page listener scope", () => {
    let windowAddEventListener: PropertyDescriptor | undefined;

    beforeEach(() => {
        windowAddEventListener = Object.getOwnPropertyDescriptor(window, "addEventListener");
    });

    afterEach(() => {
        if (windowAddEventListener) {
            Object.defineProperty(window, "addEventListener", windowAddEventListener);
        }
    });

    it("removes the listeners added while it was open", () => {
        const listener = vi.fn();
        const scope = new PageListenerScope();
        window.addEventListener("message", listener);
        document.addEventListener("keydown", listener);

        scope.close();
        window.dispatchEvent(new Event("message"));
        document.dispatchEvent(new Event("keydown"));

        expect(listener).not.toHaveBeenCalled();
    });

    // Vitest's browser runner counts the page's error listeners through its own
    // `window.addEventListener` and reports a page error only while there is none.
    it("puts back the addEventListener a test runner set on the window before it", () => {
        const added: string[] = [];
        const addBefore = window.addEventListener;
        const runnerAddEventListener = function (
            this: Window,
            ...args: Parameters<Window["addEventListener"]>
        ) {
            added.push(args[0]);
            addBefore.apply(this, args);
        } as Window["addEventListener"];
        window.addEventListener = runnerAddEventListener;

        new PageListenerScope().close();
        window.addEventListener("error", () => undefined);

        expect(window.addEventListener).toBe(runnerAddEventListener);
        expect(added).toEqual(["error"]);
    });

    it("leaves no addEventListener of its own on a target that had none", () => {
        expect(Object.hasOwn(document, "addEventListener")).toBe(false);

        new PageListenerScope().close();

        expect(Object.hasOwn(document, "addEventListener")).toBe(false);
        expect(document.addEventListener).toBe(Document.prototype.addEventListener);
    });
});
