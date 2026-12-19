// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

const sheet = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");
const panelChromeCss = sheet("../../../../libs/editor-chrome/src/panel/adapter/in/panelChrome.css");
const modeCss = sheet("../../../../packages/bpmn-modeler/src/styles/mode.css");

afterEach(() => {
    document.head.replaceChildren();
    document.body.replaceChildren();
});

function injectStylesheets(...sheets: string[]): void {
    for (const sheet of sheets) {
        const style = document.createElement("style");
        style.textContent = sheet;
        document.head.append(style);
    }
}

function mountPanelHost(): HTMLElement {
    const page = document.createElement("div");
    page.className = "content with-diagram";
    const panelHost = document.createElement("div");
    panelHost.className = "properties-panel-parent panel-host";
    page.append(panelHost);
    document.body.append(page);
    return panelHost;
}

// A lazily loaded package chunk can land the mode sheet before or after the page's.
describe("the mode tabs' panel host on the editor page", () => {
    it.each([
        ["the page sheet before mode.css", [panelChromeCss, modeCss]],
        ["mode.css before the page sheet", [modeCss, panelChromeCss]],
    ])("stays a visible flex column with %s", (_order, sheets) => {
        injectStylesheets(...sheets);

        const computedStyle = getComputedStyle(mountPanelHost());

        expect(computedStyle.display).toBe("flex");
        expect(computedStyle.overflow).toBe("hidden");
    });

    // The collapsed panel keeps its tabs out of reach: no key may switch a mode the user cannot see.
    it("hides the mode tabs of a collapsed panel", () => {
        injectStylesheets(panelChromeCss, modeCss);
        const panelHost = mountPanelHost();
        panelHost.classList.add("collapsed");
        panelHost.innerHTML = `
            <header class="panel-header"><div class="panel-header-slot">
                <div class="mode-tabs" role="tablist"><button class="mode-tab" role="tab"></button></div>
            </div></header>`;

        expect(getComputedStyle(panelHost.querySelector(".mode-tab")!).visibility).toBe("hidden");
    });
});
