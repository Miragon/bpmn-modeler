// The Miragon theme over the packages' neutral roles: the sheets Orca's editors load, checked in Chromium.
import "../../../../libs/modeler-browser/src/theme/modelerRoles.light.css";
import "../../../../libs/modeler-browser/src/theme/modelerRoles.dark.css";
import "../../../../libs/modeler-browser/src/theme/libraryFonts.css";
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";

import { afterEach, describe, expect, it } from "vitest";

const roots: HTMLElement[] = [];

function instanceRoot(attributes: Record<string, string>): HTMLElement {
    const root = document.createElement("div");
    for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
    document.body.append(root);
    roots.push(root);
    return root;
}

const role = (root: HTMLElement, name: string) =>
    getComputedStyle(root).getPropertyValue(`--modeler-${name}`).trim().toUpperCase();

afterEach(() => roots.splice(0).forEach((root) => root.remove()));

describe("the Miragon modeler theme", () => {
    it.each(["data-bpmn-theme", "data-dmn-theme"])(
        "gives a light %s instance the brand's light roles",
        (theme) => {
            const root = instanceRoot({ [theme]: "light" });

            expect([role(root, "canvas"), role(root, "text"), role(root, "interaction")]).toEqual([
                "#F9F7F7",
                "#1D1D1D",
                "#335DE5",
            ]);
        },
    );

    it.each(["data-bpmn-theme", "data-dmn-theme"])(
        "gives a dark %s instance the brand's dark roles",
        (theme) => {
            const root = instanceRoot({ [theme]: "dark" });

            expect([role(root, "canvas"), role(root, "text"), role(root, "interaction")]).toEqual([
                "#1D1D1D",
                "#FFFFFF",
                "#6B8AFF",
            ]);
        },
    );

    it("raises the outlines for high contrast in both modes", () => {
        const light = instanceRoot({ "data-bpmn-theme": "light", "data-bpmn-contrast": "high" });
        const dark = instanceRoot({ "data-dmn-theme": "dark", "data-dmn-contrast": "high" });

        expect([role(light, "outline"), role(dark, "outline")]).toEqual(["#1D1D1D", "#FFFFFF"]);
    });

    it("sets the libraries' chrome in Geist and their code in Geist Mono", () => {
        const root = instanceRoot({ "data-bpmn-theme": "light" });
        root.innerHTML = '<div class="djs-parent"></div><div class="bio-properties-panel"></div>';
        const [canvas, panel] = [...root.children].map((child) => getComputedStyle(child));

        expect(canvas.getPropertyValue("--popup-font-family")).toMatch(/^\s*"Geist Variable"/);
        expect(panel.getPropertyValue("--font-family")).toMatch(/^\s*"Geist Variable"/);
        expect(panel.getPropertyValue("--font-family-monospace")).toMatch(
            /^\s*"Geist Mono Variable"/,
        );
    });

    it("keeps two instances on one page in their own modes", () => {
        const light = instanceRoot({ "data-bpmn-theme": "light" });
        const dark = instanceRoot({ "data-bpmn-theme": "dark" });
        dark.append(light);

        expect([role(light, "text"), role(dark, "text")]).toEqual(["#1D1D1D", "#FFFFFF"]);
    });
});
