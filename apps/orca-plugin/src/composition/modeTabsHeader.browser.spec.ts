// The BPMN webview puts the mode tabs into the panel header. The webview has no browser project, and
// this is the one that loads the page chrome (`panelChrome.css`) with the package's sheets, so the
// header's layout with the tabs is checked here: the narrowest panel, the longest languages.
import "../../../../libs/editor-chrome/src/panel/adapter/in/panelChrome.css";
import "../../../../packages/bpmn-modeler/src/styles/themesWithoutElementTemplates.css";
import "../../../../packages/bpmn-modeler/src/styles/mode.css";

import { mountPanelChrome, type PanelChrome } from "@miragon/bpmn-modeler-editor-chrome";
import { i18n } from "@miragon/bpmn-modeler-i18n";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import { mountModeTabs, type ModeTabs } from "@miragon/bpmn-modeler/mode";

const MIN_PANEL_WIDTH = 200;

const mounted: Array<{ chrome: PanelChrome; tabs: ModeTabs }> = [];

afterEach(() => {
    for (const { chrome, tabs } of mounted.splice(0)) {
        tabs.destroy();
        chrome.dispose();
        chrome.dropZone.parentElement!.remove();
    }
    i18n.setLanguage("en");
    document.documentElement.removeAttribute("data-bpmn-theme");
});

function headerAt(width: number) {
    document.documentElement.setAttribute("data-bpmn-theme", "light");
    const root = document.createElement("div");
    root.style.cssText = "position: fixed; inset: 0;";
    document.body.append(root);
    const chrome = mountPanelChrome(root, {
        store: { read: () => ({ panelWidth: width }), merge: () => undefined },
        translate: (key) => i18n.translate(key),
        onLanguageChange: (apply) => i18n.onChange(apply),
        focusCanvas: () => undefined,
        isCanvasFocused: () => false,
    });
    chrome.panelHost.style.width = `${width}px`;
    const tabs = mountModeTabs({ tabsEl: chrome.headerSlot, onSelect: () => undefined });
    tabs.render({ mode: "implement", engine: "c8", busy: false });
    mounted.push({ chrome, tabs });
    return chrome;
}

const box = (element: Element) => element.getBoundingClientRect();

describe.each(["de", "ru"] as const)("the mode tabs in a %s panel header", (language) => {
    it("leave the close button in place at the narrowest panel", () => {
        i18n.setLanguage(language);
        const chrome = headerAt(MIN_PANEL_WIDTH);
        const header = chrome.panelHost.querySelector(".panel-header")!;
        const close = chrome.panelHost.querySelector(".panel-header-close")!;
        const tabs = [...chrome.panelHost.querySelectorAll(".mode-tab")];

        expect(box(close).right).toBeLessThanOrEqual(box(header).right);
        expect(box(tabs[0]).left).toBeGreaterThanOrEqual(box(chrome.headerSlot).left);
        expect(box(close).left).toBeGreaterThanOrEqual(box(tabs.at(-1)!).right);
        expect(box(header).right).toBeLessThanOrEqual(box(chrome.panelHost).right);
    });

    it("keep each tab's full name for assistive technology", () => {
        i18n.setLanguage(language);
        headerAt(MIN_PANEL_WIDTH);

        for (const label of ["View", "Design", "Implement"]) {
            const name = i18n.translate(label);
            expect(page.getByRole("tab", { name, exact: true }).elements(), name).toHaveLength(1);
        }
    });
});
