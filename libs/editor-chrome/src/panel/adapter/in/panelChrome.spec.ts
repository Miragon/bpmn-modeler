// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { INITIALLY_COLLAPSED_PANEL_ATTRIBUTE } from "@miragon/bpmn-modeler-shared";

import type { PropertiesPanelUiState } from "../../domain/propertiesPanelUiState";
import type { PanelStateStore } from "../../port/panelStateStore";
import {
    mountEditorCanvas,
    mountPanelChrome,
    type PanelChrome,
    type PanelChromeOptions,
} from "./panelChrome";

const GERMAN: Record<string, string> = {
    "Open properties panel": "Eigenschaftenbereich öffnen",
    "Close properties panel": "Eigenschaftenbereich schließen",
    "Properties": "Eigenschaften",
};

function memoryStore(initial?: PropertiesPanelUiState): PanelStateStore & {
    saved(): PropertiesPanelUiState | undefined;
} {
    let state = initial;
    return {
        read: () => state,
        merge: (partial) => {
            state = { ...state, ...partial };
        },
        saved: () => state,
    };
}

const mounted: PanelChrome[] = [];

function emptyRoot(): HTMLElement {
    const root = document.createElement("div");
    document.body.append(root);
    return root;
}

function mount(
    overrides: Partial<PanelChromeOptions> = {},
    root: HTMLElement = emptyRoot(),
): { chrome: PanelChrome; root: HTMLElement; options: PanelChromeOptions } {
    const options: PanelChromeOptions = {
        store: memoryStore(),
        translate: (key) => GERMAN[key] ?? key,
        onLanguageChange: () => () => undefined,
        focusCanvas: vi.fn(),
        isCanvasFocused: () => false,
        ...overrides,
    };
    const chrome = mountPanelChrome(root, options);
    mounted.push(chrome);
    return { chrome, root, options };
}

/** Lets the focus hand-over the header defers to a microtask run. */
const settled = () => Promise.resolve();

function press(key: string, shiftKey = false): void {
    document.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true }));
}

const closeButton = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>(".panel-header-close")!;
const edgeButton = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>(".panel-edge-toggle")!;

afterEach(() => {
    for (const chrome of mounted.splice(0)) {
        chrome.dispose();
    }
    document.body.replaceChildren();
});

describe("mountPanelChrome", () => {
    it("builds the canvas, the resizer and the panel with its mount into an empty root", () => {
        const { chrome, root } = mount();

        expect(root.querySelector(".content.with-diagram > .canvas")).toBe(chrome.canvas);
        expect(root.querySelector(".content > .panel-resizer")).toBe(chrome.resizer);
        expect(root.querySelector(".content > .properties-panel-parent")).toBe(chrome.panelHost);
        expect(chrome.panelHost.querySelector(".panel-mount")).toBe(chrome.panelMount);
        expect(chrome.dropZone.contains(chrome.canvas)).toBe(true);
    });

    it("heads the panel with its title in the slot and a close button", () => {
        const { chrome } = mount();

        const header = chrome.panelHost.firstElementChild!;
        expect(header.matches("header.panel-header")).toBe(true);
        expect(header.firstElementChild).toBe(chrome.headerSlot);
        expect(chrome.headerSlot.textContent).toBe("Eigenschaften");
        expect(chrome.panelHost.lastElementChild).toBe(chrome.panelMount);
    });

    it("names the panel as a landmark in the page's language", () => {
        const { chrome } = mount();

        expect(chrome.panelHost.getAttribute("role")).toBe("complementary");
        expect(chrome.panelHost.getAttribute("aria-label")).toBe("Eigenschaften");
    });

    it("labels both buttons with their action and keeps the shortcut out of the name", () => {
        const { root } = mount();

        expect(closeButton(root).getAttribute("aria-label")).toBe("Eigenschaftenbereich schließen");
        expect(closeButton(root).title).toBe("Eigenschaftenbereich schließen (Shift+P)");
        expect(closeButton(root).getAttribute("aria-keyshortcuts")).toBe("Shift+P");
        expect(closeButton(root).hasAttribute("aria-expanded")).toBe(false);
        expect(edgeButton(root).getAttribute("aria-label")).toBe("Eigenschaftenbereich öffnen");
        expect(edgeButton(root).title).toBe("Eigenschaftenbereich öffnen (Shift+P)");
        expect(edgeButton(root).getAttribute("aria-keyshortcuts")).toBe("Shift+P");
        expect(edgeButton(root).getAttribute("aria-expanded")).toBe("false");
        expect(edgeButton(root).getAttribute("aria-controls")).toBe("js-properties-panel");
    });

    it("relabels the header when the language changes", () => {
        let relabel = (): void => undefined;
        let language: Record<string, string> = {};
        const { root, chrome } = mount({
            translate: (key) => language[key] ?? key,
            onLanguageChange: (apply) => {
                relabel = apply;
                return () => undefined;
            },
        });

        language = GERMAN;
        relabel();

        expect(chrome.headerSlot.textContent).toBe("Eigenschaften");
        expect(chrome.panelHost.getAttribute("aria-label")).toBe("Eigenschaften");
        expect(closeButton(root).title).toBe("Eigenschaftenbereich schließen (Shift+P)");
        expect(edgeButton(root).title).toBe("Eigenschaftenbereich öffnen (Shift+P)");
    });

    it("keeps a title a client put into the slot when the language changes", () => {
        let relabel = (): void => undefined;
        const { chrome } = mount({
            onLanguageChange: (apply) => {
                relabel = apply;
                return () => undefined;
            },
        });
        const tabs = document.createElement("div");

        chrome.headerSlot.replaceChildren(tabs);
        relabel();

        expect([...chrome.headerSlot.children]).toEqual([tabs]);
    });

    it("closes from the header, shows the edge button and hands it the focus", async () => {
        const store = memoryStore();
        const onVisibilityChosen = vi.fn();
        const { root, chrome } = mount({ store, onVisibilityChosen });

        closeButton(root).focus();
        closeButton(root).click();
        await settled();

        expect(chrome.panel.isVisible()).toBe(false);
        expect(edgeButton(root).hidden).toBe(false);
        expect(document.activeElement).toBe(edgeButton(root));
        expect(store.saved()?.panelVisible).toBe(false);
        expect(onVisibilityChosen).toHaveBeenCalledWith(false);
    });

    it("reopens from the edge button, hides it and hands the focus to the close button", () => {
        const { root, chrome } = mount();
        closeButton(root).click();

        edgeButton(root).focus();
        edgeButton(root).click();

        expect(chrome.panel.isVisible()).toBe(true);
        expect(edgeButton(root).hidden).toBe(true);
        expect(document.activeElement).toBe(closeButton(root));
    });

    it("moves the focus between the two buttons when Shift+P toggles the panel", async () => {
        const { root } = mount();

        closeButton(root).focus();
        press("P", true);
        await settled();
        expect(document.activeElement).toBe(edgeButton(root));

        press("P", true);
        expect(document.activeElement).toBe(closeButton(root));
    });

    it("hands the panel's focus to the canvas on Shift+P without passing the edge button", async () => {
        const canvasTarget = document.createElement("button");
        document.body.append(canvasTarget);
        const { root, chrome } = mount({ focusCanvas: () => canvasTarget.focus() });
        // A group header: Shift+P leaves text fields alone.
        const field = document.createElement("button");
        chrome.panelMount.append(field);
        const edgeFocus = vi.fn();
        edgeButton(root).addEventListener("focus", edgeFocus);

        field.focus();
        press("P", true);
        await settled();

        expect(document.activeElement).toBe(canvasTarget);
        expect(edgeFocus).not.toHaveBeenCalled();
    });

    it("hands the edge button's focus to the canvas when the view hides the panel", () => {
        const focusCanvas = vi.fn();
        const { root, chrome } = mount({ focusCanvas });
        chrome.panel.setVisible(false);
        edgeButton(root).focus();

        chrome.hidePanel(true);

        expect(focusCanvas).toHaveBeenCalledOnce();
    });

    it("leaves the focus alone when the panel closes while it is elsewhere", () => {
        const { root, chrome } = mount();
        const outside = document.createElement("button");
        document.body.append(outside);
        outside.focus();

        chrome.panel.setVisible(false);

        expect(document.activeElement).toBe(outside);
        expect(edgeButton(root).hidden).toBe(false);
    });

    it("leaves the divider without a toggle and the open panel without an edge button", () => {
        const { root } = mount();

        expect(root.querySelector(".panel-resizer-toggle")).toBeNull();
        expect(edgeButton(root).hidden).toBe(true);
    });

    it("toggles the panel with Shift+P and remembers the user's choice", () => {
        const store = memoryStore();
        const onVisibilityChosen = vi.fn();
        const { chrome } = mount({ store, onVisibilityChosen });

        press("P", true);

        expect(chrome.panel.isVisible()).toBe(false);
        expect(store.saved()?.panelVisible).toBe(false);
        expect(onVisibilityChosen).toHaveBeenCalledWith(false);

        press("P", true);

        expect(chrome.panel.isVisible()).toBe(true);
    });

    it("leaves Shift+P to the view while the gate is closed", () => {
        const { chrome } = mount({ isEnabled: () => false });

        press("P", true);

        expect(chrome.panel.isVisible()).toBe(true);
    });

    it.each([
        ["moves focus to the canvas on Escape when asked to", { escapeToCanvas: true }, 1],
        ["leaves Escape alone by default", {}, 0],
    ])("%s", (_, escapeOption, canvasFocusCount) => {
        const focusCanvas = vi.fn();
        mount({ focusCanvas, ...escapeOption });

        press("Escape");

        expect(focusCanvas).toHaveBeenCalledTimes(canvasFocusCount);
    });

    it("opens at the saved width and visibility", () => {
        const { chrome } = mount({ store: memoryStore({ panelWidth: 420, panelVisible: false }) });

        expect(chrome.panel.isVisible()).toBe(false);

        chrome.panel.setVisible(true);

        expect(chrome.panelHost.style.width).toBe("420px");
    });

    it("starts collapsed when the shell marks the root, so the panel cannot flash open", () => {
        const root = emptyRoot();
        root.setAttribute(INITIALLY_COLLAPSED_PANEL_ATTRIBUTE, "");

        const { chrome } = mount({}, root);

        expect(chrome.panel.isVisible()).toBe(false);
        expect(edgeButton(root).hidden).toBe(false);
        expect(chrome.panelHost.classList).toContain("collapsed");
        expect(chrome.resizer.classList).toContain("collapsed");
        expect(chrome.visibility.isDecided()).toBe(false);
    });

    it("hides and shows the panel with its resizer", () => {
        const { chrome } = mount();

        chrome.hidePanel(true);

        expect(chrome.panelHost.hidden).toBe(true);
        expect(chrome.resizer.hidden).toBe(true);
    });

    it.each([
        ["collapsed", false, false],
        ["open", true, true],
    ])(
        "hides the edge button with the panel and brings it back per state while %s",
        (_, visible, edgeHidden) => {
            const { chrome, root } = mount();
            chrome.panel.setVisible(visible);

            chrome.hidePanel(true);
            expect(edgeButton(root).hidden).toBe(true);

            chrome.hidePanel(false);
            expect(edgeButton(root).hidden).toBe(edgeHidden);
        },
    );

    it("keeps the edge button out of a hidden view when the panel collapses meanwhile", () => {
        const { chrome, root } = mount();

        chrome.hidePanel(true);
        chrome.panel.setVisible(false);

        expect(edgeButton(root).hidden).toBe(true);
    });

    it("stops answering Shift+P and the header buttons once disposed", () => {
        let unsubscribed = 0;
        const { chrome, root } = mount({
            onLanguageChange: () => () => {
                unsubscribed++;
            },
        });
        mounted.splice(0);

        chrome.dispose();
        press("P", true);
        closeButton(root).click();

        expect(chrome.panel.isVisible()).toBe(true);
        expect(unsubscribed).toBe(1);
    });
});

describe("mountEditorCanvas", () => {
    it("builds the canvas alone for a page without a properties panel", () => {
        const root = emptyRoot();

        const { dropZone, canvas } = mountEditorCanvas(root);

        expect(root.firstElementChild).toBe(dropZone);
        expect(dropZone.children).toEqual(expect.objectContaining({ length: 1 }));
        expect(dropZone.firstElementChild).toBe(canvas);
        expect(root.querySelector(".panel-resizer")).toBeNull();
    });
});
