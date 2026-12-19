// The decision table over the neutral roles: the package's sheets in its index order, a real dmn-js table.
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import sharedCss from "dmn-js/dist/assets/dmn-js-shared.css?raw";
import tableControlsCss from "dmn-js/dist/assets/dmn-js-decision-table-controls.css?raw";
import tableCss from "dmn-js/dist/assets/dmn-js-decision-table.css?raw";

import {
    contrastRatio,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
    WCAG_NON_TEXT_CONTRAST,
} from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";
import { createModeler } from "../index";
import { decisionXml } from "../diff/__fixtures__/diffXml";
import type { DmnModelerHandle } from "../modeler/port/publicApi";

type Mode = "light" | "dark";
type Contrast = "high" | undefined;

const TRANSPARENT = "rgba(0, 0, 0, 0)";
// A non-default expression language puts dmn-js's badge on a cell, a cell description its indicator.
const XML = decisionXml()
    .replace('<inputEntry id="R1_A">', '<inputEntry id="R1_A" expressionLanguage="javascript">')
    .replace('<inputEntry id="R2_A">', '<inputEntry id="R2_A"><description>Domestic</description>');
const IDE_COLOUR = "rgb(1, 2, 3)";

/** The colour variables a library block declares from the bpmn-io tokens. */
function colourVariablesOf(css: string, selectorStart: string): string[] {
    const start = css.indexOf(selectorStart);
    const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
    return [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)]
        .filter(([, , value]) => /--bio-|hsl/.test(value!))
        .map(([, name]) => name!);
}

const TABLE_VARIABLES = [
    ...colourVariablesOf(sharedCss, ".bio-theme-parent {"),
    ...colourVariablesOf(sharedCss, ".dmn-js-parent,"),
    ...colourVariablesOf(tableCss, ".dmn-decision-table-container {"),
    ...colourVariablesOf(tableControlsCss, ".dmn-decision-table-container {"),
];

const mounted: HTMLElement[] = [];
const modelers: DmnModelerHandle[] = [];

afterEach(() => {
    modelers.splice(0).forEach((modeler) => modeler.destroy());
    mounted.splice(0).forEach((node) => node.remove());
});

/** A modeler with a view open (the table by default); the container paints the page's ground, as a host does. */
async function openTable(
    theme: Mode,
    contrast?: Contrast,
    parent: HTMLElement = document.body,
    viewType: "decisionTable" | "literalExpression" = "decisionTable",
) {
    const container = document.createElement("div");
    container.style.cssText =
        "position: relative; width: 900px; height: 500px; background: var(--modeler-canvas);";
    const panelParent = document.createElement("div");
    parent.append(container, panelParent);
    mounted.push(container, panelParent);
    const modeler = await createModeler(container, {
        propertiesPanel: { parent: panelParent },
        theme,
        contrast: contrast ?? "normal",
    });
    modelers.push(modeler);
    await modeler.loadDiagram(XML);
    await modeler.openView(modeler.getViews().find((view) => view.type === viewType)!);
    const viewSelector =
        viewType === "decisionTable"
            ? ".tjs-table tbody td"
            : ".dmn-literal-expression-container .textarea";
    await expect.poll(() => container.querySelector(viewSelector)).toBeTruthy();
    return {
        container,
        table: container.querySelector<HTMLElement>(
            ".dmn-decision-table-container, .dmn-literal-expression-container",
        )!,
        style: (selector: string) => getComputedStyle(container.querySelector(selector)!),
        element: (selector: string) => container.querySelector<HTMLElement>(selector)!,
    };
}

function resolved(element: HTMLElement, value: string): string {
    const probe = document.createElement("i");
    probe.style.color = value;
    element.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

/** `colour` painted over `backdrop`, so a translucent fill is measured as it shows. */
function over(colour: string, backdrop: string): string {
    const context = document.createElement("canvas").getContext("2d")!;
    context.fillStyle = backdrop;
    context.fillRect(0, 0, 1, 1);
    context.fillStyle = colour;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return `rgb(${red}, ${green}, ${blue})`;
}

/** The colour behind `element`: the first painted background up its ancestors. */
function backdropOf(element: Element): string {
    for (let node: Element | null = element; node; node = node.parentElement) {
        const background = getComputedStyle(node).backgroundColor;
        if (background !== TRANSPARENT) return background;
    }
    return "rgb(255, 255, 255)";
}

const textOn = (element: HTMLElement) =>
    contrastRatio(getComputedStyle(element).color, backdropOf(element));

const EVERY_MODE: [Mode, Contrast][] = [
    ["light", undefined],
    ["dark", undefined],
    ["light", "high"],
    ["dark", "high"],
];
const DARK_MODES: [Mode, Contrast][] = [
    ["dark", undefined],
    ["dark", "high"],
];

describe("the neutral decision table", () => {
    // Outside an instance root the roles are unset, so each mapping falls back to the library's value.
    it("gives every bpmn-io token and table colour in a light instance its value without the roles", async () => {
        const { table } = await openTable("light");
        const library = document.createElement("div");
        library.className = "dmn-decision-table-container bio-theme-parent";
        document.body.append(library);
        mounted.push(library);

        expect(TABLE_VARIABLES.length).toBeGreaterThan(40);
        const differing = TABLE_VARIABLES.filter(
            (name) => resolved(table, `var(${name})`) !== resolved(library, `var(${name})`),
        );
        expect(differing).toEqual([]);
    });

    it.each(EVERY_MODE)(
        "keeps the table's text legible in %s (contrast %s)",
        async (theme, contrast) => {
            const { element } = await openTable(theme, contrast);

            for (const selector of [
                "tbody tr:nth-child(1) td.input-cell .cell-editor",
                "tbody tr:nth-child(2) td.input-cell .cell-editor",
                "tbody tr:nth-child(2) td.output-cell .cell-editor",
                "tbody td.rule-index",
                "thead .input-cell .clause",
                "thead .input-cell .input-variable",
                ".decision-table-name",
                ".hit-policy",
                ".hit-policy .dms-input",
            ]) {
                expect(textOn(element(selector)), selector).toBeGreaterThanOrEqual(
                    WCAG_AA_NORMAL_TEXT_CONTRAST,
                );
            }
        },
    );

    it.each(EVERY_MODE)(
        "keeps the context menu legible in %s (contrast %s)",
        async (theme, contrast) => {
            const { container, element } = await openTable(theme, contrast);
            const cell = element("tbody tr:nth-child(2) td.input-cell");
            cell.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
            await expect.poll(() => container.querySelector(".context-menu")).toBeTruthy();

            const entry = element(".context-menu .context-menu-group-entry");
            expect(textOn(entry)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
            entry.classList.add("focused");
            expect(textOn(entry)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
        },
    );

    it.each(EVERY_MODE)(
        "keeps the hit policy's options, invalid input and description mark legible in %s (contrast %s)",
        async (theme, contrast) => {
            const { container, table, element } = await openTable(theme, contrast);
            await userEvent.click(element(".hit-policy .dms-input"));
            await expect
                .poll(() => container.querySelector(".dms-select-options .option"))
                .toBeTruthy();

            expect(textOn(element(".dms-select-options .option"))).toBeGreaterThanOrEqual(
                WCAG_AA_NORMAL_TEXT_CONTRAST,
            );
            const surface = resolved(table, "var(--bio-surface)");
            for (const invalid of ["--input-invalid-color", "--hint-invalid-color"]) {
                expect(
                    contrastRatio(resolved(table, `var(${invalid})`), surface),
                    invalid,
                ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
            }
            const indicator = element(".description-indicator");
            expect(
                contrastRatio(getComputedStyle(indicator).borderBottomColor, backdropOf(indicator)),
            ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
        },
    );

    it.each(DARK_MODES)(
        "keeps the literal expression legible in %s (contrast %s)",
        async (theme, contrast) => {
            const { container, table, element } = await openTable(
                theme,
                contrast,
                document.body,
                "literalExpression",
            );

            for (const selector of [
                ".decision-name",
                ".textarea",
                ".literal-expression-properties",
            ]) {
                expect(textOn(element(selector)), selector).toBeGreaterThanOrEqual(
                    WCAG_AA_NORMAL_TEXT_CONTRAST,
                );
            }
            await userEvent.click(element(".textarea"));
            await expect.poll(() => container.querySelector(".textarea .cm-editor")).toBeTruthy();
            expect(getComputedStyle(element(".textarea .cm-editor")).color).toBe(
                resolved(table, "var(--modeler-text)"),
            );
        },
    );

    it("reads no IDE colour in dark", async () => {
        const names = [
            "--vscode-editor-foreground",
            "--vscode-editor-background",
            "--vscode-focusBorder",
        ];
        names.forEach((name) => document.documentElement.style.setProperty(name, IDE_COLOUR));
        try {
            const { table } = await openTable("dark");

            expect(
                TABLE_VARIABLES.filter((name) => resolved(table, `var(${name})`) === IDE_COLOUR),
            ).toEqual([]);
        } finally {
            names.forEach((name) => document.documentElement.style.removeProperty(name));
        }
    });

    // dmn-js's own light badge is white on a light blue tint; light keeps dmn-js's values.
    it.each(DARK_MODES)(
        "keeps the language badge and the add-column icon legible in %s (contrast %s)",
        async (theme, contrast) => {
            const { element, style } = await openTable(theme, contrast);
            const badge = element(".dmn-expression-language");
            const badgeGround = () =>
                over(getComputedStyle(badge).backgroundColor, backdropOf(badge.parentElement!));

            expect(
                contrastRatio(getComputedStyle(badge).color, badgeGround()),
            ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
            const icon = style(".add-input .action-icon");
            expect(contrastRatio(icon.color, icon.backgroundColor)).toBeGreaterThanOrEqual(
                WCAG_NON_TEXT_CONTRAST,
            );
            const table = element(".dmn-decision-table-container");
            const hover = resolved(table, "var(--dmn-expression-language-hover-background-color)");
            expect(
                contrastRatio(
                    getComputedStyle(badge).color,
                    over(hover, backdropOf(badge.parentElement!)),
                ),
            ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
        },
    );

    it.each(DARK_MODES)(
        "sets a FEEL cell's editor and its completion list legibly in %s (contrast %s)",
        async (theme, contrast) => {
            const { table, container, element } = await openTable(theme, contrast);
            const text = resolved(table, "var(--modeler-text)");
            await userEvent.click(element("tbody tr:nth-child(2) td.input-cell .feel-editor"));
            await expect
                .poll(() => container.querySelector("td.input-cell .cm-editor"))
                .toBeTruthy();
            const editor = element("td.input-cell .cm-editor");

            expect(getComputedStyle(editor).color).toBe(text);
            expect(getComputedStyle(editor).caretColor).toBe(text);

            await userEvent.keyboard("{End} or dat");
            await expect
                .poll(() => container.querySelector(".cm-tooltip-autocomplete"))
                .toBeTruthy();
            const option = element(".cm-tooltip-autocomplete li");
            expect(textOn(option)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
        },
    );

    it("sets the dark rule numbers in the text colour, whatever the page's colour", async () => {
        const { table, style } = await openTable("dark");

        expect(style("tbody td.rule-index").color).toBe(resolved(table, "var(--modeler-text)"));
    });

    it("keeps a light table inside a dark instance light", async () => {
        const darkRoot = document.createElement("div");
        darkRoot.setAttribute("data-dmn-theme", "dark");
        document.body.append(darkRoot);
        mounted.push(darkRoot);
        const nested = await openTable("light", undefined, darkRoot);
        const plain = await openTable("light");

        for (const name of TABLE_VARIABLES) {
            expect(resolved(nested.table, `var(${name})`), name).toBe(
                resolved(plain.table, `var(${name})`),
            );
        }
        expect(nested.style("tbody td.rule-index").color).toBe(
            plain.style("tbody td.rule-index").color,
        );
    });

    // The known limit: a FEEL token's syntax colour gives way under any dark ancestor.
    it("shows a nested light table's FEEL tokens in the editor's text colour", async () => {
        const darkRoot = document.createElement("div");
        darkRoot.setAttribute("data-dmn-theme", "dark");
        document.body.append(darkRoot);
        mounted.push(darkRoot);
        const tokenColours = async (pane: Awaited<ReturnType<typeof openTable>>) => {
            await userEvent.click(pane.element("tbody tr:nth-child(2) td.input-cell .feel-editor"));
            await expect
                .poll(() => pane.container.querySelector("td.input-cell .cm-line span"))
                .toBeTruthy();
            return {
                token: pane.style("td.input-cell .cm-line span").color,
                editor: pane.style("td.input-cell .cm-editor").color,
            };
        };
        const nested = await tokenColours(await openTable("light", undefined, darkRoot));
        const plain = await tokenColours(await openTable("light"));

        expect(plain.token).not.toBe(plain.editor);
        expect(nested.token).toBe(nested.editor);
    });
});
