// The bottom-left corner with Simulate and the lint chip: the in-bundle sheets with a real modeler
// and a real viewer, in Chromium.
import "./styles/themes.css";
import "./bpmnlint/adapter/in/bpmnlint.css";
import "bpmn-js-bpmnlint/dist/assets/css/bpmn-js-bpmnlint.css";

import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it } from "vitest";

import {
    contrastRatio,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
    WCAG_NON_TEXT_CONTRAST,
} from "../../../libs/modeler-browser/src/theme/__fixtures__/contrast";
import { FAR_FROM_ORIGIN_XML } from "./__fixtures__/bpmnXml";
import { createModeler } from "./composition/createModeler";
import { createViewer } from "./composition/createViewer";
import type { BpmnModeler } from "./composition/presets/bpmnModeler";
import * as lintModule from "./lint";
import { mountWithPanel, removeMounts } from "./testing/surfaceMount";

type Mode = "light" | "dark" | "high-contrast";

const MODES: readonly Mode[] = ["light", "dark", "high-contrast"];
const INSET = 12;
const ISLAND_ROW = 40;
const CHIP_HEIGHT = 32;
const GAP = 8;
const IDE_COLOUR = "rgb(1, 2, 3)";
// Turning linting on resolves the rules again before it lints, which takes longer under coverage.
const LINT_RUN = { timeout: 5000 };
// A service task without a job type: an error under Camunda 8's rules.
const LINTED_XML = FAR_FROM_ORIGIN_XML.replace(
    '<bpmn:task id="Task_1" name="A" />',
    '<bpmn:serviceTask id="Task_1" name="A" />',
);

interface Destroyable {
    destroy(): void;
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
): Promise<{ container: HTMLElement; modeler: BpmnModeler; toggles: boolean[] }> {
    const { container, panel } = mountWithPanel(width, 700);
    const toggles: boolean[] = [];
    const modeler = await createModeler(container, {
        engine: "c8",
        propertiesPanel: { parent: panel },
        linting: { module: lintModule },
        onLintingToggled: (enabled) => toggles.push(enabled),
        theme: mode === "light" ? "light" : "dark",
        contrast: mode === "high-contrast" ? "high" : "normal",
    });
    surfaces.push(modeler);
    await modeler.loadDiagram(LINTED_XML);
    await expect.poll(() => container.querySelector<HTMLElement>(".lint-chip")?.hidden).toBe(false);
    return { container, modeler, toggles };
}

function query<T extends Element = HTMLElement>(root: Element, selector: string): T {
    const element = root.querySelector<T>(selector);
    if (!element) {
        throw new Error(`no ${selector}`);
    }
    return element;
}

function role(container: HTMLElement, name: string): string {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    query(container, ".djs-container").append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

function box(element: Element, frame: Element) {
    const inner = element.getBoundingClientRect();
    const outer = frame.getBoundingClientRect();
    return {
        left: inner.left - outer.left,
        top: inner.top - outer.top,
        bottom: outer.bottom - inner.bottom,
        width: inner.width,
        height: inner.height,
    };
}

/** The colour a translucent `top` shows over `under`, as the page paints it. */
function composite(top: string, under: string): string {
    const context = document.createElement("canvas").getContext("2d")!;
    context.fillStyle = under;
    context.fillRect(0, 0, 1, 1);
    context.fillStyle = top;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return `rgb(${red}, ${green}, ${blue})`;
}

/** What `element` shows behind its text: its own background over the canvas. */
function surfaceOf(container: HTMLElement, element: Element): string {
    return composite(
        getComputedStyle(element).backgroundColor,
        role(container, "--modeler-canvas"),
    );
}

// The Miragon theme's glass: a translucent surface is the hardest case for the chrome's contrast.
function glass(container: HTMLElement): void {
    query(container, ".djs-container")
        .closest<HTMLElement>("[data-bpmn-theme]")!
        .style.setProperty("--modeler-chrome-opacity", "84%");
}

const canvasFocused = (modeler: BpmnModeler) =>
    modeler.getService<{ isFocused(): boolean }>("canvas").isFocused();

const canvas = (container: HTMLElement) => query(container, ".djs-container");
const corner = (container: HTMLElement) =>
    query(container, '.modeler-canvas-corner[data-corner="bottom-left"]');
const simulate = (container: HTMLElement) => query(container, ".simulate-island .bts-toggle-mode");
const chip = (container: HTMLElement) => query(container, ".lint-chip");
const lintSwitch = (container: HTMLElement) => query(container, ".lint-switch");
const counts = (container: HTMLElement) => query(container, ".lint-chip .bjsl-button");
const simulating = (container: HTMLElement) =>
    query(container, ".bjs-container").classList.contains("simulation");

describe("the bottom-left corner", () => {
    it("sits 12px from the canvas's bottom and left edge: Simulate first, then the chip", async () => {
        const { container } = await designer();
        const island = query(container, ".simulate-island");

        expect(box(corner(container), canvas(container))).toMatchObject({
            left: INSET,
            bottom: INSET,
        });
        expect([...corner(container).children]).toEqual([island, chip(container)]);
        expect(box(island, canvas(container)).height).toBe(ISLAND_ROW);
        expect(box(chip(container), canvas(container)).height).toBe(CHIP_HEIGHT);
        expect(box(chip(container), canvas(container)).left).toBe(
            box(island, canvas(container)).left + box(island, canvas(container)).width + GAP,
        );
    });

    it("wraps the chip above Simulate on a narrow canvas, and widens as a host lets it", async () => {
        const { container } = await designer("light", 420);

        expect(box(chip(container), canvas(container)).top).toBeLessThan(
            box(simulate(container), canvas(container)).top,
        );

        corner(container).style.setProperty("--modeler-corner-max-width", "100%");
        expect(box(chip(container), canvas(container)).top).toBe(
            box(query(container, ".simulate-island"), canvas(container)).top +
                (ISLAND_ROW - CHIP_HEIGHT) / 2,
        );
    });

    it("comes after the palette and before the bottom-right corner, in the page and by Tab", async () => {
        const { container } = await designer();
        const order = [
            ".djs-palette",
            '.modeler-canvas-corner[data-corner="bottom-left"]',
            '.modeler-canvas-corner[data-corner="bottom-right"]',
        ].map((selector) => query(canvas(container), `:scope > ${selector}`));
        simulate(container).focus();
        const reached: Element[] = [];
        for (let step = 0; step < 3; step++) {
            await userEvent.tab();
            reached.push(document.activeElement!);
        }
        simulate(container).focus();
        await userEvent.tab({ shift: true });

        expect(
            order.every(
                (element, index) =>
                    index === 0 ||
                    order[index - 1].compareDocumentPosition(element) &
                        Node.DOCUMENT_POSITION_FOLLOWING,
            ),
        ).toBe(true);
        expect(reached).toEqual([
            lintSwitch(container),
            counts(container),
            query(container, '[data-corner="bottom-right"] button'),
        ]);
        expect(
            corner(container).compareDocumentPosition(document.activeElement!) &
                Node.DOCUMENT_POSITION_PRECEDING,
        ).toBeTruthy();
    });

    it("starts the palette and the breadcrumbs at the inset beside token simulation's sheet", async () => {
        const { container } = await designer();
        const breadcrumbs = getComputedStyle(query(container, ".bjs-breadcrumbs"));
        const palette = box(query(container, ".djs-palette"), canvas(container));

        expect(palette.top).toBe(INSET);
        expect([breadcrumbs.top, breadcrumbs.left]).toEqual([
            `${INSET}px`,
            `${palette.left + palette.width + INSET}px`,
        ]);
    });

    it("lets no IDE colour reach the corner", async () => {
        document.documentElement.style.setProperty("--vscode-editor-background", IDE_COLOUR);
        document.documentElement.style.setProperty("--vscode-editor-foreground", IDE_COLOUR);
        const { container } = await designer("dark");
        const colours = [".simulate-island", ".lint-chip", ".lint-switch", ".bjsl-button"].flatMap(
            (selector) => {
                const style = getComputedStyle(query(container, selector));
                return [style.color, style.backgroundColor, style.borderTopColor];
            },
        );

        expect(colours).not.toContain(IDE_COLOUR);
    });
});

describe("Simulate", () => {
    it("is token simulation's own toggle as a button, named Simulate", async () => {
        const { container } = await designer();
        const button = simulate(container);

        expect(container.querySelectorAll(".bts-toggle-mode")).toHaveLength(1);
        expect(button.getAttribute("role")).toBe("button");
        expect(button.tabIndex).toBe(0);
        expect(button.getAttribute("aria-pressed")).toBe("false");
        expect(button.getAttribute("aria-keyshortcuts")).toBe("T");
        expect(button.innerText.trim()).toBe("Simulate");
    });

    it.each([
        ["a click", (button: HTMLElement) => userEvent.click(button)],
        [
            "Enter",
            async (button: HTMLElement) => {
                button.focus();
                await userEvent.keyboard("{Enter}");
            },
        ],
        [
            "Space",
            async (button: HTMLElement) => {
                button.focus();
                await userEvent.keyboard(" ");
            },
        ],
    ])("starts and stops the simulation on %s, reading Stop on the accent", async (_, press) => {
        const { container } = await designer();
        const button = simulate(container);

        await press(button);

        expect(simulating(container)).toBe(true);
        expect(button.getAttribute("aria-pressed")).toBe("true");
        expect(button.innerText.trim()).toBe("Stop");
        expect(getComputedStyle(button).backgroundColor).toBe(role(container, "--modeler-accent"));
        expect(getComputedStyle(button).color).toBe(role(container, "--modeler-on-accent"));

        await press(button);
        expect(simulating(container)).toBe(false);
        expect(button.innerText.trim()).toBe("Simulate");
    });

    it("hands the keyboard back to the canvas after a pointer click", async () => {
        const { container, modeler } = await designer();

        await userEvent.click(simulate(container));

        expect(canvasFocused(modeler)).toBe(true);
    });

    it("starts and stops the simulation on T from the canvas", async () => {
        const { container, modeler } = await designer();
        modeler.getService<{ focus(): void }>("canvas").focus();

        await userEvent.keyboard("t");
        expect(simulating(container)).toBe(true);
        await userEvent.keyboard("t");
        expect(simulating(container)).toBe(false);
    });

    it("starts and stops the simulation on T while it has the focus, once per press", async () => {
        const { container } = await designer();
        simulate(container).focus();

        await userEvent.keyboard("t");
        expect(simulating(container)).toBe(true);
        await userEvent.keyboard("t");
        expect(simulating(container)).toBe(false);
    });

    it("keeps Stop on the accent while hovered", async () => {
        const { container } = await designer();
        await userEvent.click(simulate(container));
        await userEvent.hover(simulate(container));

        expect(getComputedStyle(simulate(container)).backgroundColor).toBe(
            role(container, "--modeler-accent"),
        );
    });

    it("keeps token simulation's palette out of sight while idle", async () => {
        const { container } = await designer();

        expect(getComputedStyle(query(container, ".bts-palette")).display).toBe("none");
    });

    it.each(MODES)("labels Simulate and Stop readably on their surfaces in %s", async (mode) => {
        const { container } = await designer(mode);
        glass(container);
        const button = simulate(container);
        const island = surfaceOf(container, query(container, ".simulate-island"));

        expect(contrastRatio(getComputedStyle(button).color, island)).toBeGreaterThanOrEqual(
            WCAG_AA_NORMAL_TEXT_CONTRAST,
        );
        await userEvent.click(button);
        expect(
            contrastRatio(getComputedStyle(button).color, getComputedStyle(button).backgroundColor),
        ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
    });

    it.each(MODES)(
        "paints token simulation's speed control and log with the roles in %s",
        async (mode) => {
            const { container, modeler } = await designer(mode);
            await userEvent.click(simulate(container));
            modeler
                .getService<{ trigger(action: string): void }>("editorActions")
                .trigger("toggleTokenSimulationLog");
            const text = role(container, "--modeler-text");
            const bar = getComputedStyle(query(container, ".bts-set-animation-speed"));
            const idleSpeed = getComputedStyle(
                query(container, ".bts-animation-speed-button:not(.active)"),
            );
            const logEntry = getComputedStyle(query(container, ".bts-log .bts-entry"));

            expect(bar.display).not.toBe("none");
            expect([bar.color, idleSpeed.color, idleSpeed.backgroundColor]).toEqual([
                text,
                text,
                "rgba(0, 0, 0, 0)",
            ]);
            expect(contrastRatio(idleSpeed.color, bar.backgroundColor)).toBeGreaterThanOrEqual(
                WCAG_NON_TEXT_CONTRAST,
            );
            expect([logEntry.color, logEntry.backgroundColor]).toEqual([
                text,
                role(container, "--modeler-surface-raised"),
            ]);
            expect(contrastRatio(logEntry.color, logEntry.backgroundColor)).toBeGreaterThanOrEqual(
                WCAG_AA_NORMAL_TEXT_CONTRAST,
            );
        },
    );

    it("hides the chip and stands token simulation's palette at the inset while it runs", async () => {
        const { container } = await designer();
        await userEvent.click(simulate(container));

        expect(getComputedStyle(chip(container)).display).toBe("none");
        expect(box(query(container, ".bts-palette"), canvas(container))).toMatchObject({
            left: INSET,
            top: INSET,
        });
    });

    it("shows its tooltip 8px above its island", async () => {
        const { container } = await designer();
        await userEvent.hover(simulate(container));
        await expect.poll(() => container.querySelector(".djs-hover-tooltip")).not.toBeNull();
        const tooltip = query(container, ".djs-hover-tooltip");

        expect(tooltip.classList).toContain("djs-hover-tooltip--top");
        expect(
            query(container, ".simulate-island").getBoundingClientRect().top -
                tooltip.getBoundingClientRect().bottom,
        ).toBeCloseTo(GAP, 0);
        expect(tooltip.querySelector(".djs-palette-tooltip-shortcut")?.textContent).toBe("T");
        expect(container.querySelectorAll(".djs-hover-tooltip")).toHaveLength(1);
    });
});

describe("the corner's tooltip", () => {
    it("never shows on a canvas destroyed while it waits", async () => {
        const { container, modeler } = await designer();
        const errors: string[] = [];
        const record = (event: ErrorEvent) => {
            errors.push(event.message);
            event.preventDefault();
        };
        window.addEventListener("error", record);
        await userEvent.hover(simulate(container));
        modeler.destroy();
        surfaces.splice(surfaces.indexOf(modeler), 1);
        await new Promise((resolve) => setTimeout(resolve, 500));
        window.removeEventListener("error", record);

        expect(errors).toEqual([]);
    });
});

describe("Simulate on a viewer", () => {
    it("works by click, without a key it has none for, with its tooltip", async () => {
        const { container } = mountWithPanel(1000, 700);
        const viewer = await createViewer(container);
        surfaces.push(viewer);
        await viewer.loadDiagram(LINTED_XML);
        const button = simulate(container);

        expect(button.hasAttribute("aria-keyshortcuts")).toBe(false);
        await userEvent.hover(button);
        await expect.poll(() => container.querySelector(".djs-hover-tooltip")).not.toBeNull();
        expect(query(container, ".djs-hover-tooltip").querySelector("kbd")).toBeNull();

        await userEvent.click(button);
        expect(simulating(container)).toBe(true);
    });
});

describe("the lint chip", () => {
    it("shows the counts of the lint result", async () => {
        const { container } = await designer();

        await expect.poll(() => query(container, ".lint-count-error").textContent).not.toBe("0");
        expect(counts(container).getAttribute("aria-label")).toMatch(/Errors/);
    });

    it("hides the marks from its counts and keeps them, dimmed", async () => {
        const { container } = await designer();
        await expect
            .poll(() => container.querySelectorAll(".bjsl-overlay").length, LINT_RUN)
            .toBeGreaterThan(0);
        const shown = query(container, ".lint-count-error").textContent;

        await userEvent.click(counts(container));

        expect(container.querySelectorAll(".bjsl-overlay")).toHaveLength(0);
        expect(counts(container).getAttribute("aria-pressed")).toBe("false");
        expect(query(container, ".lint-count-error").textContent).toBe(shown);
    });

    it("turns linting off and on with its switch and reports both to the host", async () => {
        const { container, toggles } = await designer();

        await userEvent.click(lintSwitch(container));

        expect(toggles).toEqual([false]);
        expect(chip(container).dataset.state).toBe("off");
        expect(getComputedStyle(chip(container)).borderTopStyle).toBe("dashed");
        expect(query(container, ".lint-chip-off").hidden).toBe(false);
        expect(counts(container).hidden).toBe(true);
        expect(container.querySelectorAll(".bjsl-overlay")).toHaveLength(0);

        await userEvent.click(lintSwitch(container));

        expect(toggles).toEqual([false, true]);
        expect(chip(container).dataset.state).toBe("on");
        await expect
            .poll(() => container.querySelectorAll(".bjsl-overlay").length, LINT_RUN)
            .toBeGreaterThan(0);
    });

    it.each([
        ["the switch", lintSwitch],
        ["the counts", counts],
    ])("hands the keyboard back to the canvas after a pointer click on %s", async (_, part) => {
        const { container, modeler } = await designer();

        await userEvent.click(part(container));

        expect(canvasFocused(modeler)).toBe(true);
    });

    it.each(MODES)("keeps its texts readable and its marks visible in %s", async (mode) => {
        const { container } = await designer(mode);
        glass(container);
        await expect.poll(() => container.querySelector(".lint-count-error")).not.toBeNull();
        const surface = surfaceOf(container, chip(container));
        const track = getComputedStyle(query(container, ".lint-switch .modeler-switch"));

        for (const text of [lintSwitch(container), counts(container)]) {
            expect(contrastRatio(getComputedStyle(text).color, surface)).toBeGreaterThanOrEqual(
                WCAG_AA_NORMAL_TEXT_CONTRAST,
            );
        }
        for (const mark of [".lint-count-error svg", ".lint-count-warning svg"]) {
            expect(
                contrastRatio(getComputedStyle(query(container, mark)).color, surface),
            ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
        }
        expect(contrastRatio(track.backgroundColor, surface)).toBeGreaterThanOrEqual(
            WCAG_NON_TEXT_CONTRAST,
        );
    });

    it.each(MODES)("keeps the switched-off chip readable on the canvas in %s", async (mode) => {
        const { container } = await designer(mode);
        await userEvent.click(lintSwitch(container));
        const surface = surfaceOf(container, chip(container));
        const track = getComputedStyle(query(container, ".lint-switch .modeler-switch"));
        const ring = track.boxShadow.match(/^(rgba?\([^)]*\)|color\([^)]*\))/)?.[1] ?? "";

        for (const text of [lintSwitch(container), query(container, ".lint-chip-off")]) {
            expect(contrastRatio(getComputedStyle(text).color, surface)).toBeGreaterThanOrEqual(
                WCAG_AA_NORMAL_TEXT_CONTRAST,
            );
        }
        expect(contrastRatio(ring, surface)).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
        expect(
            contrastRatio(getComputedStyle(chip(container)).borderTopColor, surface),
        ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
    });
});
