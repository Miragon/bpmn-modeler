import EventBus from "diagram-js/lib/core/EventBus";
import { Injector } from "didi";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BottomRightCornerModule } from "./bottomRightCornerModule";

type KeyListener = (context: { keyEvent: KeyboardEvent }) => unknown;

function fakeDiagram({ withKeyboard = true } = {}) {
    const canvasContainer = document.createElement("div");
    document.body.append(canvasContainer);
    const eventBus = new EventBus();
    let zoom = 1;
    const canvas = {
        getContainer: () => canvasContainer,
        focus: vi.fn(),
        isFocused: vi.fn(() => false),
        viewbox: vi.fn(() => ({
            inner: { x: 0, y: 0, width: 200, height: 100 },
            outer: { width: 800, height: 600 },
        })),
        zoom: vi.fn((level?: number) => {
            if (typeof level === "number") zoom = level;
            return zoom;
        }),
        getRootElement: vi.fn(() => ({ children: [] })),
    };
    const keyListeners: KeyListener[] = [];
    const keyboard = {
        getBinding: () => canvasContainer,
        addListener: vi.fn((_priority: number, listener: KeyListener) =>
            keyListeners.push(listener),
        ),
        removeListener: vi.fn(),
    };
    const injector = new Injector([
        {
            eventBus: ["value", eventBus],
            canvas: ["value", canvas],
            translate: ["value", (template: string) => `translated ${template}`],
            ...(withKeyboard ? { keyboard: ["value", keyboard] } : {}),
        },
        BottomRightCornerModule,
    ]);
    injector.init();
    const corner = () =>
        canvasContainer.querySelector<HTMLElement>(':scope > [data-corner="bottom-right"]');
    const button = (selector: string) => corner()?.querySelector<HTMLButtonElement>(selector);
    return { eventBus, canvas, canvasContainer, corner, button, keyboard, keyListeners, injector };
}

afterEach(() => document.body.replaceChildren());

describe("BottomRightCornerModule", () => {
    it("adds the view island as the canvas's last child on diagram.init and removes it on diagram.destroy", () => {
        const { eventBus, canvasContainer, corner, button, keyboard } = fakeDiagram();
        canvasContainer.append(document.createElement("svg"));
        expect(corner()).toBeNull();

        eventBus.fire("diagram.init");
        expect(canvasContainer.lastElementChild).toBe(corner());
        expect(button(".fit-viewport-button")).not.toBeNull();

        eventBus.fire("diagram.destroy");
        expect(corner()).toBeNull();
        expect(keyboard.removeListener).toHaveBeenCalledOnce();
    });

    it("gives features the island, and takes the zoom keys from diagram-js's keyboard", () => {
        const { injector, keyboard, keyListeners, canvas } = fakeDiagram();

        expect(injector.get("bottomRightCorner")).toHaveProperty("addTool");
        expect(keyboard.addListener.mock.calls[0][0]).toBeGreaterThan(1000);
        keyListeners[0]({
            keyEvent: new KeyboardEvent("keydown", { key: "0", code: "Digit0", ctrlKey: true }),
        });
        expect(canvas.zoom).toHaveBeenCalledWith(1, "auto");
    });

    it("builds the island without diagram-js's keyboard", () => {
        const { eventBus, corner } = fakeDiagram({ withKeyboard: false });

        eventBus.fire("diagram.init");

        expect(corner()).not.toBeNull();
    });

    it("names no zoom keys once attached to a page whose host keeps them", () => {
        const { eventBus, canvasContainer, button } = fakeDiagram();
        eventBus.fire("diagram.init");
        expect(button(".zoom-in")?.dataset.shortcut).toBeDefined();
        const host = document.createElement("div");
        host.setAttribute("data-zoom-key-hints", "off");
        document.body.append(host);

        host.append(canvasContainer);
        eventBus.fire("attach");

        expect(button(".zoom-in")?.dataset.shortcut).toBeUndefined();
        expect(button(".fit-viewport-button")?.dataset.shortcut).toBeDefined();
    });

    it("adds nothing when an earlier diagram.init listener throws", () => {
        const { eventBus, corner } = fakeDiagram();
        eventBus.on("diagram.init", () => {
            throw new Error("late poison");
        });

        expect(() => eventBus.fire("diagram.init")).toThrow("late poison");

        expect(corner()).toBeNull();
    });
});
