// The DRD canvas over the neutral roles: the package's theme sheet with dmn-js, in Chromium.
// The diff sheet loads first, so a tie in specificity with the canvas mapping would hide its overrides.
import "./diff.css";
import "./themes.css";

import { afterEach, describe, expect, it } from "vitest";

import { createModeler } from "../composition/createModeler";
import { decisionXml } from "../diff/__fixtures__/diffXml";
import type { DmnModelerHandle } from "../modeler/port/publicApi";

const DEFAULT_FILL = "rgb(255, 255, 255)";
const DEFAULT_STROKE = "rgb(34, 36, 42)";
const USER_FILL = "rgb(187, 222, 251)";
const IDE_COLOUR = "rgb(1, 2, 3)";

const DRD_VARIABLES = [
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
    "--drill-down-overlay-background-color",
    "--drill-down-overlay-color",
];

const IDE_VARIABLES = [
    "--vscode-editor-background",
    "--vscode-editorWidget-background",
    "--vscode-input-background",
    "--vscode-editor-foreground",
    "--vscode-errorForeground",
    "--vscode-textLink-foreground",
    "--vscode-charts-green",
    "--vscode-charts-yellow",
];

const SHAPES = `
    <svg width="400" height="200">
        <g class="djs-shape" data-kind="default"><g class="djs-visual">
            <rect style="fill: white; stroke: rgb(34, 36, 42)"></rect>
            <text style="fill: rgb(34, 36, 42)">Decision</text>
        </g></g>
        <g class="djs-shape" data-kind="user"><g class="djs-visual">
            <rect style="fill: ${USER_FILL}; stroke: rgb(30, 136, 229)"></rect>
        </g></g>
        <g class="djs-shape connect-ok" data-kind="connect-ok"><g class="djs-visual">
            <rect style="fill: white; stroke: rgb(34, 36, 42)"></rect>
        </g></g>
        <g class="djs-element djs-shape attach-ok" data-kind="attach-ok"><g class="djs-visual">
            <rect style="fill: white; stroke: rgb(34, 36, 42)"></rect>
        </g></g>
    </svg>`;

const mounted: HTMLElement[] = [];
const modelers: DmnModelerHandle[] = [];

afterEach(() => {
    modelers.splice(0).forEach((modeler) => modeler.destroy());
    mounted.splice(0).forEach((node) => node.remove());
    for (const name of IDE_VARIABLES) document.documentElement.style.removeProperty(name);
});

function instance(attributes: Record<string, string>, parent: HTMLElement = document.body) {
    const root = document.createElement("div");
    for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
    root.innerHTML = `
        <div class="dmn-js-parent">
            <div class="dmn-drd-container bio-theme-parent">
                <div class="djs-container djs-parent bio-theme-parent">${SHAPES}</div>
            </div>
        </div>`;
    parent.append(root);
    if (parent === document.body) mounted.push(root);
    return { root, canvas: root.querySelector<HTMLElement>(".djs-container")! };
}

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

function paint(canvas: HTMLElement, kind: string, part = "rect") {
    const style = getComputedStyle(canvas.querySelector(`[data-kind="${kind}"] ${part}`)!);
    return { fill: style.fill, stroke: style.stroke };
}

/** The DRD as the package's modeler exports it, created in `theme`. */
async function exportedDrd(theme: "light" | "dark"): Promise<string> {
    const container = document.createElement("div");
    container.style.cssText = "position: relative; width: 800px; height: 500px;";
    const panelParent = document.createElement("div");
    document.body.append(container, panelParent);
    mounted.push(container, panelParent);
    const modeler = await createModeler(container, {
        propertiesPanel: { parent: panelParent },
        theme,
    });
    modelers.push(modeler);
    await modeler.loadDiagram(decisionXml());
    // The handle exports XML only; the dmn-js instance behind it holds the DRD's SVG export.
    const dmnJs = (modeler as unknown as { modeler: { getActiveViewer(): unknown } }).modeler;
    const drd = dmnJs.getActiveViewer() as { saveSVG(): Promise<{ svg: string }> };
    const { svg } = await drd.saveSVG();
    // dmn-js and the grid end their ids with a random part, which differs between two instances.
    return svg
        .replace(/-[0-9a-z]{16,}\b/g, "-id")
        .replace(/djs-grid-pattern-\d+/g, "djs-grid-pattern");
}

describe("the neutral DRD canvas", () => {
    it.each(DRD_VARIABLES)("draws %s in light exactly as dmn-js does", (name) => {
        const light = instance({ "data-dmn-theme": "light" });
        const library = instance({});

        expect(variable(light.canvas, name)).toBe(variable(library.canvas, name));
    });

    it("keeps dmn-js's own paint and a transparent canvas in light", () => {
        const { canvas } = instance({ "data-dmn-theme": "light" });

        expect(paint(canvas, "default")).toEqual({ fill: DEFAULT_FILL, stroke: DEFAULT_STROKE });
        expect(getComputedStyle(canvas).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    });

    it("draws the dark canvas, its shapes and labels from the roles", () => {
        const { root, canvas } = instance({ "data-dmn-theme": "dark" });

        expect(getComputedStyle(canvas).backgroundColor).toBe(role(root, "canvas"));
        expect(paint(canvas, "default")).toEqual({
            fill: role(root, "plot"),
            stroke: role(root, "text"),
        });
        expect(paint(canvas, "default", "text").fill).toBe(role(root, "text"));
        expect(paint(canvas, "user").fill).toBe(USER_FILL);
        expect(paint(canvas, "connect-ok")).toEqual({
            fill: variable(canvas, "--shape-connect-allowed-fill-color"),
            stroke: role(root, "text"),
        });
        expect(paint(canvas, "attach-ok")).toEqual({
            fill: role(root, "plot"),
            stroke: variable(canvas, "--shape-attach-allowed-stroke-color"),
        });
    });

    it("never takes a colour from the IDE", () => {
        for (const name of IDE_VARIABLES) {
            document.documentElement.style.setProperty(name, IDE_COLOUR);
        }
        const { canvas } = instance({ "data-dmn-theme": "dark" });

        expect([
            getComputedStyle(canvas).backgroundColor,
            paint(canvas, "default").fill,
            paint(canvas, "default").stroke,
            variable(canvas, "--dt-surface-a0"),
            variable(canvas, "--dt-surface-a10"),
            variable(canvas, "--dt-surface-a70"),
            variable(canvas, "--dt-color-blue-a50"),
        ]).not.toContain(IDE_COLOUR);
    });

    it("hands the simulation its colours from the roles", () => {
        const { canvas } = instance({ "data-dmn-theme": "dark" });
        expect([
            variable(canvas, "--dmn-sim-success"),
            variable(canvas, "--dmn-sim-warning-soft"),
        ]).toEqual([
            variable(canvas, "--modeler-success"),
            variable(canvas, "--modeler-warning-surface"),
        ]);
    });

    it("gives a light instance inside a dark one the light canvas", () => {
        const dark = instance({ "data-dmn-theme": "dark" });
        const light = instance({ "data-dmn-theme": "light" }, dark.canvas);
        const library = instance({});

        expect(getComputedStyle(light.canvas).backgroundColor).toBe("rgba(0, 0, 0, 0)");
        expect(variable(light.canvas, "--element-selected-outline-secondary-stroke-color")).toBe(
            variable(library.canvas, "--element-selected-outline-secondary-stroke-color"),
        );
    });

    it.each(["light", "dark"])("keeps the diff pane's outline drill-down in %s", (theme) => {
        const { root, canvas } = instance({ "data-dmn-theme": theme });
        root.classList.add("dmn-diff");

        expect(variable(canvas, "--drill-down-overlay-background-color")).toBe("rgba(0, 0, 0, 0)");
        expect(variable(canvas, "--drill-down-overlay-color")).toBe(role(root, "text"));
    });

    it("exports the same DRD whether it draws light or dark", async () => {
        const [light, dark] = await Promise.all([exportedDrd("light"), exportedDrd("dark")]);

        expect(dark).toBe(light);
        expect(light).not.toMatch(/var\(|--modeler-|data-dmn-/);
    });
});
