// The palette, its tooltip and the context pad over the neutral roles: the in-bundle theme sheet with
// a real bpmn-js modeler, in Chromium.
import "./themes.css";

import Modeler from "bpmn-js/lib/Modeler";
import { CreateAppendAnythingModule } from "bpmn-js-create-append-anything";
import type { ModuleDeclaration } from "didi";
import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it } from "vitest";

import {
    contrastRatio,
    toSrgbChannels,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
} from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

const IDE_COLOUR = "rgb(1, 2, 3)";
const PAGE_COLOUR = "rgb(200, 0, 0)";
const INSET = 12;
const ISLAND_ROW = 40;
const TARGET = 32;
const TOOLTIP_GAP = 8;
/** diagram-js's palette collapse: 46px per entry plus 50px margin. */
const ENTRY_ALLOWANCE = 46;
const COLLAPSE_MARGIN = 50;

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:task id="Task_1" name="Pack order" />
    <bpmn:subProcess id="Sub_1" name="Ship">
      <bpmn:task id="Task_2" name="Label" />
    </bpmn:subProcess>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="300" y="200" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_1_di" bpmnElement="Sub_1" isExpanded="false"><dc:Bounds x="480" y="200" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="Diagram_2">
    <bpmndi:BPMNPlane id="Plane_2" bpmnElement="Sub_1">
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2"><dc:Bounds x="300" y="200" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

type Mode = "light" | "dark" | "high-contrast" | "unthemed";

interface Service {
    get<T>(name: string): T;
}

interface MountedModeler {
    root: HTMLElement;
    modeler: Modeler & Service;
}

const mounted: Array<{ root: HTMLElement; modeler: Modeler }> = [];

afterEach(async () => {
    // A hover left on an entry would render its tooltip into a destroyed canvas.
    await userEvent.unhover(document.body);
    mounted.splice(0).forEach(({ root, modeler }) => {
        modeler.destroy();
        root.remove();
    });
    document.documentElement.removeAttribute("style");
});

async function mountModeler(
    mode: Mode,
    height = 1000,
    additionalModules: ModuleDeclaration[] = [],
): Promise<MountedModeler> {
    const root = document.createElement("div");
    if (mode !== "unthemed") {
        root.setAttribute("data-bpmn-theme", mode === "light" ? "light" : "dark");
    }
    if (mode === "high-contrast") {
        root.setAttribute("data-bpmn-contrast", "high");
    }
    root.style.cssText = `position: relative; width: 1000px; height: ${height}px; color: ${PAGE_COLOUR}`;
    document.body.append(root);
    const modeler = new Modeler({ container: root, additionalModules }) as Modeler & Service;
    mounted.push({ root, modeler });
    await modeler.importXML(XML);
    return { root, modeler };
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
    root.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

/** The colour as sRGB channels, whatever notation `color-mix()` left it in. */
const srgb = (colour: string) => toSrgbChannels(colour);

function offset(element: Element, container: Element): { left: number; top: number } {
    const box = element.getBoundingClientRect();
    const frame = container.getBoundingClientRect();
    return { left: box.left - frame.left, top: box.top - frame.top };
}

const palette = (root: HTMLElement) => query(root, ".djs-palette");
const canvas = (root: HTMLElement) => query(root, ".djs-container");
const entry = (root: HTMLElement, action: string) =>
    query(root, `.djs-palette .entry[data-action="${action}"]`);

describe("the palette island", () => {
    it("sits 12px from the canvas's top and left edge as one column of 32px entries", async () => {
        const { root } = await mountModeler("light");

        expect(offset(palette(root), canvas(root))).toEqual({ left: INSET, top: INSET });
        expect(palette(root).getBoundingClientRect().width).toBe(ISLAND_ROW);
        expect(entry(root, "hand-tool").getBoundingClientRect()).toMatchObject({
            width: TARGET,
            height: TARGET,
        });
        expect(getComputedStyle(palette(root))).toMatchObject({
            paddingTop: "3px",
            borderTopWidth: "1px",
        });
    });

    it("fits Create element's own 46px icon into its target, so nothing overflows the island", async () => {
        const { root } = await mountModeler("light", 1000, [CreateAppendAnythingModule]);
        const target = entry(root, "create").getBoundingClientRect();
        const icon = query(entry(root, "create"), "svg").getBoundingClientRect();

        expect(icon).toMatchObject({
            left: target.left,
            top: target.top,
            width: TARGET,
            height: TARGET,
        });
        expect(palette(root).scrollWidth).toBe(palette(root).clientWidth);
        expect(palette(root).scrollHeight).toBe(palette(root).clientHeight);
    });

    it("scrolls a palette taller than the canvas with a thin scrollbar and never sideways", async () => {
        const { root } = await mountModeler("light");

        expect(getComputedStyle(palette(root))).toMatchObject({
            overflowX: "hidden",
            overflowY: "auto",
            scrollbarWidth: "thin",
        });
    });

    it("grows a second column when diagram-js collapses it", async () => {
        const { root } = await mountModeler("light", 400);

        expect(palette(root).classList).toContain("two-column");
        expect(palette(root).getBoundingClientRect().width).toBe(ISLAND_ROW + TARGET + 2);
    });

    it.each(["light", "dark"] as const)(
        "is opaque and sharp on the raised surface in neutral %s",
        async (mode) => {
            const { root } = await mountModeler(mode);
            const style = getComputedStyle(palette(root));

            expect(srgb(style.backgroundColor)).toEqual(
                srgb(role(root, "--modeler-surface-raised")),
            );
            expect(style.backdropFilter).toBe("none");
            expect(style.borderTopColor).toBe(role(root, "--modeler-line"));
        },
    );

    it("lets the canvas through as much as the theme's chrome opacity says", async () => {
        const { root } = await mountModeler("light");
        root.style.setProperty("--modeler-chrome-opacity", "84%");

        expect(getComputedStyle(palette(root)).backgroundColor).toMatch(/0\.84\)$/);
    });

    it("draws its edge in the text colour under high contrast", async () => {
        const { root } = await mountModeler("high-contrast");

        expect(getComputedStyle(palette(root)).borderTopColor).toBe(role(root, "--modeler-text"));
    });

    it.each(["light", "dark", "high-contrast"] as const)(
        "draws resting glyphs in the text colour and hovered and active ones in the interaction colour in %s",
        async (mode) => {
            const { root, modeler } = await mountModeler(mode);
            const text = role(root, "--modeler-text");
            const interaction = role(root, "--modeler-interaction");

            expect(getComputedStyle(entry(root, "create.start-event")).color).toBe(text);

            await userEvent.hover(entry(root, "create.task"));
            expect(getComputedStyle(entry(root, "create.task")).color).toBe(interaction);

            modeler.get<{ trigger(action: string): void }>("editorActions").trigger("handTool");
            expect(entry(root, "hand-tool").classList).toContain("highlighted-entry");
            expect(getComputedStyle(entry(root, "hand-tool")).color).toBe(interaction);
        },
    );

    it("rings a focused entry inside itself, inside the ring of the active one, wider in high contrast", async () => {
        const { root, modeler } = await mountModeler("light");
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
            outlineColor: role(root, "--modeler-focus"),
        });

        root.setAttribute("data-bpmn-contrast", "high");
        expect(getComputedStyle(lasso)).toMatchObject({
            outlineWidth: "3px",
            outlineOffset: "-3px",
        });

        root.removeAttribute("data-bpmn-contrast");
        modeler.get<{ trigger(action: string): void }>("editorActions").trigger("lassoTool");
        expect(getComputedStyle(lasso).outlineOffset).toBe("-5px");

        root.setAttribute("data-bpmn-contrast", "high");
        expect(lasso.classList).toContain("highlighted-entry");
        expect(getComputedStyle(lasso)).toMatchObject({
            outlineWidth: "3px",
            outlineOffset: "-6px",
        });
    });

    it("starts the sub-process breadcrumbs one inset right of the palette, at its top", async () => {
        const { root, modeler } = await mountModeler("light");
        const canvasService = modeler.get<{
            findRoot(id: string): unknown;
            setRootElement(element: unknown): void;
        }>("canvas");
        canvasService.setRootElement(canvasService.findRoot("Sub_1_plane"));

        const crumbs = query(root, ".bjs-breadcrumbs");
        expect(getComputedStyle(crumbs).display).toBe("flex");
        expect(offset(crumbs, canvas(root))).toEqual({
            left: 2 * INSET + ISLAND_ROW,
            top: INSET,
        });
    });

    // Until token simulation's toggle leaves the top-left corner.
    it("starts the left column below token simulation's toggle while it sits in the corner", async () => {
        const { root, modeler } = await mountModeler("light");
        canvas(root).append(
            Object.assign(document.createElement("div"), { className: "bts-toggle-mode" }),
        );
        const canvasService = modeler.get<{
            findRoot(id: string): unknown;
            setRootElement(element: unknown): void;
        }>("canvas");
        canvasService.setRootElement(canvasService.findRoot("Sub_1_plane"));

        expect(offset(query(root, ".bts-toggle-mode"), canvas(root))).toEqual({
            left: INSET,
            top: INSET,
        });
        expect(offset(palette(root), canvas(root)).top).toBe(INSET + ISLAND_ROW + 8);
        expect(offset(query(root, ".bjs-breadcrumbs"), canvas(root)).top).toBe(
            INSET + ISLAND_ROW + 8,
        );
    });

    it("hides a closed palette instead of leaving an empty island", async () => {
        const { root, modeler } = await mountModeler("light");
        modeler.get<{ close(): void }>("palette").close();

        expect(getComputedStyle(palette(root)).display).toBe("none");
    });

    it("keeps diagram-js's palette for an embedder that themes no instance", async () => {
        const { root } = await mountModeler("unthemed");

        expect(offset(palette(root), canvas(root)).left).toBe(20);
        expect(entry(root, "hand-tool").getBoundingClientRect().width).toBe(46);
    });

    // Token simulation declares its radii on the canvas container too, and keeps them until it is restyled.
    it("leaves token simulation's radii to the library", async () => {
        const { root } = await mountModeler("light");
        root.style.setProperty("--modeler-radius-md", "9px");
        root.style.setProperty("--modeler-radius-lg", "11px");
        const container = getComputedStyle(canvas(root));

        expect(container.getPropertyValue("--button-border-radius").trim()).not.toBe("9px");
        expect(container.getPropertyValue("--surface-border-radius").trim()).not.toBe("11px");
    });

    it("lets no IDE colour reach the palette", async () => {
        document.documentElement.style.setProperty("--vscode-editor-background", IDE_COLOUR);
        document.documentElement.style.setProperty("--vscode-editor-foreground", IDE_COLOUR);
        const { root } = await mountModeler("dark");
        const style = getComputedStyle(palette(root));

        expect([style.backgroundColor, style.borderTopColor]).not.toContain(IDE_COLOUR);
        expect(getComputedStyle(entry(root, "create.task")).color).not.toBe(IDE_COLOUR);
    });
});

describe("the palette tooltip", () => {
    async function hoverHandTool(mode: Mode): Promise<{ root: HTMLElement; tooltip: HTMLElement }> {
        const { root } = await mountModeler(mode, ENTRY_ALLOWANCE * 30 + COLLAPSE_MARGIN);
        await userEvent.hover(entry(root, "hand-tool"));
        await expect.poll(() => root.querySelector(".djs-hover-tooltip")).not.toBeNull();
        return { root, tooltip: query(root, ".djs-hover-tooltip") };
    }

    it("stands 8px right of a one-column island, with its shortcut, on the small radius", async () => {
        const { root, tooltip } = await hoverHandTool("light");

        expect(palette(root).classList).not.toContain("two-column");
        expect(
            tooltip.getBoundingClientRect().left - palette(root).getBoundingClientRect().right,
        ).toBeCloseTo(TOOLTIP_GAP, 0);
        expect(tooltip.querySelector(".djs-palette-tooltip-shortcut")).not.toBeNull();
        expect(getComputedStyle(tooltip).borderTopLeftRadius).toBe("2px");
    });

    it.each(["light", "dark", "high-contrast"] as const)(
        "keeps its label readable in %s",
        async (mode) => {
            const { tooltip } = await hoverHandTool(mode);
            const style = getComputedStyle(tooltip);

            expect(contrastRatio(style.color, style.backgroundColor)).toBeGreaterThanOrEqual(
                WCAG_AA_NORMAL_TEXT_CONTRAST,
            );
        },
    );
});

describe("the context pad", () => {
    it.each(["light", "dark", "high-contrast"] as const)(
        "keeps bpmn-io's pad on the raised surface, its icons in the text colour, in %s",
        async (mode) => {
            const { root, modeler } = await mountModeler(mode);
            const registry = modeler.get<{ get(id: string): unknown }>("elementRegistry");
            modeler
                .get<{ select(element: unknown): void }>("selection")
                .select(registry.get("Task_1"));
            const padEntry = query(root, ".djs-context-pad.open .entry");

            expect(padEntry.getBoundingClientRect().width).toBe(22);
            expect(getComputedStyle(padEntry).backgroundColor).toBe(
                role(root, "--modeler-surface-raised"),
            );
            expect(getComputedStyle(padEntry).color).toBe(role(root, "--modeler-text"));

            await userEvent.hover(padEntry);
            expect(getComputedStyle(padEntry).backgroundColor).toBe(role(root, "--modeler-hover"));
        },
    );
});
