import EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type ViewCanvas, ViewCorner } from "./viewCorner";

type KeyListener = (context: { keyEvent: KeyboardEvent }) => unknown;

function setup({ withKeyboard = true, withTooltips = true } = {}) {
    const container = document.createElement("div");
    document.body.append(container);
    const eventBus = new EventBus();
    let zoom = 1;
    const canvas = {
        getContainer: () => container,
        focus: vi.fn(),
        isFocused: vi.fn(() => false),
        viewbox: vi.fn((box?: unknown) =>
            box
                ? undefined
                : {
                      inner: { x: 0, y: 0, width: 200, height: 100 },
                      outer: { width: 800, height: 600 },
                  },
        ),
        zoom: vi.fn((level?: number | string) => {
            if (typeof level === "number") zoom = level;
            return zoom;
        }),
        getRootElement: vi.fn(() => ({ children: [{}] })),
    };
    const keyListeners = new Map<KeyListener, number>();
    let binding: Element | null = null;
    const keyboard = {
        getBinding: () => binding,
        addListener: vi.fn((priority: number, listener: KeyListener) => {
            keyListeners.set(listener, priority);
        }),
        removeListener: vi.fn((listener: KeyListener) => keyListeners.delete(listener)),
    };
    const hoverTooltip = { add: vi.fn() };
    const viewCorner = ViewCorner.create({
        // The viewbox setter returns nothing; the fake shares one function for both.
        canvas: canvas as unknown as ViewCanvas,
        eventBus: eventBus as never,
        translate: (template) => `translated ${template}`,
        keyboard: withKeyboard ? keyboard : undefined,
        hoverTooltip: withTooltips ? hoverTooltip : undefined,
    });
    const corner = () =>
        container.querySelector<HTMLElement>(':scope > [data-corner="bottom-right"]');
    const button = (selector: string) => corner()?.querySelector<HTMLButtonElement>(selector);
    const press = (init: KeyboardEventInit) =>
        [...keyListeners.keys()].map((listener) =>
            listener({ keyEvent: new KeyboardEvent("keydown", init) }),
        );
    const bind = (bound: boolean) => {
        binding = bound ? container : null;
        eventBus.fire(bound ? "keyboard.bind" : "keyboard.unbind", { node: binding });
    };
    return {
        container,
        eventBus,
        canvas,
        keyboard,
        keyListeners,
        hoverTooltip,
        viewCorner,
        corner,
        button,
        press,
        bind,
    };
}

afterEach(() => document.body.replaceChildren());

describe("ViewCorner", () => {
    it("attaches the view island as the canvas's last child, named, and leaves on dispose", () => {
        const { container, viewCorner, corner, button, hoverTooltip } = setup();
        container.append(document.createElement("svg"));
        expect(corner()).toBeNull();

        viewCorner.attach();

        expect(container.lastElementChild).toBe(corner());
        expect(corner()!.getAttribute("aria-label")).toBe("translated View");
        expect(button(".fit-viewport-button")?.getAttribute("aria-label")).toBe(
            "translated Fit to view",
        );
        expect(hoverTooltip.add).toHaveBeenCalledWith(
            expect.objectContaining({ container: corner() }),
        );

        viewCorner.dispose();
        expect(corner()).toBeNull();
    });

    it("fits into the inset area and marks the fit button while the canvas holds the keyboard", () => {
        const { eventBus, canvas, viewCorner, button } = setup();
        viewCorner.attach();
        viewCorner.syncView();

        button(".fit-viewport-button")!.dispatchEvent(new MouseEvent("click", { detail: 1 }));
        expect(canvas.focus).toHaveBeenCalledOnce();
        expect(canvas.viewbox).toHaveBeenCalledWith(
            expect.objectContaining({ width: expect.any(Number) }),
        );

        eventBus.fire("canvas.focus.changed", { focused: true });
        expect(button(".fit-viewport-button")?.hasAttribute("data-canvas-focused")).toBe(true);
    });

    it("follows the level the canvas reports and whether the shown root has content", () => {
        const { eventBus, canvas, viewCorner, button } = setup();
        viewCorner.attach();
        expect(button(".fit-viewport-button")?.getAttribute("aria-disabled")).toBe("true");

        eventBus.fire("canvas.viewbox.changed", { viewbox: { scale: 0.5 } });
        eventBus.fire("root.set", { element: { children: [{}] } });

        expect(button(".zoom-level")?.textContent).toBe("translated {value}%");
        expect(button(".zoom-in")?.hasAttribute("aria-disabled")).toBe(false);
        expect(button(".fit-viewport-button")?.hasAttribute("aria-disabled")).toBe(false);
        expect(canvas.zoom).not.toHaveBeenCalled();

        eventBus.fire("canvas.viewbox.changed", { viewbox: { scale: 4 } });
        eventBus.fire("root.set", { element: { children: [] } });
        expect(button(".zoom-in")?.getAttribute("aria-disabled")).toBe("true");
        expect(button(".fit-viewport-button")?.getAttribute("aria-disabled")).toBe("true");
    });

    it("reads the view of a canvas that already shows a diagram", () => {
        const { canvas, viewCorner, button } = setup();
        canvas.zoom(4);
        viewCorner.attach();

        viewCorner.syncView();

        expect(canvas.getRootElement).toHaveBeenCalled();
        expect(button(".zoom-in")?.getAttribute("aria-disabled")).toBe("true");
        expect(button(".fit-viewport-button")?.hasAttribute("aria-disabled")).toBe(false);
    });

    it("zooms by key ahead of diagram-js's own bindings, claims only the zoom keys and lets go on dispose", () => {
        const { canvas, keyboard, keyListeners, viewCorner, press } = setup();
        viewCorner.attach();

        expect([...keyListeners.values()][0]).toBeGreaterThan(1000);
        expect(press({ key: "+", code: "Equal", ctrlKey: true })).toEqual([true]);
        expect(canvas.zoom()).toBe(1.35);
        expect(press({ key: "a", code: "KeyA", ctrlKey: true })).toEqual([undefined]);

        viewCorner.dispose();
        expect(keyboard.removeListener).toHaveBeenCalledOnce();
        expect(keyListeners.size).toBe(0);
    });

    it("works without diagram-js's keyboard or tooltips", () => {
        const { viewCorner, corner } = setup({ withKeyboard: false, withTooltips: false });

        viewCorner.attach();
        viewCorner.dispose();

        expect(corner()).toBeNull();
    });

    it("names the keys only while diagram-js's keyboard is bound", () => {
        const { viewCorner, button, bind } = setup();
        viewCorner.attach();
        expect(button(".zoom-in")?.dataset.shortcut).toBeUndefined();

        bind(true);
        expect(button(".zoom-in")?.dataset.shortcut).toBeDefined();
        expect(button(".fit-viewport-button")?.dataset.shortcut).toBeDefined();

        bind(false);
        expect(button(".zoom-in")?.dataset.shortcut).toBeUndefined();
        expect(button(".fit-viewport-button")?.dataset.shortcut).toBeUndefined();
    });

    it("names no zoom keys, but fit's, in a page whose host keeps the zoom keys", () => {
        const { container, viewCorner, button, bind } = setup();
        viewCorner.attach();
        bind(true);

        const host = document.createElement("div");
        host.setAttribute("data-zoom-key-hints", "off");
        document.body.append(host);
        host.append(container);
        viewCorner.syncKeyHints();

        expect(button(".zoom-in")?.dataset.shortcut).toBeUndefined();
        expect(button(".zoom-in")?.hasAttribute("aria-keyshortcuts")).toBe(false);
        expect(button(".fit-viewport-button")?.dataset.shortcut).toBe("Shift+1");
    });
});
