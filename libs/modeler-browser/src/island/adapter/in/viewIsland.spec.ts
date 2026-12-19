import { afterEach, describe, expect, it, vi } from "vitest";

import { ViewIsland, type ViewIslandOptions } from "./viewIsland";

const GERMAN: Record<string, string> = {
    "Zoom": "Zoom",
    "Zoom out": "Verkleinern",
    "Zoom in": "Vergrößern",
    "Zoom to 100% (now {percent})": "Auf 100 % (jetzt {percent})",
    "Fit to view": "Einpassen",
    "{value}%": "{value}\u00a0%",
};

function fakeCanvas(start = 1) {
    let level = start;
    return {
        zoom: vi.fn((next?: number) => {
            if (next !== undefined) level = next;
            return level;
        }),
    };
}

const islands: ViewIsland[] = [];

function create(overrides: Partial<ViewIslandOptions> = {}) {
    const canvas = fakeCanvas();
    let focusListener: (focused: boolean) => void = () => undefined;
    let zoomListener: (zoom: number) => void = () => undefined;
    let contentListener: () => void = () => undefined;
    const options: ViewIslandOptions = {
        canvas,
        fit: vi.fn(),
        canFit: () => true,
        focusCanvas: vi.fn(),
        isCanvasFocused: () => false,
        onCanvasFocusChanged: (listener) => {
            focusListener = listener;
            return vi.fn();
        },
        onZoomChanged: (listener) => {
            zoomListener = listener;
            return vi.fn();
        },
        onContentChanged: (listener) => {
            contentListener = listener;
            return vi.fn();
        },
        translate: (template, replacements) =>
            template.replace(/\{(\w+)\}/g, (_, name: string) => String(replacements?.[name] ?? "")),
        ...overrides,
    };
    const island = ViewIsland.create(options);
    document.body.append(island.element);
    islands.push(island);
    const button = (selector: string) => island.element.querySelector<HTMLButtonElement>(selector)!;
    return {
        island,
        canvas,
        options,
        button,
        focus: (focused: boolean) => focusListener(focused),
        zoomChanged: (zoom: number) => zoomListener(zoom),
        contentChanged: () => contentListener(),
    };
}

const click = (button: HTMLElement, detail = 1) =>
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail }));

afterEach(() => {
    islands.splice(0).forEach((island) => island.dispose());
    document.body.replaceChildren();
});

describe("ViewIsland", () => {
    it("shows 100% until the canvas reports its level, without reading it", () => {
        const { button, canvas } = create();

        expect(button(".zoom-level").textContent).toBe("100%");
        expect(canvas.zoom).not.toHaveBeenCalled();
    });

    it("lays out − level + | fit in one named group", () => {
        const { island } = create();

        expect(island.element.matches(".modeler-island.view-island[role=group]")).toBe(true);
        expect(island.element.getAttribute("aria-label")).toBe("Zoom");
        expect([...island.element.children].map((child) => child.className)).toEqual([
            "modeler-island-separator view-island-tools-end",
            "modeler-island-button zoom-out",
            "modeler-island-button zoom-level",
            "modeler-island-button zoom-in",
            "modeler-island-separator",
            "modeler-island-button fit-viewport-button",
        ]);
    });

    it("puts tools before the zoom group, behind a separator only while there are any", () => {
        const { island } = create();
        const separator = island.element.querySelector<HTMLElement>(".view-island-tools-end")!;
        expect(separator.hidden).toBe(true);

        const tool = document.createElement("button");
        const remove = island.addTool(tool, 10);

        expect(island.element.firstElementChild).toBe(tool);
        expect(separator.hidden).toBe(false);
        remove();
        expect(separator.hidden).toBe(true);
    });

    it("steps the zoom through the fixed steps and resets it to 100%", () => {
        const { button, canvas } = create();

        click(button(".zoom-in"));
        expect(canvas.zoom).toHaveBeenCalledWith(1.35, "auto");
        click(button(".zoom-out"));
        click(button(".zoom-out"));
        expect(canvas.zoom()).toBe(0.74);
        click(button(".zoom-level"));
        expect(canvas.zoom).toHaveBeenLastCalledWith();
        expect(canvas.zoom()).toBe(1);
    });

    it("shows the level in the page's language and names its target", () => {
        const { button, zoomChanged } = create({
            translate: (template, replacements) =>
                (GERMAN[template] ?? template).replace(/\{(\w+)\}/g, (_, name: string) =>
                    String(replacements?.[name] ?? ""),
                ),
        });
        zoomChanged(0.86);

        expect(button(".zoom-level").textContent).toBe("86 %");
        expect(button(".zoom-level").getAttribute("aria-label")).toBe("Auf 100 % (jetzt 86 %)");
        expect(button(".zoom-in").getAttribute("aria-label")).toBe("Vergrößern");
    });

    it("disables − at 20% and + at 400%, and fit with nothing to fit", () => {
        let fittable = false;
        const { button, canvas, zoomChanged, contentChanged, options } = create({
            canFit: () => fittable,
        });

        canvas.zoom(0.2);
        zoomChanged(0.2);
        expect(button(".zoom-out").getAttribute("aria-disabled")).toBe("true");
        click(button(".zoom-out"));
        expect(canvas.zoom()).toBe(0.2);
        expect(button(".fit-viewport-button").getAttribute("aria-disabled")).toBe("true");
        click(button(".fit-viewport-button"));
        expect(options.fit).not.toHaveBeenCalled();

        fittable = true;
        zoomChanged(4);
        contentChanged();
        expect(button(".zoom-in").getAttribute("aria-disabled")).toBe("true");
        expect(button(".zoom-out").hasAttribute("aria-disabled")).toBe(false);
        expect(button(".fit-viewport-button").hasAttribute("aria-disabled")).toBe(false);
    });

    it("hands the keyboard back to the canvas after a pointer click, not after a keyboard press", () => {
        const { button, options } = create();

        click(button(".zoom-in"), 1);
        click(button(".fit-viewport-button"), 1);
        expect(options.focusCanvas).toHaveBeenCalledTimes(2);

        click(button(".zoom-in"), 0);
        expect(options.focusCanvas).toHaveBeenCalledTimes(2);
        expect(options.fit).toHaveBeenCalledOnce();
    });

    it("marks the fit button while the canvas holds the keyboard", () => {
        const { button, focus } = create({ isCanvasFocused: () => true });
        expect(button(".fit-viewport-button").hasAttribute("data-canvas-focused")).toBe(true);

        focus(false);

        expect(button(".fit-viewport-button").hasAttribute("data-canvas-focused")).toBe(false);
    });

    it("runs a key's action", () => {
        const { island, canvas, options } = create();

        island.perform("zoomIn");
        expect(canvas.zoom()).toBe(1.35);
        island.perform("zoomReset");
        expect(canvas.zoom).toHaveBeenCalledWith(1, "auto");
        expect(canvas.zoom()).toBe(1);
        island.perform("fit");
        expect(options.fit).toHaveBeenCalledOnce();
    });

    it("names no keys until told, then the zoom keys and fit each as told", () => {
        const { island, button } = create();
        expect(button(".zoom-in").dataset.tooltip).toBe("Zoom in");
        expect(button(".zoom-in").dataset.shortcut).toBeUndefined();

        island.showKeyHints({ zoom: true, fit: true });
        expect(button(".zoom-in").dataset.shortcut).toBe("Ctrl+Plus");
        expect(button(".zoom-in").getAttribute("aria-keyshortcuts")).toBe("Control+Plus");
        expect(button(".fit-viewport-button").dataset.shortcut).toBe("Shift+1");

        island.showKeyHints({ zoom: false, fit: true });
        expect(button(".zoom-in").dataset.shortcut).toBeUndefined();
        expect(button(".zoom-in").hasAttribute("aria-keyshortcuts")).toBe(false);
        expect(button(".fit-viewport-button").getAttribute("aria-keyshortcuts")).toBe("Shift+1");
    });

    it("names ⌘ on macOS", () => {
        const { island, button } = create({ platform: "mac" });

        island.showKeyHints({ zoom: true, fit: true });

        expect(button(".zoom-out").dataset.shortcut).toBe("⌘−");
        expect(button(".zoom-out").getAttribute("aria-keyshortcuts")).toBe("Meta+Minus");
        expect(button(".fit-viewport-button").dataset.shortcut).toBe("⇧1");
    });

    it("removes itself and its listeners on dispose", () => {
        const unsubscribe = vi.fn();
        const { island } = create({
            onCanvasFocusChanged: () => unsubscribe,
            onZoomChanged: () => unsubscribe,
            onContentChanged: () => unsubscribe,
        });

        island.dispose();
        island.dispose();

        expect(island.element.isConnected).toBe(false);
        expect(unsubscribe).toHaveBeenCalledTimes(3);
    });
});
