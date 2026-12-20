// The decision simulation in the bottom-left island: the package's sheets with its modeler and
// @emaarco/dmn-js-simulation, on the prototype's shipping decision, in Chromium.
import "./styles/themes.css";

import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it } from "vitest";

import {
    contrastRatio,
    toSrgbChannels,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
    WCAG_NON_TEXT_CONTRAST,
} from "../../../libs/modeler-browser/src/theme/__fixtures__/contrast";
import { createModeler } from "./composition/createModeler";
import type { DmnModelerHandle, DmnModelerOptions } from "./modeler/port/publicApi";
import { SHIPPING_XML } from "./simulation/__fixtures__/shippingXml";

type Mode = "light" | "dark" | "high-contrast" | "high-contrast-light";

const MODES: readonly Mode[] = ["light", "dark", "high-contrast", "high-contrast-light"];
const INSET = 12;
const ISLAND_ROW = 40;
// The library evaluates once typing pauses.
const EVALUATED = { timeout: 3000 };
const WITHOUT_INPUT_DATA = SHIPPING_XML.replace(/<inputData [^>]*\/>/g, "")
    .replace(/<informationRequirement [\s\S]*?<\/informationRequirement>/g, "")
    .replace(/<dmndi:DMNShape id="Shape_(Country|Weight|Express)"[\s\S]*?<\/dmndi:DMNShape>/g, "")
    .replace(/<dmndi:DMNEdge [\s\S]*?<\/dmndi:DMNEdge>/g, "");

interface Services {
    get<T>(name: string): T;
}

const mounted: HTMLElement[] = [];
const modelers: DmnModelerHandle[] = [];

afterEach(async () => {
    await userEvent.unhover(document.body);
    modelers.splice(0).forEach((modeler) => modeler.destroy());
    mounted.splice(0).forEach((element) => element.remove());
    document.documentElement.removeAttribute("style");
});

async function mount(
    mode: Mode = "light",
    {
        width = 1000,
        height = 600,
        xml = SHIPPING_XML,
        keyboard,
    }: {
        width?: number;
        height?: number;
        xml?: string;
        keyboard?: DmnModelerOptions["keyboard"];
    } = {},
): Promise<{ root: HTMLElement; modeler: DmnModelerHandle }> {
    const root = document.createElement("div");
    root.style.cssText = `width: ${width}px; height: ${height}px`;
    const panel = document.createElement("div");
    document.body.append(root, panel);
    mounted.push(root, panel);
    const modeler = await createModeler(root, {
        propertiesPanel: { parent: panel },
        theme: mode === "light" || mode === "high-contrast-light" ? "light" : "dark",
        contrast: mode.startsWith("high-contrast") ? "high" : "normal",
        keyboard,
    });
    modelers.push(modeler);
    await modeler.loadDiagram(xml);
    return { root, modeler };
}

function viewer(modeler: DmnModelerHandle): Services {
    return (
        modeler as unknown as { modeler: { getActiveViewer(): Services } }
    ).modeler.getActiveViewer();
}

async function openTable(modeler: DmnModelerHandle): Promise<void> {
    await modeler.openView(modeler.getViews().find(({ type }) => type === "decisionTable")!);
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
    query(root, ".modeler-canvas-corner").append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

const corner = (root: HTMLElement) => query(root, ":scope > .modeler-canvas-corner");
const island = (root: HTMLElement) => query(root, ".simulate-island");
const simulate = (root: HTMLElement) => query<HTMLButtonElement>(root, ".modeler-simulate");
const bar = (root: HTMLElement) => query(root, ".dmn-simulation-bar");
const shown = (element: Element) => getComputedStyle(element).display !== "none";
const visibleLabel = (root: HTMLElement) =>
    [...simulate(root).querySelectorAll(".simulate-start, .simulate-stop")]
        .filter(shown)
        .map((part) => part.textContent)
        .join("");

async function start(root: HTMLElement): Promise<void> {
    await userEvent.click(simulate(root));
    await expect.poll(() => root.querySelector(".dmn-sim--hosted")).not.toBeNull();
}

async function chooseCountry(root: HTMLElement, value: string): Promise<void> {
    await userEvent.selectOptions(query<HTMLSelectElement>(bar(root), "select"), value);
}

describe("the simulation", () => {
    it("is off until Simulate is clicked, in the DRD and in the table", async () => {
        const { root, modeler } = await mount();

        expect(visibleLabel(root)).toBe("Simulate");
        expect(simulate(root).getAttribute("aria-pressed")).toBe("false");
        expect(
            root.querySelector(".dmn-sim, .dmn-sim-decision-requirements-diagram-panel"),
        ).toBeNull();
        expect(root.querySelector(".dmn-sim-badge")).toBeNull();
        expect(shown(query(root, ".modeler-island-separator"))).toBe(false);

        await openTable(modeler);
        expect(root.querySelector(".dmn-sim")).toBeNull();
        expect(shown(island(root))).toBe(true);
    });

    it("sits 12px from the bottom and left edges of the view", async () => {
        const { root } = await mount();
        const frame = root.getBoundingClientRect();
        const box = corner(root).getBoundingClientRect();

        expect([box.left - frame.left, frame.bottom - box.bottom]).toEqual([INSET, INSET]);
    });
});

describe("the simulation in the decision table", () => {
    it("grows out of Simulate as one row, evaluates on input and marks the hit", async () => {
        const { root, modeler } = await openedTable();

        await start(root);
        await chooseCountry(root, "AT");
        await userEvent.type(query(bar(root), 'input[type="number"]'), "3");
        await userEvent.type(query(bar(root), 'input[placeholder="boolean"]'), "false");

        expect(visibleLabel(root)).toBe("Stop");
        expect(query(island(root), ".dmn-sim--hosted").classList).toContain("dmn-sim--inline");
        expect(getComputedStyle(query(bar(root), ".dmn-sim-inputs"))).toMatchObject({
            rowGap: "4px",
            columnGap: "12px",
        });
        expect(root.querySelector(".dmn-sim-run")).toBeNull();
        await expect.poll(() => bar(root).textContent, EVALUATED).toMatch(/DPD/);
        expect(query(bar(root), ".dmn-sim-rule").textContent).toMatch(/4/);
        expect(root.querySelector("tbody tr.dmn-sim-match")).not.toBeNull();
        expect(modeler.getActiveView()?.type).toBe("decisionTable");

        await userEvent.click(query(bar(root), ".dmn-sim-reset"));
        await expect.poll(() => bar(root).textContent, EVALUATED).not.toMatch(/DPD/);
    });

    it("names Reset, drawn as an icon, by its text", async () => {
        const { root } = await openedTable();
        await start(root);
        const reset = query(bar(root), ".dmn-sim-reset");

        expect(reset.textContent).toBe("Reset");
        expect(reset.getBoundingClientRect()).toMatchObject({ width: 32, height: 32 });
        expect(getComputedStyle(reset, "::before").maskImage).toMatch(
            /^url\("data:image\/svg\+xml/,
        );
    });

    it("wraps inside its island on a narrow view and keeps clear of the edge", async () => {
        const { root } = await openedTable(500);
        await start(root);
        const frame = root.getBoundingClientRect();

        expect(island(root).getBoundingClientRect().height).toBeGreaterThan(ISLAND_ROW);
        expect(island(root).getBoundingClientRect().right).toBeLessThanOrEqual(frame.right - INSET);
    });

    it("leaves dmn-js's bpmn.io logo free at the bottom right", async () => {
        const { root } = await openedTable();
        await start(root);
        await chooseCountry(root, "AT");
        await userEvent.type(query(bar(root), 'input[type="number"]'), "3");
        await userEvent.type(query(bar(root), 'input[placeholder="boolean"]'), "false");
        await expect.poll(() => bar(root).textContent, EVALUATED).toMatch(/DPD/);

        expect(corner(root).getBoundingClientRect().right).toBeLessThanOrEqual(
            query(root, ".bjs-powered-by").getBoundingClientRect().left - 8,
        );
    });

    it.each([1000, 480])(
        "lets the last rule scroll clear of the island, %ipx wide",
        async (width) => {
            const { root } = await openedTable(width, 420);
            await start(root);
            await chooseCountry(root, "AT");
            const scroller = [root, ...root.querySelectorAll<HTMLElement>("*")].find(
                (element) =>
                    element.scrollHeight > element.clientHeight &&
                    getComputedStyle(element).overflowY !== "visible",
            )!;
            await expect
                .poll(() => {
                    scroller.scrollTop = scroller.scrollHeight;
                    const lastRow = query(root, "tbody tr:last-child").getBoundingClientRect();
                    return lastRow.bottom <= island(root).getBoundingClientRect().top;
                })
                .toBe(true);
        },
    );

    it("opens the table's context menu over the island", async () => {
        const { root } = await openedTable();
        const lastCell = [...root.querySelectorAll<HTMLElement>("tbody tr:last-child td")].at(-1)!;

        lastCell.dispatchEvent(
            new MouseEvent("contextmenu", { bubbles: true, clientX: 30, clientY: 560 }),
        );
        await expect.poll(() => root.querySelector(".context-menu")).not.toBeNull();
        const menu = query(root, ".context-menu").getBoundingClientRect();
        const below = island(root).getBoundingClientRect();
        const overlap = {
            x: (Math.max(menu.left, below.left) + Math.min(menu.right, below.right)) / 2,
            y: (Math.max(menu.top, below.top) + Math.min(menu.bottom, below.bottom)) / 2,
        };
        const atMenu = document.elementFromPoint(overlap.x, overlap.y);

        expect(menu.bottom).toBeGreaterThan(below.top);
        expect(query(root, ".context-menu").contains(atMenu)).toBe(true);
        // table-js keeps the open menu's key listener on the document past a destroy.
        await userEvent.keyboard("{Escape}");
    });

    it("announces no T and keeps the keyboard on Simulate after a pointer click", async () => {
        const { root } = await openedTable();

        expect(simulate(root).hasAttribute("aria-keyshortcuts")).toBe(false);
        await userEvent.click(simulate(root));
        expect(document.activeElement).toBe(simulate(root));
    });

    it("takes the keyboard into the row when turned on from it, and back on Escape", async () => {
        const { root } = await openedTable();
        simulate(root).focus();

        await userEvent.keyboard("{Enter}");
        await expect.poll(() => bar(root).contains(document.activeElement)).toBe(true);
        expect(document.activeElement?.matches(".dmn-sim-input")).toBe(true);

        expect(document.activeElement?.tagName).toBe("SELECT");
        await userEvent.keyboard("{Escape}");
        expect(simulate(root).getAttribute("aria-pressed")).toBe("false");
        expect(document.activeElement).toBe(simulate(root));
    });

    async function openedTable(width = 1000, height = 600) {
        const mountedTable = await mount("light", { width, height });
        await openTable(mountedTable.modeler);
        return mountedTable;
    }
});

describe("the simulation in the DRD", () => {
    it("fires the decision as the inputs are typed, with a badge, until Stop", async () => {
        const { root } = await mount();
        await start(root);
        const [country, weight, express] = bar(root).querySelectorAll<HTMLInputElement>("input");
        expect(
            getComputedStyle(query(bar(root), ".dmn-sim-decision-requirements-diagram-fields")),
        ).toMatchObject({ rowGap: "4px", columnGap: "12px" });

        await userEvent.type(country, "DE");
        await userEvent.type(weight, "3");
        await userEvent.type(express, "false");

        await expect
            .poll(() => root.querySelector(".dmn-sim-badge")?.textContent?.trim(), EVALUATED)
            .toBeTruthy();
        expect(root.querySelector(".djs-element.dmn-sim-fired")).not.toBeNull();

        await userEvent.click(simulate(root));
        expect(bar(root).children).toHaveLength(0);
        expect(root.querySelector(".dmn-sim-badge, .djs-element.dmn-sim-fired")).toBeNull();

        await start(root);
        expect(bar(root).querySelector<HTMLInputElement>("input")?.value).toBe("DE");
    });

    it.each([900, 640])(
        "keeps the island clear of the view island and the logo at the right, %ipx wide",
        async (width) => {
            const { root } = await mount("light", { width });
            await start(root);
            const [country, weight, express] =
                bar(root).querySelectorAll<HTMLInputElement>("input");
            await userEvent.type(country, "DE");
            await userEvent.type(weight, "3");
            await userEvent.type(express, "false");
            const rightNeighbours = [
                query(root, '.modeler-canvas-corner[data-corner="bottom-right"]'),
                query(root, ".bjs-powered-by"),
            ].map((element) => element.getBoundingClientRect());
            const island = corner(root).getBoundingClientRect();

            for (const neighbour of rightNeighbours) {
                const besideIt = island.right <= neighbour.left - 8;
                const aboveIt = island.bottom <= neighbour.top;
                expect(besideIt || aboveIt).toBe(true);
            }
        },
    );

    it("makes room for a view island a host widens with a tool of its own", async () => {
        const { root } = await mount("light", { width: 900 });
        await start(root);
        for (const input of bar(root).querySelectorAll<HTMLInputElement>("input")) {
            await userEvent.type(input, "a longer value");
        }
        const viewIsland = query(root, ".view-island");
        const tool = Object.assign(document.createElement("button"), {
            className: "modeler-island-button",
        });
        tool.style.width = "160px";
        viewIsland.append(tool);

        await expect
            .poll(
                () =>
                    corner(root).getBoundingClientRect().right <=
                    viewIsland.getBoundingClientRect().left - 8,
            )
            .toBe(true);
    });

    it("hands the keyboard to the canvas after a pointer click", async () => {
        const { root, modeler } = await mount();

        await userEvent.click(simulate(root));

        expect(modeler.isCanvasFocused()).toBe(true);
    });

    it("starts and stops on T on the canvas", async () => {
        const { root, modeler } = await mount();
        modeler.focusCanvas();

        await userEvent.keyboard("t");
        expect(simulate(root).getAttribute("aria-pressed")).toBe("true");
        await userEvent.keyboard("t");
        expect(simulate(root).getAttribute("aria-pressed")).toBe("false");
        expect(simulate(root).getAttribute("aria-keyshortcuts")).toBe("T");
    });

    it("leaves T alone where the host binds no keyboard", async () => {
        const { root, modeler } = await mount("light", { keyboard: { bind: false } });
        modeler.focusCanvas();

        await userEvent.keyboard("t");

        expect(simulate(root).getAttribute("aria-pressed")).toBe("false");
        expect(simulate(root).hasAttribute("aria-keyshortcuts")).toBe(false);
    });

    it("hides Simulate while the DRD has no input data, and follows an edit", async () => {
        const { root, modeler } = await mount("light", { xml: WITHOUT_INPUT_DATA });
        expect(shown(island(root))).toBe(false);

        const services = viewer(modeler);
        const modeling = services.get<{
            createShape(
                shape: unknown,
                position: { x: number; y: number },
                parent: unknown,
            ): unknown;
            removeShape(shape: unknown): void;
        }>("modeling");
        const input = modeling.createShape(
            services.get<{ createShape(attrs: object): unknown }>("elementFactory").createShape({
                type: "dmn:InputData",
            }),
            { x: 100, y: 400 },
            services.get<{ getRootElement(): unknown }>("canvas").getRootElement(),
        );
        await expect.poll(() => shown(island(root))).toBe(true);

        modeling.removeShape(input);
        await expect.poll(() => shown(island(root))).toBe(false);
    });

    it("exports the same diagram while it runs, without its badges", async () => {
        const { root, modeler } = await mount();
        const svg = async () =>
            (
                await (
                    modeler as unknown as {
                        modeler: { getActiveViewer(): { saveSVG(): Promise<{ svg: string }> } };
                    }
                ).modeler
                    .getActiveViewer()
                    .saveSVG()
            ).svg;
        const off = await svg();
        await start(root);
        await userEvent.type(bar(root).querySelector("input")!, "DE");
        await expect.poll(() => root.querySelector(".dmn-sim-badge"), EVALUATED).not.toBeNull();
        const on = await svg();

        expect(on).not.toMatch(/dmn-sim-badge/);
        expect(on.replace(/ ?dmn-sim-fired/g, "")).toBe(off);
    });
});

describe("the simulation across a re-import", () => {
    // The library renders its row again for the new file; the island stays and hands the keyboard back.
    it("keeps Simulate and the keyboard in the row while the file is read again", async () => {
        const { root, modeler } = await mount();
        await openTable(modeler);
        await start(root);
        query<HTMLInputElement>(bar(root), 'input[type="number"]').focus();
        let hidden = false;
        const watch = new MutationObserver(() => {
            hidden ||= island(root).hidden === true;
        });
        watch.observe(root, { attributes: true, subtree: true });

        await modeler.loadDiagram(SHIPPING_XML.replace("Parcel within Germany", "Parcel at home"));
        watch.disconnect();

        expect(hidden).toBe(false);
        expect(simulate(root).getAttribute("aria-pressed")).toBe("true");
        await expect
            .poll(() => document.activeElement?.matches('.dmn-simulation-bar input[type="number"]'))
            .toBe(true);
    });
});

describe("the simulation across views", () => {
    it("stays on from the DRD into the table and back, each with its own row", async () => {
        const { root, modeler } = await mount();
        await start(root);
        expect(
            bar(root).querySelector(".dmn-sim-decision-requirements-diagram-panel"),
        ).not.toBeNull();

        await openTable(modeler);
        await expect.poll(() => bar(root).querySelector(".dmn-sim")).not.toBeNull();
        expect(simulate(root).getAttribute("aria-pressed")).toBe("true");
        expect(corner(root).dataset.view).toBe("decisionTable");

        await modeler.openView(modeler.getViews().find(({ type }) => type === "drd")!);
        await expect
            .poll(() => bar(root).querySelector(".dmn-sim-decision-requirements-diagram-panel"))
            .not.toBeNull();
    });
});

describe("the simulation's colours", () => {
    it.each(MODES)("keeps the row readable on its island in %s", async (mode) => {
        const { root, modeler } = await mount(mode);
        await openTable(modeler);
        await start(root);
        const surface = getComputedStyle(island(root)).backgroundColor;
        const input = query(bar(root), ".dmn-sim-input");

        for (const text of bar(root).querySelectorAll(
            ".dmn-sim-field-label, .dmn-sim-output, .dmn-sim-rule",
        )) {
            expect(contrastRatio(getComputedStyle(text).color, surface)).toBeGreaterThanOrEqual(
                WCAG_AA_NORMAL_TEXT_CONTRAST,
            );
        }
        expect(
            contrastRatio(getComputedStyle(input).color, getComputedStyle(input).backgroundColor),
        ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
        expect(
            contrastRatio(getComputedStyle(input).borderTopColor, surface),
        ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
    });

    it.each(MODES)("keeps the badge readable in %s", async (mode) => {
        const { root } = await mount(mode);
        await start(root);
        await userEvent.type(bar(root).querySelector("input")!, "DE");
        await expect.poll(() => root.querySelector(".dmn-sim-badge"), EVALUATED).not.toBeNull();
        const badge = getComputedStyle(query(root, ".dmn-sim-badge"));

        expect(contrastRatio(badge.color, badge.backgroundColor)).toBeGreaterThanOrEqual(
            WCAG_AA_NORMAL_TEXT_CONTRAST,
        );
    });

    it.each(["light", "dark"] as const)(
        "marks the fired decision in the success colour in %s",
        async (mode) => {
            const { root } = await mount(mode);
            await start(root);
            await userEvent.type(bar(root).querySelector("input")!, "DE");
            await expect
                .poll(() => root.querySelector(".djs-element.dmn-sim-fired"), EVALUATED)
                .not.toBeNull();
            const shape = getComputedStyle(
                query(root, ".djs-element.dmn-sim-fired .djs-visual > :first-child"),
            );

            expect(toSrgbChannels(shape.stroke)).toEqual(
                toSrgbChannels(role(root, "--modeler-success")),
            );
            expect(toSrgbChannels(shape.fill)).toEqual(
                toSrgbChannels(role(root, "--modeler-success-surface")),
            );
        },
    );

    it("paints the dark row from the roles, not the library's light literals", async () => {
        const { root, modeler } = await mount("dark");
        await openTable(modeler);
        await start(root);
        const input = getComputedStyle(query(bar(root), ".dmn-sim-input"));

        expect(input.color).toBe(role(root, "--modeler-text"));
        expect(toSrgbChannels(input.backgroundColor)).toEqual(
            toSrgbChannels(role(root, "--modeler-canvas")),
        );
        expect(
            getComputedStyle(corner(root)).getPropertyValue("--dmn-sim-surface").trim(),
        ).not.toBe("");
    });
});
