// The way back to the DRD in a real modeler, with the package's sheets in its index order.
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import {
    contrastRatio,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
    WCAG_NON_TEXT_CONTRAST,
} from "../../../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";
import { createDiffViewer, createModeler } from "../../../index";
import { decisionXml } from "../../../diff/__fixtures__/diffXml";
import type {
    DmnModelerHandle,
    DmnModelerOptions,
    DmnViewType,
} from "../../../modeler/port/publicApi";

type Mode = "light" | "dark";
type Contrast = "high" | undefined;

const TRANSPARENT = "rgba(0, 0, 0, 0)";
// A business knowledge model opens dmn-js's boxed expression view.
const XML = decisionXml()
    .replace(
        '<inputData id="Input_1" name="Country" />',
        `<inputData id="Input_1" name="Country" />
  <businessKnowledgeModel id="BKM_1" name="Rate">
    <variable id="Var_BKM" name="Rate" />
    <encapsulatedLogic id="Logic_1"><literalExpression id="Literal_BKM"><text>1.2</text></literalExpression></encapsulatedLogic>
  </businessKnowledgeModel>`,
    )
    .replace(
        "</dmndi:DMNDiagram>",
        '<dmndi:DMNShape id="Shape_BKM" dmnElementRef="BKM_1"><dc:Bounds height="46" width="135" x="400" y="260" /></dmndi:DMNShape></dmndi:DMNDiagram>',
    );

const mounted: HTMLElement[] = [];
const disposers: Array<() => void> = [];

afterEach(async () => {
    // diagram-js renders a palette tooltip after its delay even once the modeler is destroyed.
    await userEvent.hover(document.body, { position: { x: 1, y: 1 } });
    disposers.splice(0).forEach((dispose) => dispose());
    mounted.splice(0).forEach((node) => node.remove());
});

function mount(): HTMLElement {
    const node = document.createElement("div");
    node.style.cssText =
        "position: relative; width: 900px; height: 500px; background: var(--modeler-canvas);";
    document.body.append(node);
    mounted.push(node);
    return node;
}

async function openModeler(
    theme: Mode = "light",
    contrast?: Contrast,
    options: Pick<DmnModelerOptions, "onWarning"> = {},
) {
    const container = mount();
    const panelParent = mount();
    const modeler = await createModeler(container, {
        propertiesPanel: { parent: panelParent },
        theme,
        contrast: contrast ?? "normal",
        ...options,
    });
    disposers.push(() => modeler.destroy());
    await modeler.loadDiagram(XML);
    const island = () => container.querySelector<HTMLElement>(".dmn-view-drd");
    return { container, panelParent, modeler, island };
}

async function openView(modeler: DmnModelerHandle, type: DmnViewType, id?: string) {
    const view = modeler.getViews().find((each) => each.type === type && (!id || each.id === id));
    await modeler.openView(view!);
}

/** The button once dmn-js's debounced `views.changed` has reached the facade. */
async function buttonIn(container: HTMLElement): Promise<HTMLButtonElement> {
    await expect.poll(() => container.querySelector(".dmn-view-drd button")).toBeTruthy();
    return container.querySelector<HTMLButtonElement>(".dmn-view-drd button")!;
}

function backdropOf(element: Element): string {
    for (let node: Element | null = element; node; node = node.parentElement) {
        const background = getComputedStyle(node).backgroundColor;
        if (background !== TRANSPARENT) {
            const context = document.createElement("canvas").getContext("2d")!;
            context.fillStyle = node.parentElement ? backdropOf(node.parentElement) : "#fff";
            context.fillRect(0, 0, 1, 1);
            context.fillStyle = background;
            context.fillRect(0, 0, 1, 1);
            const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
            return `rgb(${red}, ${green}, ${blue})`;
        }
    }
    return "rgb(255, 255, 255)";
}

describe("the way back to the DRD", () => {
    it.each([
        ["decision table", "decisionTable", "Decision_1", ".dmn-decision-table-container"],
        [
            "literal expression",
            "literalExpression",
            "Decision_2",
            ".dmn-literal-expression-container",
        ],
        ["boxed expression", "boxedExpression", "BKM_1", ".dmn-boxed-expression-container"],
    ] as const)(
        "leads back from the open %s, named by the DRD, instead of dmn-js's View DRD",
        async (_, type, id, viewContainer) => {
            const { container, modeler } = await openModeler();
            await openView(modeler, type, id);
            const button = await buttonIn(container);
            const island = button.parentElement!;

            expect(island.nextElementSibling).toBe(container.querySelector(viewContainer));
            expect(island.parentElement!.firstElementChild).toBe(island);
            // The sheet positions the island against dmn-js's own parent of the views.
            expect(island.parentElement!.classList).toContain("dmn-js-parent");
            expect(getComputedStyle(island.parentElement!).position).toBe("relative");
            expect(button).toHaveAccessibleName("View DRD: Shipping");
            expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
            // As wide as its label, not the island's 32px square.
            expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
            expect(container.querySelector(".view-drd")).toBeNull();
            // The island's own type, not the view container's.
            const probe = document.createElement("span");
            probe.style.fontFamily = 'var(--modeler-font, "IBM Plex Sans", sans-serif)';
            container.append(probe);
            expect(getComputedStyle(button)).toMatchObject({
                fontFamily: getComputedStyle(probe).fontFamily,
                fontSize: "13px",
            });
        },
    );

    it("starts flush with the table's left edge, at the view's top", async () => {
        const { container, modeler } = await openModeler();
        await openView(modeler, "decisionTable");
        const island = (await buttonIn(container)).parentElement!.getBoundingClientRect();
        const view = container
            .querySelector(".dmn-decision-table-container")!
            .getBoundingClientRect();
        const table = container.querySelector(".tjs-table-container")!.getBoundingClientRect();

        expect(island.left).toBeCloseTo(table.left, 0);
        expect(island.top).toBeCloseTo(view.top, 0);
    });

    it("keeps the table clear: the island ends above the table and its head", async () => {
        const { container, modeler } = await openModeler();
        await openView(modeler, "decisionTable");
        const islandBottom = (await buttonIn(container)).parentElement!.getBoundingClientRect()
            .bottom;

        for (const selector of [".tjs-table", ".decision-table-properties"]) {
            expect(
                container.querySelector(selector)!.getBoundingClientRect().top,
                selector,
            ).toBeGreaterThanOrEqual(islandBottom);
        }
    });

    it.each(["click", "Enter"] as const)(
        "leads back by %s, selects the decision and focuses the DRD",
        async (gesture) => {
            const { container, modeler, island } = await openModeler();
            await openView(modeler, "decisionTable");
            const button = await buttonIn(container);

            if (gesture === "click") {
                await userEvent.click(button);
            } else {
                button.focus();
                await userEvent.keyboard("{Enter}");
            }

            await expect.poll(() => modeler.isDrdViewActive()).toBe(true);
            await expect.poll(() => island()).toBeNull();
            const selected = modeler
                .getService<{ get(): Array<{ id: string }> }>("selection")
                .get();
            expect(selected.map((element) => element.id)).toEqual(["Decision_1"]);
            expect(modeler.isCanvasFocused()).toBe(true);
        },
    );

    it("stays below the table's context menu", async () => {
        const { container, modeler } = await openModeler();
        await openView(modeler, "decisionTable");
        const island = (await buttonIn(container)).parentElement!;

        await userEvent.click(container.querySelector(".tjs-table tbody td")!, { button: "right" });
        await expect.poll(() => container.querySelector(".context-menu")).toBeTruthy();

        expect(Number(getComputedStyle(island).zIndex)).toBeLessThan(
            Number(getComputedStyle(container.querySelector(".context-menu")!).zIndex),
        );
    });

    it("rings the button when the keyboard reaches it", async () => {
        const { container, modeler } = await openModeler();
        await openView(modeler, "decisionTable");
        const button = await buttonIn(container);

        await userEvent.keyboard("{Shift}");
        button.focus();

        expect(button.matches(":focus-visible")).toBe(true);
        expect(getComputedStyle(button)).toMatchObject({
            outlineStyle: "solid",
            outlineWidth: "2px",
        });
    });

    it("speaks the modeler's language", async () => {
        const { container, modeler } = await openModeler();
        await openView(modeler, "decisionTable");
        await buttonIn(container);

        try {
            await modeler.setLocale("de");

            await expect
                .poll(() => container.querySelector(".dmn-view-drd button")?.textContent)
                .toBe("DRD anzeigen: Shipping");
        } finally {
            await modeler.setLocale("en");
        }
    });

    it("goes back quietly when the modeler is destroyed on the way", async () => {
        const warnings: string[] = [];
        const { container, modeler } = await openModeler("light", undefined, {
            onWarning: (message) => warnings.push(message),
        });
        await openView(modeler, "decisionTable");
        const button = await buttonIn(container);

        button.click();
        modeler.destroy();
        await new Promise((resolve) => setTimeout(resolve, 50));

        expect(warnings).toEqual([]);
    });

    it("leaves the definitions to the panel: no box on the DRD, Name and ID when nothing is selected", async () => {
        const { container, panelParent, modeler } = await openModeler();

        expect(container.querySelector(".dmn-definitions")).toBeNull();
        await expect
            .poll(() =>
                panelParent.querySelector('[data-entry-id="name"] .bio-properties-panel-input'),
            )
            .toBeTruthy();
        expect(panelParent.querySelector('[data-entry-id="id"]')).toBeTruthy();

        const name = panelParent.querySelector<HTMLTextAreaElement>(
            '[data-entry-id="name"] .bio-properties-panel-input',
        )!;
        name.value = "Freight";
        name.dispatchEvent(new Event("input", { bubbles: true }));
        modeler.flushPendingInput();
        await openView(modeler, "decisionTable");

        await expect
            .poll(() => container.querySelector(".dmn-view-drd button")?.textContent)
            .toBe("View DRD: Freight");
    });

    it.each([
        ["light", undefined],
        ["dark", undefined],
        ["light", "high"],
        ["dark", "high"],
    ] as const)(
        "stays legible in %s (contrast %s), also under the pointer",
        async (theme, contrast) => {
            const { container, modeler } = await openModeler(theme, contrast);
            await openView(modeler, "decisionTable");
            const button = await buttonIn(container);
            const icon = button.querySelector<SVGElement>("svg")!;
            const label = button.querySelector<HTMLElement>(".dmn-view-drd__label")!;
            const textOn = (element: Element) =>
                contrastRatio(getComputedStyle(element).color, backdropOf(element));

            expect(textOn(label)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
            expect(
                contrastRatio(getComputedStyle(icon).color, backdropOf(button)),
            ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
            await userEvent.hover(button);
            expect(textOn(label)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
        },
    );

    it("sits in each modeler's own view", async () => {
        const first = await openModeler();
        const second = await openModeler();
        await openView(first.modeler, "decisionTable");
        await openView(second.modeler, "literalExpression");

        expect((await buttonIn(first.container)).closest(".dmn-js-parent")).toBe(
            first.container.querySelector(".dmn-js-parent"),
        );
        expect((await buttonIn(second.container)).closest(".dmn-js-parent")).toBe(
            second.container.querySelector(".dmn-js-parent"),
        );
    });

    it("leaves the DMN diff's table where it was", async () => {
        const container = mount();
        const viewer = createDiffViewer(container, { theme: "light" });
        disposers.push(() => viewer.destroy());
        await viewer.importXML(decisionXml());
        await viewer.openView("Decision_1");
        await expect.poll(() => container.querySelector(".tjs-container")).toBeTruthy();

        expect(container.querySelector(".dmn-view-drd")).toBeNull();
        expect(getComputedStyle(container.querySelector(".tjs-container")!).paddingTop).not.toBe(
            "52px",
        );
    });
});
