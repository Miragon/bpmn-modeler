// The bottom-right corner with the view island: the in-bundle sheets with a real modeler, a real
// viewer and a kernel surface, in Chromium.
import "./styles/themes.css";
import "./styles/features/minimap.css";

import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it } from "vitest";
import Modeler from "bpmn-js/lib/Modeler";

import {
    contrastRatio,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
    WCAG_NON_TEXT_CONTRAST,
} from "../../../libs/modeler-browser/src/theme/__fixtures__/contrast";
import { FAR_FROM_ORIGIN_XML } from "./__fixtures__/bpmnXml";
import { createModeler } from "./composition/createModeler";
import { createSurface } from "./composition/createSurface";
import { createViewer } from "./composition/createViewer";
import type { BpmnModeler } from "./composition/presets/bpmnModeler";
import { mountWithPanel, removeMounts, settleObserver } from "./testing/surfaceMount";

type Mode = "light" | "dark" | "high-contrast";

const MODES: readonly Mode[] = ["light", "dark", "high-contrast"];
const INSET = 12;
const ISLAND_ROW = 40;
// The bpmn-js licence keeps the watermark fully visible: it keeps the corner, centred on the islands' row.
const WATERMARK = { width: 53, height: 21, bottom: INSET + (ISLAND_ROW - 21) / 2 };
const VIEW_CORNER_RIGHT = INSET + WATERMARK.width + 12;
const MAP = { width: 240, height: 150, bottom: INSET + ISLAND_ROW + 8 };
const IDE_COLOUR = "rgb(1, 2, 3)";
// The command modifier the zoom keys take: ⌘ on macOS, Ctrl elsewhere.
const COMMAND = /mac/i.test(navigator.platform) ? "Meta" : "Control";
// diagram-js debounces its viewbox event.
const VIEWBOX_EVENT = { timeout: 2000 };

interface Destroyable {
    destroy(): void;
}

interface Canvas {
    zoom(): number;
    zoom(level: number, center: "auto"): number;
    isFocused(): boolean;
    focus(): void;
}

const surfaces: Destroyable[] = [];

afterEach(async () => {
    await userEvent.unhover(document.body);
    surfaces.splice(0).forEach((surface) => surface.destroy());
    removeMounts();
    document.documentElement.removeAttribute("style");
});

async function designer(
    mode: Mode = "light",
    width = 1000,
): Promise<{ container: HTMLElement; modeler: BpmnModeler; canvas: Canvas }> {
    const { container, panel } = mountWithPanel(width, 700);
    const modeler = await createModeler(container, {
        engine: "c8",
        propertiesPanel: { parent: panel },
        theme: mode === "light" ? "light" : "dark",
        contrast: mode === "high-contrast" ? "high" : "normal",
    });
    surfaces.push(modeler);
    await modeler.loadDiagram(FAR_FROM_ORIGIN_XML);
    // The open's fit and the canvas's resize land after the import.
    await settleObserver();
    return { container, modeler, canvas: modeler.getService<Canvas>("canvas") };
}

function query<T extends Element = HTMLElement>(root: Element, selector: string): T {
    const element = root.querySelector<T>(selector);
    if (!element) {
        throw new Error(`no ${selector}`);
    }
    return element;
}

function box(element: Element, frame: Element) {
    const inner = element.getBoundingClientRect();
    const outer = frame.getBoundingClientRect();
    return {
        left: inner.left - outer.left,
        right: outer.right - inner.right,
        top: inner.top - outer.top,
        bottom: outer.bottom - inner.bottom,
        width: inner.width,
        height: inner.height,
    };
}

function overlaps(first: Element, second: Element): boolean {
    const a = first.getBoundingClientRect();
    const b = second.getBoundingClientRect();
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function role(container: HTMLElement, name: string): string {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    query(container, ".djs-container").append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

const djsContainer = (container: HTMLElement) => query(container, ".djs-container");
const island = (container: HTMLElement) => query(container, ".view-island");
const button = (container: HTMLElement, name: string) =>
    query<HTMLButtonElement>(island(container), `.${name}`);
const minimapToggle = (container: HTMLElement) =>
    query<HTMLButtonElement>(island(container), ".modeler-island-button[aria-expanded]");

describe("the bottom-right corner", () => {
    it("sits 12px from the canvas's bottom, left of the watermark, one 40px island", async () => {
        const { container } = await designer();

        expect(box(island(container), djsContainer(container))).toMatchObject({
            right: VIEW_CORNER_RIGHT,
            bottom: INSET,
            height: ISLAND_ROW,
        });
        expect(
            box(button(container, "zoom-level"), island(container)).width,
        ).toBeGreaterThanOrEqual(56);
    });

    it("keeps the bpmn.io watermark fully visible in the corner, beside the island", async () => {
        const { container } = await designer();
        const watermark = query(container, ".bjs-powered-by");
        const placed = box(watermark, djsContainer(container));
        const view = box(island(container), djsContainer(container));

        expect(placed.right).toBe(INSET);
        expect(placed.bottom).toBeCloseTo(WATERMARK.bottom, 0);
        expect(placed.right + placed.width).toBeLessThanOrEqual(view.right - 8);
        expect(placed.bottom + placed.height / 2).toBeCloseTo(view.bottom + view.height / 2, 0);
        expect(overlaps(watermark, island(container))).toBe(false);
        await userEvent.click(minimapToggle(container));
        expect(overlaps(watermark, query(container, ".djs-minimap"))).toBe(false);
    });

    it("re-hosts the minimap's own toggle, which opens the map above the island", async () => {
        const { container } = await designer();
        const toggle = minimapToggle(container);

        expect(island(container).firstElementChild).toBe(toggle);
        expect(toggle.classList).toContain("toggle");
        expect(toggle.hasAttribute("title")).toBe(false);
        expect(toggle).toHaveAccessibleName("Open minimap");

        await userEvent.hover(toggle);
        await expect
            .poll(() => document.querySelector(".djs-hover-tooltip")?.textContent)
            .toBe("Open minimap");
        await userEvent.click(toggle);

        expect(document.querySelector(".djs-hover-tooltip")).toBeNull();
        const map = query(container, ".djs-minimap");
        expect(toggle.getAttribute("aria-expanded")).toBe("true");
        expect(toggle.hasAttribute("title")).toBe(false);
        expect(toggle).toHaveAccessibleName("Close minimap");
        expect(box(map, djsContainer(container))).toMatchObject({
            right: VIEW_CORNER_RIGHT,
            bottom: MAP.bottom,
            width: MAP.width,
            height: MAP.height,
        });
        expect(overlaps(map, island(container))).toBe(false);
    });

    it("steps the zoom with − and +, resets it on the level, and fits", async () => {
        const { container, canvas } = await designer();
        canvas.zoom(1, "auto");

        await userEvent.click(button(container, "zoom-in"));
        expect(canvas.zoom()).toBe(1.35);
        await userEvent.click(button(container, "zoom-out"));
        await userEvent.click(button(container, "zoom-out"));
        expect(canvas.zoom()).toBe(0.74);
        await userEvent.click(button(container, "zoom-level"));
        expect(canvas.zoom()).toBe(1);
        expect(canvas.isFocused()).toBe(true);
        await userEvent.click(button(container, "fit-viewport-button"));
        expect(canvas.zoom()).toBeLessThanOrEqual(1);
    });

    it("shows a zoom by any means, and disables − at 20% and + at 400%", async () => {
        const { container, canvas } = await designer();

        canvas.zoom(0.2, "auto");
        await expect
            .poll(() => button(container, "zoom-level").textContent, VIEWBOX_EVENT)
            .toBe("20%");
        expect(button(container, "zoom-out").getAttribute("aria-disabled")).toBe("true");

        canvas.zoom(4, "auto");
        await expect
            .poll(() => button(container, "zoom-in").getAttribute("aria-disabled"), VIEWBOX_EVENT)
            .toBe("true");
        expect(button(container, "zoom-level")).toHaveAccessibleName("Zoom to 100% (now 400%)");
    });

    it("zooms once per key on the focused canvas, ahead of diagram-js's own step", async () => {
        const { canvas } = await designer();
        canvas.zoom(1, "auto");
        canvas.focus();

        await userEvent.keyboard(`{${COMMAND}>}={/${COMMAND}}`);
        expect(canvas.zoom()).toBe(1.35);
        await userEvent.keyboard(`{${COMMAND}>}-{/${COMMAND}}`);
        await userEvent.keyboard(`{${COMMAND}>}-{/${COMMAND}}`);
        expect(canvas.zoom()).toBe(0.74);
        await userEvent.keyboard(`{${COMMAND}>}0{/${COMMAND}}`);
        expect(canvas.zoom()).toBe(1);
    });

    it("names the keys the page's platform zooms with", async () => {
        const { container } = await designer();

        expect(button(container, "zoom-in").getAttribute("aria-keyshortcuts")).toBe(
            COMMAND === "Meta" ? "Meta+Plus" : "Control+Plus",
        );
        expect(button(container, "fit-viewport-button").getAttribute("aria-keyshortcuts")).toBe(
            "Shift+1",
        );
    });

    it("marks the fit button while the canvas holds the keyboard", async () => {
        const { container, canvas } = await designer();

        canvas.focus();

        expect(button(container, "fit-viewport-button").hasAttribute("data-canvas-focused")).toBe(
            true,
        );
    });

    it.each(MODES)("draws its icons and level readable on the island in %s", async (mode) => {
        const { container } = await designer(mode);
        const surface = role(container, "--modeler-surface-raised");
        const minimum = mode === "high-contrast" ? 7 : WCAG_AA_NORMAL_TEXT_CONTRAST;

        expect(
            contrastRatio(getComputedStyle(button(container, "zoom-level")).color, surface),
        ).toBeGreaterThanOrEqual(minimum);
        for (const name of ["zoom-in", "zoom-out", "fit-viewport-button"]) {
            expect(
                contrastRatio(getComputedStyle(button(container, name)).color, surface),
            ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
        }
    });

    it("lets no IDE colour reach the island or the map", async () => {
        document.documentElement.style.setProperty("--vscode-editor-background", IDE_COLOUR);
        document.documentElement.style.setProperty("--vscode-editor-foreground", IDE_COLOUR);
        const { container } = await designer("dark");
        await userEvent.click(minimapToggle(container));
        const colours = [
            ".view-island",
            ".zoom-level",
            ".fit-viewport-button",
            ".djs-minimap",
        ].flatMap((selector) => {
            const style = getComputedStyle(query(container, selector));
            return [style.color, style.backgroundColor, style.borderTopColor];
        });

        expect(colours).not.toContain(IDE_COLOUR);
    });

    it("stands token simulation's speed control and notifications above Simulate, clear of both corners", async () => {
        const { container } = await designer("light", 600);
        await userEvent.click(query(container, ".simulate-island .bts-toggle-mode"));
        const speed = query(container, ".bts-set-animation-speed");
        const notifications = query(container, ".bts-notifications");

        expect(box(speed, djsContainer(container))).toMatchObject({
            left: INSET,
            bottom: INSET + ISLAND_ROW + 8,
        });
        expect(box(notifications, djsContainer(container)).bottom).toBe(112);
        expect(overlaps(speed, query(container, '[data-corner="bottom-left"]'))).toBe(false);
        expect(overlaps(speed, island(container))).toBe(false);
    });

    it("runs token simulation's log between the corners, above the open map", async () => {
        const { container, modeler } = await designer("light", 800);
        await userEvent.click(query(container, ".simulate-island .bts-toggle-mode"));
        modeler.getService<{ toggle(open: boolean): void }>("log").toggle(true);
        await userEvent.click(minimapToggle(container));
        const log = query(container, ".bts-log");

        expect(box(log, djsContainer(container))).toMatchObject({
            right: INSET,
            top: INSET + ISLAND_ROW + 8,
        });
        expect(overlaps(log, island(container))).toBe(false);
        expect(overlaps(log, query(container, ".djs-minimap"))).toBe(false);
    });
});

describe("the view island without a minimap or an editor", () => {
    it("works by pointer on a viewer", async () => {
        const { container } = mountWithPanel(800, 600);
        const viewer = await createViewer(container, {});
        surfaces.push(viewer);
        await viewer.loadDiagram(FAR_FROM_ORIGIN_XML);
        const canvas = viewer.getService<Canvas>("canvas");
        canvas.zoom(1, "auto");

        await userEvent.click(button(container, "zoom-in"));

        expect(canvas.zoom()).toBe(1.35);
    });

    it("has no tools on a kernel surface without features", async () => {
        const { container } = mountWithPanel(800, 600);
        const surface = await createSurface(container, { base: Modeler, features: [] });
        surfaces.push(surface);

        expect(island(container).firstElementChild?.classList).toContain("view-island-tools-end");
        expect(query(container, ".view-island-tools-end").hidden).toBe(true);
    });
});
