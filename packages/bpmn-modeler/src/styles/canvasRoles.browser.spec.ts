// The BPMN canvas over the neutral roles: the in-bundle theme sheet and the minimap's, in Chromium.
// The diff markers load first, as in the editor sheet, so a tie in specificity would hide them.
import "./diffView.css";
import "./themes.css";
import "./features/minimap.css";

import { afterEach, describe, expect, it } from "vitest";

import {
    contrastRatio,
    toSrgbChannels,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
    WCAG_NON_TEXT_CONTRAST,
} from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

const DEFAULT_FILL = "rgb(255, 255, 255)";
const DEFAULT_STROKE = "rgb(34, 36, 42)";
const USER_FILL = "rgb(187, 222, 251)";
const USER_STROKE = "rgb(30, 136, 229)";
const IDE_COLOUR = "rgb(1, 2, 3)";
const HIGH_CONTRAST_TEXT = 7;
/** diagram-js draws the error tooltip at this opacity until it is hovered. */
const ERROR_TOOLTIP_OPACITY = 0.75;

// Every library variable the canvas reads from the roles, on the element the library declares it.
const CANVAS_VARIABLES = [
    "--canvas-fill-color",
    "--accent-color",
    "--bendpoint-fill-color",
    "--element-selected-outline-secondary-stroke-color",
    "--lasso-fill-color",
    "--resizer-fill-color",
    "--shape-connect-allowed-fill-color",
    "--shape-drop-allowed-fill-color",
    "--shape-drop-not-allowed-fill-color",
    "--snap-line-stroke-color",
    "--space-tool-crosshair-stroke-color",
    "--tooltip-error-background-color",
    "--tooltip-error-border-color",
    "--tooltip-error-color",
];
const BREADCRUMB_VARIABLES = [
    "--breadcrumbs-item-color",
    "--breadcrumbs-background-color",
    "--breadcrumbs-border-color",
    "--breadcrumbs-focus-outline-color",
    "--drilldown-background-color",
    "--drilldown-fill-color",
    "--drilldown-focus-outline-color",
];

const IDE_VARIABLES = [
    "--vscode-editor-background",
    "--vscode-editorWidget-background",
    "--vscode-input-background",
    "--vscode-editor-foreground",
    "--vscode-disabledForeground",
    "--vscode-errorForeground",
    "--vscode-textLink-foreground",
    "--vscode-focusBorder",
];

const SHAPES = `
    <svg width="400" height="200">
        <g class="djs-shape" data-kind="default"><g class="djs-visual">
            <rect style="fill: white; stroke: rgb(34, 36, 42)"></rect>
            <text style="fill: rgb(34, 36, 42)">Task</text>
        </g></g>
        <g class="djs-shape" data-kind="user"><g class="djs-visual">
            <rect style="fill: ${USER_FILL}; stroke: ${USER_STROKE}"></rect>
        </g></g>
        <g class="djs-shape" data-kind="group"><g class="djs-visual">
            <rect style="fill: none; stroke: rgb(34, 36, 42)"></rect>
        </g></g>
        <g class="djs-shape connect-ok" data-kind="connect-ok"><g class="djs-visual">
            <rect style="fill: white; stroke: rgb(34, 36, 42)"></rect>
            <path class="icon" style="fill: white; stroke: rgb(34, 36, 42)"></path>
        </g></g>
        <g class="djs-element djs-shape attach-ok" data-kind="attach-ok"><g class="djs-visual">
            <rect style="fill: white; stroke: rgb(34, 36, 42)"></rect>
        </g></g>
        <g class="djs-shape drop-not-ok" data-kind="drop-not-ok"><g class="djs-visual">
            <rect style="fill: white; stroke: rgb(34, 36, 42)"></rect>
        </g></g>
        <g class="djs-shape diff-added" data-kind="diff-added"><g class="djs-visual">
            <rect style="fill: white; stroke: rgb(34, 36, 42)"></rect>
        </g></g>
        <g class="djs-label" data-kind="label"><g class="djs-visual">
            <text style="fill: ${USER_STROKE}">Coloured label</text>
        </g></g>
        <g class="djs-shape" data-kind="simulated"><g class="djs-visual">
            <rect style="fill: rgb(255, 255, 255); stroke: rgb(33, 33, 33)"></rect>
        </g></g>
        <g class="djs-shape" data-kind="scope"><g class="djs-visual">
            <rect style="fill: rgb(248, 248, 248); stroke: rgb(16, 208, 112)"></rect>
        </g></g>
    </svg>`;

// diagram-js-minimap clones each element's visual without its `.djs-shape` wrapper.
const MINIMAP_SHAPES = `
    <svg width="240" height="150"><g>
        <g class="djs-visual" data-kind="minimap-default">
            <rect style="fill: white; stroke: rgb(34, 36, 42)"></rect>
        </g>
        <g class="djs-visual" data-kind="minimap-simulated">
            <rect style="fill: rgb(255, 255, 255); stroke: rgb(33, 33, 33)"></rect>
        </g>
        <g class="djs-visual" data-kind="minimap-user">
            <rect style="fill: ${USER_FILL}; stroke: ${USER_STROKE}"></rect>
        </g>
    </g></svg>`;

const mounted: HTMLElement[] = [];

afterEach(() => {
    mounted.splice(0).forEach((node) => node.remove());
    for (const name of IDE_VARIABLES) document.documentElement.style.removeProperty(name);
});

interface Instance {
    root: HTMLElement;
    container: HTMLElement;
    canvas: HTMLElement;
}

/** An instance as bpmn-js builds it, inside `parent`; without attributes it is outside any theme. */
function instance(
    attributes: Record<string, string>,
    parent: HTMLElement = document.body,
): Instance {
    const root = document.createElement("div");
    for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
    root.innerHTML = `
        <div class="bjs-container bio-theme-parent">
            <div class="djs-container djs-parent bio-theme-parent bts-container">
                ${SHAPES}
                <div class="djs-minimap bio-theme-parent open"><div class="map">${MINIMAP_SHAPES}</div></div>
                <div class="modeler-canvas-corner" data-corner="bottom-right">
                    <div class="modeler-island view-island">
                        <button class="modeler-island-button fit-viewport-button" data-canvas-focused></button>
                    </div>
                </div>
            </div>
        </div>`;
    parent.append(root);
    if (parent === document.body) mounted.push(root);
    return {
        root,
        container: root.querySelector(".bjs-container")!,
        canvas: root.querySelector(".djs-container")!,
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

function paint(canvas: HTMLElement, kind: string, part = "rect"): { fill: string; stroke: string } {
    const style = getComputedStyle(canvas.querySelector(`[data-kind="${kind}"] ${part}`)!);
    return { fill: style.fill, stroke: style.stroke };
}

const blended = (colour: string, opacity: number, behind: string) =>
    `rgb(${toSrgbChannels(`color-mix(in srgb, ${colour} ${opacity * 100}%, ${behind})`).join(", ")})`;

describe("the neutral BPMN canvas", () => {
    it.each([...CANVAS_VARIABLES, ...BREADCRUMB_VARIABLES])(
        "draws %s in light exactly as bpmn-io does",
        (name) => {
            const light = instance({ "data-bpmn-theme": "light" });
            const library = instance({});

            expect(variable(light.canvas, name)).toBe(variable(library.canvas, name));
        },
    );

    it("keeps bpmn-js's own paint and a transparent canvas in light", () => {
        const { canvas } = instance({ "data-bpmn-theme": "light" });

        expect(paint(canvas, "default")).toEqual({ fill: DEFAULT_FILL, stroke: DEFAULT_STROKE });
        expect(getComputedStyle(canvas).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    });

    it("draws the dark canvas, its shapes and labels from the roles", () => {
        const { root, canvas } = instance({ "data-bpmn-theme": "dark" });

        expect(variable(canvas, "--canvas-fill-color")).toBe(role(root, "canvas"));
        expect(getComputedStyle(canvas).backgroundColor).toBe(role(root, "canvas"));
        expect(paint(canvas, "default")).toEqual({
            fill: role(root, "plot"),
            stroke: role(root, "text"),
        });
        expect(paint(canvas, "default", "text").fill).toBe(role(root, "text"));
        expect(paint(canvas, "label", "text").fill).toBe(role(root, "text"));
    });

    it("paints the minimap's diagram as the dark canvas, a user's colours kept", () => {
        const { root, canvas } = instance({ "data-bpmn-theme": "dark" });
        const minimap = canvas.querySelector<HTMLElement>(".djs-minimap")!;

        expect(paint(minimap, "minimap-default")).toEqual({
            fill: role(root, "plot"),
            stroke: role(root, "text"),
        });
        expect(paint(minimap, "minimap-user")).toEqual({ fill: USER_FILL, stroke: USER_STROKE });
    });

    it("paints the minimap's diagram as the dark canvas while token simulation runs", () => {
        const { root, container, canvas } = instance({ "data-bpmn-theme": "dark" });
        container.classList.add("simulation");
        const minimap = canvas.querySelector<HTMLElement>(".djs-minimap")!;

        expect(paint(minimap, "minimap-simulated")).toEqual({
            fill: role(root, "plot"),
            stroke: role(root, "text"),
        });
    });

    it("keeps the minimap's paint in a light instance inside a dark one", () => {
        const dark = instance({ "data-bpmn-theme": "dark" });
        const light = instance({ "data-bpmn-theme": "light" }, dark.canvas);
        const minimap = light.canvas.querySelector<HTMLElement>(".djs-minimap")!;

        expect(paint(minimap, "minimap-default")).toEqual({
            fill: DEFAULT_FILL,
            stroke: DEFAULT_STROKE,
        });
    });

    it("keeps a user's colours and an unfilled shape in dark", () => {
        const { canvas } = instance({ "data-bpmn-theme": "dark" });

        expect(paint(canvas, "user")).toEqual({ fill: USER_FILL, stroke: USER_STROKE });
        expect(paint(canvas, "group").fill).toBe("none");
    });

    it("lets diagram-js paint its connect and drop feedback over the dark default paint", () => {
        const { canvas } = instance({ "data-bpmn-theme": "dark" });

        expect(paint(canvas, "connect-ok").fill).toBe(
            variable(canvas, "--shape-connect-allowed-fill-color"),
        );
        expect(paint(canvas, "drop-not-ok").fill).toBe(
            variable(canvas, "--shape-drop-not-allowed-fill-color"),
        );
    });

    it("keeps a diff marker's stroke on a default-coloured shape in dark", () => {
        const { root, canvas } = instance({ "data-bpmn-theme": "dark" });

        expect(paint(canvas, "diff-added").stroke).toBe(role(root, "success"));
    });

    it("keeps the outline and icons of a shape in connect feedback in dark", () => {
        const { root, canvas } = instance({ "data-bpmn-theme": "dark" });

        expect(paint(canvas, "connect-ok").stroke).toBe(role(root, "text"));
        expect(paint(canvas, "connect-ok", "path")).toEqual({
            fill: role(root, "plot"),
            stroke: role(root, "text"),
        });
    });

    // diagram-js marks an attach target by its stroke only, so the fill stays the dark plot.
    it("keeps the dark fill of an attach target and gives it diagram-js's stroke", () => {
        const { root, canvas } = instance({ "data-bpmn-theme": "dark" });

        expect(paint(canvas, "attach-ok")).toEqual({
            fill: role(root, "plot"),
            stroke: variable(canvas, "--shape-attach-allowed-stroke-color"),
        });
    });

    it("tints the not-allowed feedback red in dark", () => {
        const { root, canvas } = instance({ "data-bpmn-theme": "dark" });
        const [red, green, blue] = toSrgbChannels(
            variable(canvas, "--shape-drop-not-allowed-fill-color"),
        );

        expect(red).toBeGreaterThan(green + 10);
        expect(red).toBeGreaterThan(blue + 10);
        expect(variable(canvas, "--shape-drop-not-allowed-fill-color")).not.toBe(
            role(root, "canvas"),
        );
    });

    it("recolours token simulation's neutral paint and its scope highlight in dark", () => {
        const { root, canvas } = instance({ "data-bpmn-theme": "dark" });
        root.querySelector(".bjs-container")!.classList.add("simulation");

        expect(paint(canvas, "simulated")).toEqual({
            fill: role(root, "plot"),
            stroke: role(root, "text"),
        });
        expect(paint(canvas, "scope").fill).toBe(role(root, "hover"));
    });

    it("reads the breadcrumbs from the bpmn-js container, not from the dark canvas", () => {
        const { root, canvas } = instance({ "data-bpmn-theme": "dark" });

        expect(variable(canvas, "--breadcrumbs-item-color")).toBe(role(root, "link"));
        expect(variable(canvas, "--breadcrumbs-border-color")).toBe(role(root, "line"));
        expect(variable(canvas, "--breadcrumbs-background-color")).toBe(
            role(root, "surface-raised"),
        );
    });

    it("never takes a colour from the IDE", () => {
        for (const name of IDE_VARIABLES) {
            document.documentElement.style.setProperty(name, IDE_COLOUR);
        }
        const { canvas } = instance({ "data-bpmn-theme": "dark" });
        const fitButton = canvas.querySelector<HTMLElement>(".fit-viewport-button")!;
        const palette = ["a0", "a10", "a20", "a30", "a40", "a50", "a60", "a70"].map((step) =>
            variable(canvas, `--dt-surface-${step}`),
        );

        expect([
            getComputedStyle(canvas).backgroundColor,
            paint(canvas, "default").fill,
            paint(canvas, "default").stroke,
            paint(canvas, "label", "text").fill,
            getComputedStyle(fitButton, "::after").backgroundColor,
            variable(canvas, "--dt-color-red-a10"),
            variable(canvas, "--dt-color-blue-a50"),
            ...palette,
        ]).not.toContain(IDE_COLOUR);
    });

    it("gives a light instance inside a dark one the light canvas", () => {
        const dark = instance({ "data-bpmn-theme": "dark" });
        const light = instance({ "data-bpmn-theme": "light" }, dark.canvas);
        const library = instance({});

        expect(getComputedStyle(light.canvas).backgroundColor).toBe("rgba(0, 0, 0, 0)");
        expect(variable(light.canvas, "--element-selected-outline-secondary-stroke-color")).toBe(
            variable(library.canvas, "--element-selected-outline-secondary-stroke-color"),
        );
        expect(paint(light.canvas, "default")).toEqual({
            fill: DEFAULT_FILL,
            stroke: DEFAULT_STROKE,
        });
    });

    // A theme may give light its own plot and text; bpmn-js's light paint stays as drawn.
    it("leaves a light instance inside a dark one in bpmn-js's paint under a theme", () => {
        const theme = document.createElement("style");
        theme.textContent =
            "[data-bpmn-theme] { --modeler-plot: rgb(238, 238, 238); --modeler-text: rgb(10, 10, 10); }";
        document.head.append(theme);
        mounted.push(theme);
        const dark = instance({ "data-bpmn-theme": "dark" });
        const light = instance({ "data-bpmn-theme": "light" }, dark.canvas);

        expect(paint(light.canvas, "default")).toEqual({
            fill: DEFAULT_FILL,
            stroke: DEFAULT_STROKE,
        });
        expect(paint(light.canvas, "default", "text").fill).toBe(DEFAULT_STROKE);
    });

    it.each(["light", "dark"])("raises the canvas lines for high contrast in %s", (theme) => {
        const { root, canvas } = instance({
            "data-bpmn-theme": theme,
            "data-bpmn-contrast": "high",
        });

        expect(variable(canvas, "--breadcrumbs-border-color")).toBe(role(root, "text"));
    });

    it.each([
        ["light", "normal"],
        ["dark", "normal"],
        ["light", "high"],
        ["dark", "high"],
    ])("keeps the %s canvas readable at %s contrast", (theme, contrast) => {
        const { root, canvas } = instance({
            "data-bpmn-theme": theme,
            "data-bpmn-contrast": contrast,
        });
        const background = role(root, "canvas");
        const { stroke } = paint(canvas, "default");

        expect(contrastRatio(stroke, background)).toBeGreaterThanOrEqual(HIGH_CONTRAST_TEXT);
        expect(
            contrastRatio(paint(canvas, "default", "text").fill, background),
        ).toBeGreaterThanOrEqual(HIGH_CONTRAST_TEXT);
        expect(
            contrastRatio(variable(canvas, "--element-selected-outline-stroke-color"), background),
        ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
    });

    // In light the tooltip is bpmn-io's own (checked above); dark has its own colours to keep legible.
    it.each(["normal", "high"])(
        "keeps the dark error tooltip legible at its resting opacity at %s contrast",
        (contrast) => {
            const { root, canvas } = instance({
                "data-bpmn-theme": "dark",
                "data-bpmn-contrast": contrast,
            });
            const behind = role(root, "canvas");
            const text = blended(
                variable(canvas, "--tooltip-error-color"),
                ERROR_TOOLTIP_OPACITY,
                behind,
            );
            const surface = blended(
                variable(canvas, "--tooltip-error-background-color"),
                ERROR_TOOLTIP_OPACITY,
                behind,
            );

            expect(contrastRatio(text, surface)).toBeGreaterThanOrEqual(
                WCAG_AA_NORMAL_TEXT_CONTRAST,
            );
        },
    );
});
