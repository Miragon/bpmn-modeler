// The properties panel over the neutral roles: the in-bundle theme sheet and the element-id links,
// in Chromium.
import "./themes.css";
import "../../../../libs/element-ids/src/elementIds.css";

import panelSheet from "@bpmn-io/properties-panel/dist/assets/properties-panel.css?raw";
import { afterEach, describe, expect, it } from "vitest";

import {
    contrastRatio,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
    WCAG_NON_TEXT_CONTRAST,
} from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

const IDE_COLOUR = "rgb(1, 2, 3)";
const IDE_VARIABLES = [
    "--vscode-editor-foreground",
    "--vscode-input-background",
    "--vscode-input-foreground",
    "--vscode-descriptionForeground",
    "--vscode-textLink-foreground",
    "--vscode-focusBorder",
    "--vscode-sideBar-background",
];

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The custom properties a library rule of the panel's sheet declares. */
function libraryVariables(selector: string): string[] {
    const body = panelSheet.match(new RegExp(`\\n${escapeRegExp(selector)} \\{([^}]*)\\}`))![1];
    return [...body.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name);
}

const PANEL = `
    <div class="bio-properties-panel-container">
        <div class="bio-properties-panel bio-theme-parent">
            <div class="bio-properties-panel-header">
                <div class="bio-properties-panel-header-label">Check stock</div>
            </div>
            <div class="bio-properties-panel-group">
                <div class="bio-properties-panel-group-header open">
                    <span class="bio-properties-panel-group-header-title">General</span>
                </div>
                <div class="bio-properties-panel-entry">
                    <label class="bio-properties-panel-label">Name</label>
                    <input class="bio-properties-panel-input" type="text" value="Check stock" />
                    <div class="bio-properties-panel-description">Shown on the canvas.</div>
                    <div class="eid-id-actions">
                        <button class="eid-link" type="button">Use ID from name</button>
                    </div>
                </div>
                <div class="bio-properties-panel-entry has-error">
                    <div class="bio-properties-panel-error">Must be unique.</div>
                </div>
            </div>
        </div>
    </div>
    <div class="bio-properties-panel-popup bio-theme-parent">
        <input class="bio-properties-panel-input" type="text" value="=amount" />
    </div>`;

const mounted: HTMLElement[] = [];

afterEach(() => {
    mounted.splice(0).forEach((node) => node.remove());
    for (const name of IDE_VARIABLES) document.documentElement.style.removeProperty(name);
});

interface Panel {
    root: HTMLElement;
    panel: HTMLElement;
    popup: HTMLElement;
    part: (selector: string) => HTMLElement;
}

/** A panel and a FEEL popup as an instance renders them; without attributes it is outside any theme. */
function panelIn(attributes: Record<string, string>, parent: HTMLElement = document.body): Panel {
    const root = document.createElement("div");
    for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
    root.innerHTML = PANEL;
    parent.append(root);
    if (parent === document.body) mounted.push(root);
    return {
        root,
        panel: root.querySelector(".bio-properties-panel")!,
        popup: root.querySelector(".bio-properties-panel-popup")!,
        part: (selector) => root.querySelector<HTMLElement>(selector)!,
    };
}

/** The colour `value` resolves to on `element`. */
function resolved(element: HTMLElement, value: string): string {
    const probe = document.createElement("i");
    probe.style.color = value;
    element.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

const role = (element: HTMLElement, name: string) => resolved(element, `var(--modeler-${name})`);
const variable = (element: HTMLElement, name: string) => resolved(element, `var(${name})`);
const style = (element: HTMLElement) => getComputedStyle(element);

describe("the neutral properties panel", () => {
    it.each([
        ...libraryVariables(".bio-theme-parent").map((name) => [name, ".bio-properties-panel"]),
        ...libraryVariables(".bio-properties-panel").map((name) => [name, ".bio-properties-panel"]),
        ...libraryVariables(".bio-properties-panel-popup").map((name) => [
            name,
            ".bio-properties-panel-popup",
        ]),
    ])("draws %s in light exactly as bpmn-io does", (name, selector) => {
        const light = panelIn({ "data-bpmn-theme": "light" });
        const library = panelIn({});

        expect(variable(light.part(selector), name)).toBe(variable(library.part(selector), name));
    });

    it("draws the dark panel from the roles: a docked surface with raised fields", () => {
        const { root, panel, part } = panelIn({ "data-bpmn-theme": "dark" });

        expect(variable(panel, "--group-background-color")).toBe(role(root, "surface"));
        expect(style(part(".bio-properties-panel-input")).backgroundColor).toBe(
            role(root, "surface-raised"),
        );
        expect(style(part(".bio-properties-panel-header-label")).color).toBe(role(root, "text"));
        expect(style(part(".bio-properties-panel-container")).backgroundColor).toBe(
            role(root, "surface"),
        );
        expect(style(part(".eid-link")).color).toBe(role(root, "link"));
    });

    it("draws the dark FEEL popup on the raised surface", () => {
        const { root, popup } = panelIn({ "data-bpmn-theme": "dark" });

        expect(style(popup).backgroundColor).toBe(role(root, "surface-raised"));
        const field = style(popup.querySelector("input")!);
        expect(contrastRatio(field.color, field.backgroundColor)).toBeGreaterThanOrEqual(
            WCAG_AA_NORMAL_TEXT_CONTRAST,
        );
    });

    it("lets no IDE colour reach the dark panel", () => {
        for (const name of IDE_VARIABLES)
            document.documentElement.style.setProperty(name, IDE_COLOUR);
        const { part } = panelIn({ "data-bpmn-theme": "dark" });

        const painted = [
            ".bio-properties-panel",
            ".bio-properties-panel-header",
            ".bio-properties-panel-input",
            ".bio-properties-panel-description",
            ".eid-link",
            ".bio-properties-panel-error",
        ].flatMap((selector) => {
            const { color, backgroundColor, borderTopColor, outlineColor } = style(part(selector));
            return [color, backgroundColor, borderTopColor, outlineColor];
        });

        expect(painted).not.toContain(IDE_COLOUR);
    });

    it("keeps a light panel inside a dark root light", () => {
        const dark = panelIn({ "data-bpmn-theme": "dark" });
        const nested = panelIn({ "data-bpmn-theme": "light" }, dark.root);
        const library = panelIn({});

        for (const name of [
            "--input-background-color",
            "--input-border-color",
            "--group-background-color",
        ]) {
            expect(variable(nested.panel, name)).toBe(variable(library.panel, name));
        }
    });
});

describe.each([
    ["neutral dark", { "data-bpmn-theme": "dark" }],
    ["high contrast dark", { "data-bpmn-theme": "dark", "data-bpmn-contrast": "high" }],
    ["high contrast light", { "data-bpmn-theme": "light", "data-bpmn-contrast": "high" }],
])("the %s properties panel", (_, attributes) => {
    it("keeps its text legible on the panel and in its fields", () => {
        const { panel, part } = panelIn(attributes);
        const surface = variable(panel, "--group-background-color");
        const field = style(part(".bio-properties-panel-input"));

        for (const selector of [
            ".bio-properties-panel-label",
            ".bio-properties-panel-description",
            ".bio-properties-panel-error",
            ".eid-link",
        ]) {
            expect(
                contrastRatio(style(part(selector)).color, surface),
                selector,
            ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
        }
        expect(contrastRatio(field.color, field.backgroundColor)).toBeGreaterThanOrEqual(
            WCAG_AA_NORMAL_TEXT_CONTRAST,
        );
    });

    it("draws the checkbox's white tick legibly on its checked fill", () => {
        const { panel } = panelIn(attributes);

        expect(
            contrastRatio(
                "rgb(255, 255, 255)",
                variable(panel, "--checkbox-checked-background-color"),
            ),
        ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
    });

    it("draws the field edges, the focus outline and the add glyph apart from their ground", () => {
        const { panel } = panelIn(attributes);
        const surface = variable(panel, "--group-background-color");

        expect(
            contrastRatio(variable(panel, "--input-border-color"), surface),
        ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
        expect(
            contrastRatio(variable(panel, "--focus-outline-color"), surface),
        ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
        expect(
            contrastRatio(
                variable(panel, "--add-entry-hover-fill-color"),
                variable(panel, "--add-entry-hover-background-color"),
            ),
        ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
    });
});
