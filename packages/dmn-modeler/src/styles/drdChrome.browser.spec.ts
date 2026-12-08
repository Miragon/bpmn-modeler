// The DRD's palette, tooltip, context pad, popup menu and search pad over the neutral roles: the
// package's sheets with its modeler, in Chromium.
import "./diff.css";
import "./themes.css";

import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it } from "vitest";

import {
    contrastRatio,
    toSrgbChannels,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
    WCAG_NON_TEXT_CONTRAST,
} from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";
import { createModeler } from "../composition/createModeler";
import { decisionXml } from "../diff/__fixtures__/diffXml";
import type { DmnModelerHandle } from "../modeler/port/publicApi";

type Mode = "light" | "dark" | "high-contrast";

const MODES: readonly Mode[] = ["light", "dark", "high-contrast"];
const INSET = 12;
const WATERMARK_WIDTH = 53;
const ISLAND_ROW = 40;
const TARGET = 32;
const TOOLTIP_GAP = 8;
const IDE_COLOUR = "rgb(1, 2, 3)";
const PAGE_COLOUR = "rgb(200, 0, 0)";
/** diagram-js collapses the DRD palette's 8 entries below 8 × 46 + 50px. */
const ONE_COLUMN_HEIGHT = 600;
const TWO_COLUMN_HEIGHT = 380;

interface Services {
    get<T>(name: string): T;
}

const mounted: HTMLElement[] = [];
const modelers: DmnModelerHandle[] = [];

afterEach(async () => {
    // A hover left on an entry would render its tooltip into a destroyed canvas.
    await userEvent.unhover(document.body);
    modelers.splice(0).forEach((modeler) => modeler.destroy());
    mounted.splice(0).forEach((element) => element.remove());
    document.documentElement.removeAttribute("style");
});

async function mountDrd(
    mode: Mode,
    height = ONE_COLUMN_HEIGHT,
): Promise<{ root: HTMLElement; drd: Services }> {
    const root = document.createElement("div");
    root.style.cssText = `position: relative; width: 900px; height: ${height}px; color: ${PAGE_COLOUR}`;
    const panelParent = document.createElement("div");
    document.body.append(root, panelParent);
    mounted.push(root, panelParent);
    const modeler = await createModeler(root, {
        propertiesPanel: { parent: panelParent },
        theme: mode === "light" ? "light" : "dark",
        contrast: mode === "high-contrast" ? "high" : "normal",
    });
    modelers.push(modeler);
    await modeler.loadDiagram(decisionXml());
    const dmnJs = (modeler as unknown as { modeler: { getActiveViewer(): Services } }).modeler;
    return { root, drd: dmnJs.getActiveViewer() };
}

function query<T extends Element = HTMLElement>(root: Element, selector: string): T {
    const element = root.querySelector<T>(selector);
    if (!element) {
        throw new Error(`no ${selector}`);
    }
    return element;
}

function role(root: HTMLElement, name: string): string {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    query(root, ".djs-container").append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

function offset(element: Element, container: Element): { left: number; top: number } {
    const box = element.getBoundingClientRect();
    const frame = container.getBoundingClientRect();
    return { left: box.left - frame.left, top: box.top - frame.top };
}

const srgb = (colour: string) => toSrgbChannels(colour);
const canvas = (root: HTMLElement) => query(root, ".dmn-drd-container .djs-container");
const palette = (root: HTMLElement) => query(root, ".dmn-drd-container .djs-palette");
const entry = (root: HTMLElement, action: string) =>
    query(root, `.djs-palette .entry[data-action="${action}"]`);

describe("the DRD palette", () => {
    it("is an island 12px from the canvas's top and left edge with 32px entries", async () => {
        const { root } = await mountDrd("light");

        expect(palette(root).classList).not.toContain("two-column");
        expect(offset(palette(root), canvas(root))).toEqual({ left: INSET, top: INSET });
        expect(palette(root).getBoundingClientRect().width).toBe(ISLAND_ROW);
        expect(entry(root, "hand-tool").getBoundingClientRect()).toMatchObject({
            width: TARGET,
            height: TARGET,
        });
    });

    it("grows a second column when diagram-js collapses it", async () => {
        const { root } = await mountDrd("light", TWO_COLUMN_HEIGHT);

        expect(palette(root).classList).toContain("two-column");
        expect(palette(root).getBoundingClientRect().width).toBe(ISLAND_ROW + TARGET + 2);
    });

    it.each(["light", "dark"] as const)(
        "is opaque and sharp on the raised surface in neutral %s",
        async (mode) => {
            const { root } = await mountDrd(mode);
            const style = getComputedStyle(palette(root));

            expect(srgb(style.backgroundColor)).toEqual(
                srgb(role(root, "--modeler-surface-raised")),
            );
            expect(style.backdropFilter).toBe("none");
            expect(style.borderTopColor).toBe(role(root, "--modeler-line"));
        },
    );

    it("lets the canvas through as much as the theme's chrome opacity says", async () => {
        const { root } = await mountDrd("light");
        root.style.setProperty("--modeler-chrome-opacity", "84%");

        expect(getComputedStyle(palette(root)).backgroundColor).toMatch(/0\.84\)$/);
    });

    it("draws its edge in the text colour under high contrast", async () => {
        const { root } = await mountDrd("high-contrast");

        expect(getComputedStyle(palette(root)).borderTopColor).toBe(role(root, "--modeler-text"));
    });

    it.each(MODES)(
        "draws resting glyphs in the text colour and hovered and active ones in the interaction colour in %s",
        async (mode) => {
            const { root, drd } = await mountDrd(mode);
            const text = role(root, "--modeler-text");
            const interaction = role(root, "--modeler-interaction");

            expect(getComputedStyle(entry(root, "create.input-data")).color).toBe(text);

            await userEvent.hover(entry(root, "create.decision"));
            expect(getComputedStyle(entry(root, "create.decision")).color).toBe(interaction);

            drd.get<{ trigger(action: string): void }>("editorActions").trigger("handTool");
            expect(entry(root, "hand-tool").classList).toContain("highlighted-entry");
            expect(getComputedStyle(entry(root, "hand-tool")).color).toBe(interaction);
        },
    );

    it("rings a focused entry inside itself, wider in high contrast", async () => {
        const { root } = await mountDrd("light");
        const lasso = entry(root, "lasso-tool");
        lasso.tabIndex = 0;
        const before = Object.assign(document.createElement("button"), { id: "before" });
        palette(root).before(before);
        before.focus();

        await userEvent.tab();
        expect(document.activeElement).toBe(lasso);
        expect(getComputedStyle(lasso)).toMatchObject({
            outlineWidth: "2px",
            outlineOffset: "-2px",
        });

        root.setAttribute("data-dmn-contrast", "high");
        expect(getComputedStyle(lasso)).toMatchObject({
            outlineWidth: "3px",
            outlineOffset: "-3px",
        });
    });

    it("places the definitions box one inset right of the palette, at its top", async () => {
        const { root } = await mountDrd("light");
        const definitions = query(root, ".dmn-definitions");

        expect(offset(definitions, canvas(root))).toEqual({
            left: 2 * INSET + ISLAND_ROW,
            top: INSET,
        });
    });

    it("moves the definitions box right of a two-column palette", async () => {
        const { root } = await mountDrd("light", TWO_COLUMN_HEIGHT);

        expect(offset(query(root, ".dmn-definitions"), canvas(root)).left).toBe(
            2 * INSET + ISLAND_ROW + TARGET + 2,
        );
    });
});

describe("the DRD palette tooltip", () => {
    async function hoverHandTool(mode: Mode): Promise<{ root: HTMLElement; tooltip: HTMLElement }> {
        const { root } = await mountDrd(mode);
        await userEvent.hover(entry(root, "hand-tool"));
        await expect.poll(() => root.querySelector(".djs-hover-tooltip")).not.toBeNull();
        return { root, tooltip: query(root, ".djs-hover-tooltip") };
    }

    // dmn-js sets every element in the DRD border-box, so the shared rule sizes it for that box.
    it("stands 8px right of the island, one 18px line tall inside its padding", async () => {
        const { root, tooltip } = await hoverHandTool("light");
        const style = getComputedStyle(tooltip);

        expect(
            tooltip.getBoundingClientRect().left - palette(root).getBoundingClientRect().right,
        ).toBeCloseTo(TOOLTIP_GAP, 0);
        expect(style).toMatchObject({
            boxSizing: "border-box",
            paddingTop: "4px",
            paddingLeft: "8px",
            lineHeight: "18px",
            borderTopLeftRadius: "2px",
        });
        expect(tooltip.getBoundingClientRect().height).toBe(1 + 4 + 18 + 4 + 1);
    });

    it.each(MODES)("keeps its label readable in %s", async (mode) => {
        const { tooltip } = await hoverHandTool(mode);
        const style = getComputedStyle(tooltip);

        expect(contrastRatio(style.color, style.backgroundColor)).toBeGreaterThanOrEqual(
            WCAG_AA_NORMAL_TEXT_CONTRAST,
        );
    });
});

describe("the DRD context pad and replace menu", () => {
    async function selectDecision(mode: Mode) {
        const mountedDrd = await mountDrd(mode);
        const { drd } = mountedDrd;
        const decision = drd.get<{ get(id: string): unknown }>("elementRegistry").get("Decision_1");
        drd.get<{ select(element: unknown): void }>("selection").select(decision);
        return mountedDrd;
    }

    it.each(MODES)(
        "keeps dmn-js's pad on the raised surface, its icons in the text colour, in %s",
        async (mode) => {
            const { root } = await selectDecision(mode);
            const padEntry = query(root, ".djs-context-pad.open .entry");

            expect(getComputedStyle(padEntry).backgroundColor).toBe(
                role(root, "--modeler-surface-raised"),
            );
            expect(getComputedStyle(padEntry).color).toBe(role(root, "--modeler-text"));

            await userEvent.hover(padEntry);
            expect(getComputedStyle(padEntry).backgroundColor).toBe(role(root, "--modeler-hover"));
        },
    );

    it.each(MODES)("opens the replace menu on the raised surface in %s", async (mode) => {
        const { root } = await selectDecision(mode);
        query(root, '.djs-context-pad.open .entry[data-action="replace"]').click();
        const popup = query(document.body, ".djs-popup");

        expect(srgb(getComputedStyle(popup).backgroundColor)).toEqual(
            srgb(role(root, "--modeler-surface-raised")),
        );
        expect(getComputedStyle(query(popup, ".entry")).color).toBe(role(root, "--modeler-text"));
        expect(getComputedStyle(popup).borderTopLeftRadius).toBe("3px");
    });
});

describe("the DRD search pad", () => {
    async function openSearch(mode: Mode) {
        const mountedDrd = await mountDrd(mode);
        mountedDrd.drd.get<{ toggle(): void }>("searchPad").toggle();
        const input = query<HTMLInputElement>(mountedDrd.root, ".djs-search-input input");
        await userEvent.type(input, "c");
        await expect.poll(() => mountedDrd.root.querySelector(".djs-search-result")).not.toBeNull();
        return { ...mountedDrd, input };
    }

    it("rounds and clips its frame", async () => {
        const { root } = await openSearch("light");
        const style = getComputedStyle(query(root, ".djs-search-container"));

        expect(style).toMatchObject({
            boxSizing: "border-box",
            borderTopLeftRadius: "3px",
            overflow: "hidden",
        });
    });

    it.each(MODES)("keeps its focused field, icon and results readable in %s", async (mode) => {
        const { root, input } = await openSearch(mode);
        input.focus();
        const field = getComputedStyle(input).backgroundColor;

        expect(contrastRatio(getComputedStyle(input).color, field)).toBeGreaterThanOrEqual(
            WCAG_AA_NORMAL_TEXT_CONTRAST,
        );
        expect(
            contrastRatio(getComputedStyle(query(root, ".djs-search-icon path")).fill, field),
        ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);

        const result = query(root, ".djs-search-result");
        result.classList.add("djs-search-result-selected");
        const row = getComputedStyle(result).backgroundColor;
        for (const text of result.querySelectorAll(
            ".djs-search-result-primary, .djs-search-result-secondary",
        )) {
            expect(contrastRatio(getComputedStyle(text).color, row)).toBeGreaterThanOrEqual(
                WCAG_AA_NORMAL_TEXT_CONTRAST,
            );
        }
    });
});

/** The colours the DRD's chrome paints: palette, tooltip, pad, replace menu and search pad. */
async function chromeColours(root: HTMLElement, drd: Services): Promise<Record<string, string>> {
    const colours = (selector: string, scope: Element = root) => {
        const style = getComputedStyle(query(scope, selector));
        return [style.color, style.backgroundColor, style.borderTopColor];
    };

    await userEvent.hover(entry(root, "hand-tool"));
    await expect.poll(() => root.querySelector(".djs-hover-tooltip")).not.toBeNull();
    const tooltip = colours(".djs-hover-tooltip");
    await userEvent.unhover(document.body);

    const decision = drd.get<{ get(id: string): unknown }>("elementRegistry").get("Decision_1");
    drd.get<{ select(element: unknown): void }>("selection").select(decision);
    const pad = colours(".djs-context-pad.open .entry");
    query(root, '.djs-context-pad.open .entry[data-action="replace"]').click();
    const popup = colours(".djs-popup", document.body);
    const popupEntry = colours(".djs-popup .entry", document.body);
    drd.get<{ close(): void }>("popupMenu").close();

    const searchPad = drd.get<{ toggle(): void }>("searchPad");
    searchPad.toggle();
    const input = query<HTMLInputElement>(root, ".djs-search-input input");
    input.focus();
    const search = [...colours(".djs-search-container"), ...colours(".djs-search-input input")];
    searchPad.toggle();

    return Object.fromEntries(
        Object.entries({
            palette: colours(".djs-palette"),
            paletteEntry: colours('.djs-palette .entry[data-action="create.decision"]'),
            tooltip,
            pad,
            popup,
            popupEntry,
            search,
        }).map(([part, values]) => [part, values.join(" | ")]),
    );
}

interface ZoomCanvas {
    zoom(): number;
    zoom(level: number, center: "auto"): number;
    focus(): void;
}

describe("the DRD's view island", () => {
    const island = (root: HTMLElement) => query(root, ".view-island");
    const button = (root: HTMLElement, name: string) =>
        query<HTMLButtonElement>(island(root), `.${name}`);

    it("sits 12px from the canvas's bottom, left of the watermark, with zoom and fit, and no minimap", async () => {
        const { root } = await mountDrd("light");
        const canvas = query(root, ".djs-container").getBoundingClientRect();
        const bounds = island(root).getBoundingClientRect();

        expect(canvas.right - bounds.right).toBe(INSET + WATERMARK_WIDTH + 12);
        expect(canvas.bottom - bounds.bottom).toBe(INSET);
        expect(bounds.height).toBe(ISLAND_ROW);
        expect(island(root).querySelector("[aria-expanded]")).toBeNull();
        expect(button(root, "zoom-in")).toHaveAccessibleName("Zoom in");
    });

    it("zooms by its buttons and its keys, once per press", async () => {
        const { root, drd } = await mountDrd("light");
        const canvas = drd.get<ZoomCanvas>("canvas");
        canvas.zoom(1, "auto");

        await userEvent.click(button(root, "zoom-in"));
        expect(canvas.zoom()).toBe(1.35);
        canvas.focus();
        const command = /mac/i.test(navigator.platform) ? "Meta" : "Control";
        await userEvent.keyboard(`{${command}>}-{/${command}}`);
        expect(canvas.zoom()).toBe(1);
        expect(button(root, "fit-viewport-button").hasAttribute("data-canvas-focused")).toBe(true);
    });

    it("keeps the bpmn.io watermark fully visible in the corner, beside it", async () => {
        const { root } = await mountDrd("dark");
        const watermark = query(
            root,
            ".dmn-drd-container > .bjs-powered-by",
        ).getBoundingClientRect();
        const bounds = island(root).getBoundingClientRect();

        expect(watermark.left).toBeGreaterThanOrEqual(bounds.right + 8);
        expect(watermark.top).toBeGreaterThanOrEqual(bounds.top);
        expect(watermark.bottom).toBeLessThanOrEqual(bounds.bottom);
    });
});

describe("the DRD's chrome and the IDE", () => {
    it("lets no IDE colour reach the palette, pad, popup menu or search pad", async () => {
        document.documentElement.style.setProperty("--vscode-editor-background", IDE_COLOUR);
        document.documentElement.style.setProperty("--vscode-editor-foreground", IDE_COLOUR);
        document.documentElement.style.setProperty("--vscode-input-background", IDE_COLOUR);
        const { root, drd } = await mountDrd("dark");
        const colours = await chromeColours(root, drd);

        expect(Object.entries(colours).filter(([, values]) => values.includes(IDE_COLOUR))).toEqual(
            [],
        );
    });
});

describe("two DRDs on one page", () => {
    it("keeps a light DRD inside a dark root as it is alone", async () => {
        const { root, drd } = await mountDrd("light");
        const alone = await chromeColours(root, drd);
        const dark = document.createElement("div");
        dark.setAttribute("data-dmn-theme", "dark");
        document.body.append(dark);
        mounted.push(dark);
        dark.append(root);

        expect(await chromeColours(root, drd)).toEqual(alone);
        expect(srgb(getComputedStyle(palette(root)).backgroundColor)).toEqual(
            srgb("rgb(255, 255, 255)"),
        );
    });
});
