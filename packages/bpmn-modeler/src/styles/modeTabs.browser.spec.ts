// The mode tabs over the neutral roles: the theme sheet and `mode.css`, in Chromium.
import "./themes.css";
import "./mode.css";

import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import {
    contrastRatio,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
    WCAG_NON_TEXT_CONTRAST,
} from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";
import { mountModeTabs, type ModeTabs } from "../modeSession/adapter/in/modeTabs";

const IDE_COLOUR = "rgb(1, 2, 3)";
const IDE_VARIABLES = [
    "--vscode-focusBorder",
    "--vscode-toolbar-hoverBackground",
    "--vscode-menu-background",
    "--vscode-menu-foreground",
    "--vscode-descriptionForeground",
];

const mounted: Array<{ tabs: ModeTabs; root: HTMLElement }> = [];

afterEach(() => {
    for (const { tabs, root } of mounted.splice(0)) {
        tabs.destroy();
        root.remove();
    }
    for (const name of IDE_VARIABLES) document.documentElement.style.removeProperty(name);
});

/** The tabs in a 44px header strip inside an instance root with `attributes`. */
function tabsIn(attributes: Record<string, string>, { untagged = false } = {}) {
    const selected: string[] = [];
    const root = document.createElement("div");
    for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
    root.style.cssText = "display: flex; height: 44px; width: 400px;";
    const slot = document.createElement("div");
    slot.style.cssText = "display: flex; align-items: center; flex: 1; min-width: 0;";
    root.append(slot);
    document.body.append(root);
    const tabs = mountModeTabs({
        tabsEl: slot,
        translate: (template) => template,
        onLabelChange: () => undefined,
        onSelect: (mode) => selected.push(mode),
    });
    tabs.render({ mode: "design", engine: untagged ? undefined : "c7", busy: false });
    mounted.push({ tabs, root });
    const tab = (mode: string) => root.querySelector<HTMLElement>(`[data-mode="${mode}"]`)!;
    return { root, tabs, tab, selected };
}

function role(element: HTMLElement, name: string): string {
    const probe = document.createElement("i");
    probe.style.color = `var(--modeler-${name})`;
    element.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

const underline = (tab: HTMLElement) =>
    getComputedStyle(tab).boxShadow.match(/^(rgba?\([^)]*\)|color\([^)]*\))/)![1];

describe.each([
    ["neutral light", { "data-bpmn-theme": "light" }],
    ["neutral dark", { "data-bpmn-theme": "dark" }],
    ["high contrast light", { "data-bpmn-theme": "light", "data-bpmn-contrast": "high" }],
    ["high contrast dark", { "data-bpmn-theme": "dark", "data-bpmn-contrast": "high" }],
])("the %s mode tabs", (_, attributes) => {
    it("keep every label legible on the panel surface", () => {
        const { root, tab } = tabsIn(attributes);
        const surface = role(root, "surface");

        for (const mode of ["view", "design", "implement"]) {
            expect(
                contrastRatio(getComputedStyle(tab(mode)).color, surface),
                mode,
            ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
        }
    });

    it("underline the selected tab apart from the surface", () => {
        const { root, tab } = tabsIn(attributes);

        expect(
            contrastRatio(underline(tab("design")), role(root, "surface")),
        ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
    });
});

describe("the mode tabs", () => {
    it("keep their widths when the selection moves", () => {
        const { tabs, tab } = tabsIn({ "data-bpmn-theme": "light" });
        const widths = () => ["view", "design", "implement"].map((mode) => tab(mode).offsetWidth);
        const before = widths();

        tabs.render({ mode: "view", engine: "c7", busy: false });

        expect(widths()).toEqual(before);
    });

    it("name each tab once, without the width-keeping copy", async () => {
        tabsIn({ "data-bpmn-theme": "light" });

        expect(page.getByRole("tab", { name: "Design", exact: true }).elements()).toHaveLength(1);
    });

    it("read no colour of the IDE's, nor does the deprecated chip and menu", () => {
        for (const name of IDE_VARIABLES)
            document.documentElement.style.setProperty(name, IDE_COLOUR);
        const { root, tab } = tabsIn({ "data-bpmn-theme": "dark" });
        // The deprecated strip's chip and menu share the sheet.
        root.insertAdjacentHTML(
            "beforeend",
            '<button class="mode-chip"></button><div class="mode-menu"><button class="mode-menu-item"></button></div>',
        );

        const painted = [
            tab("view"),
            tab("design"),
            ...root.querySelectorAll<HTMLElement>(".mode-chip, .mode-menu, .mode-menu-item"),
        ].flatMap((element) => {
            const style = getComputedStyle(element);
            return [style.color, style.backgroundColor, style.boxShadow, style.borderTopColor];
        });

        expect(painted.join(" ")).not.toContain(IDE_COLOUR);
    });

    it.each(["{Enter}", " "])("choose the focused tab with %s", async (key) => {
        const { tab, selected } = tabsIn({ "data-bpmn-theme": "light" });
        tab("view").focus();

        await userEvent.keyboard(key);

        expect(selected).toEqual(["view"]);
    });

    it("let Enter on the unavailable Implement tab do nothing", async () => {
        const { tab, selected } = tabsIn({ "data-bpmn-theme": "light" }, { untagged: true });
        tab("implement").focus();

        await userEvent.keyboard("{Enter}");

        expect(document.activeElement).toBe(tab("implement"));
        expect(selected).toEqual([]);
    });
});
