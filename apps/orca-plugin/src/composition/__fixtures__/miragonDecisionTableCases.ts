import { createDiffViewer, createModeler, type DmnModelerHandle } from "@miragon/dmn-modeler";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

const WHITE = "rgb(255, 255, 255)";
const PLOT = { light: WHITE, dark: "rgb(29, 29, 29)" };
const FLAECHE_HOCH = { light: WHITE, dark: "rgb(47, 47, 47)" };
const LINIE = { light: "rgb(230, 226, 226)", dark: "rgb(70, 70, 70)" };
const TEXT = { light: "rgb(29, 29, 29)", dark: WHITE };
const TEXT_LEISE = { light: "rgb(107, 102, 102)", dark: "rgb(187, 187, 187)" };
const HOVER = { light: "rgb(238, 241, 253)", dark: "rgb(56, 56, 56)" };
const INTERAKTION = { light: "rgb(51, 93, 229)", dark: "rgb(107, 138, 255)" };
/** `--cd-ui-linie` in the brand's high contrast. */
const LINIE_HIGH_CONTRAST = "rgb(143, 138, 138)";
/** WCAG AA for normal text; the contrast helper comes from the spec, outside this workspace. */
const WCAG_AA_NORMAL_TEXT_CONTRAST = 4.5;

type Mode = "light" | "dark";

/** Two rules, one cell in a non-default expression language, and a literal expression decision. */
const DECISION = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" xmlns:dmndi="https://www.omg.org/spec/DMN/20191111/DMNDI/" xmlns:dc="http://www.omg.org/spec/DMN/20180521/DC/" id="Definitions_1" name="Shipping" namespace="http://camunda.org/schema/1.0/dmn">
  <decision id="Decision_1" name="Choose carrier">
    <decisionTable id="Table_1" hitPolicy="FIRST">
      <input id="In_A" label="Country"><inputExpression id="Expr_A" typeRef="string"><text>country</text></inputExpression></input>
      <output id="Out_X" label="Carrier" name="carrier" typeRef="string" />
      <rule id="R1"><inputEntry id="R1_A" expressionLanguage="javascript"><text>"DE"</text></inputEntry><outputEntry id="R1_X"><text>"DHL"</text></outputEntry></rule>
      <rule id="R2"><inputEntry id="R2_A"><text>"AT"</text></inputEntry><outputEntry id="R2_X"><text>"DPD"</text></outputEntry></rule>
    </decisionTable>
  </decision>
  <decision id="Decision_2" name="Surcharge">
    <variable id="Var_2" name="surcharge" typeRef="number" />
    <literalExpression id="Literal_2"><text>weight * 0.5</text></literalExpression>
  </decision>
  <dmndi:DMNDI><dmndi:DMNDiagram id="DRD_1"><dmndi:DMNShape id="Shape_1" dmnElementRef="Decision_1"><dc:Bounds height="80" width="180" x="160" y="80" /></dmndi:DMNShape><dmndi:DMNShape id="Shape_2" dmnElementRef="Decision_2"><dc:Bounds height="80" width="180" x="400" y="80" /></dmndi:DMNShape></dmndi:DMNDiagram></dmndi:DMNDI>
</definitions>`;

const mounted: HTMLElement[] = [];
const modelers: DmnModelerHandle[] = [];
const disposers: Array<() => void> = [];

function mount(): HTMLElement {
    const container = document.createElement("div");
    container.style.cssText = "position: relative; width: 900px; height: 500px;";
    document.body.append(container);
    mounted.push(container);
    return container;
}

function inspect(container: HTMLElement) {
    const element = (selector: string) => container.querySelector<HTMLElement>(selector)!;
    return { container, element, style: (selector: string) => getComputedStyle(element(selector)) };
}

async function openView(
    attributes: { mode: Mode; contrast?: "high" },
    viewType: "decisionTable" | "literalExpression" = "decisionTable",
) {
    const container = mount();
    const panelParent = mount();
    const modeler = await createModeler(container, {
        propertiesPanel: { parent: panelParent },
        theme: attributes.mode,
        contrast: attributes.contrast ?? "normal",
    });
    modelers.push(modeler);
    await modeler.loadDiagram(DECISION);
    await modeler.openView(modeler.getViews().find((view) => view.type === viewType)!);
    await expect
        .poll(() =>
            container.querySelector(
                ".tjs-table tbody td, .dmn-literal-expression-container .textarea",
            ),
        )
        .toBeTruthy();
    return inspect(container);
}

const openTable = (attributes: { mode: Mode; contrast?: "high" }) => openView(attributes);

/** The read-only table of a DMN diff pane. */
async function openDiffTable(mode: Mode) {
    const container = mount();
    const viewer = createDiffViewer(container, { theme: mode });
    disposers.push(() => viewer.destroy());
    await viewer.importXML(DECISION);
    await viewer.openView("Decision_1");
    await expect.poll(() => container.querySelector(".tjs-table tbody td")).toBeTruthy();
    return inspect(container);
}

/** The decision table in the Miragon look, for one load order of the theme and the package sheets. */
export function describeMiragonDecisionTable(
    order: string,
    contrastRatio: (foreground: string, background: string) => number,
): void {
    describe(`the Miragon decision table ${order}`, () => {
        afterEach(() => {
            modelers.splice(0).forEach((modeler) => modeler.destroy());
            disposers.splice(0).forEach((dispose) => dispose());
            mounted.splice(0).forEach((node) => node.remove());
        });

        it.each(["light", "dark"] as const)(
            "lays the rows and the header on the plot without zebra stripes, %s",
            async (mode) => {
                const { style } = await openTable({ mode });

                expect(style(".tjs-table").backgroundColor).toBe(PLOT[mode]);
                expect(style("tbody tr:nth-child(2)").backgroundColor).toBe(PLOT[mode]);
                expect(style("thead th.input-cell").backgroundColor).toBe(PLOT[mode]);
                expect(style("tbody td.input-cell").color).toBe(TEXT[mode]);
            },
        );

        it.each(["light", "dark"] as const)(
            "raises the properties box and sets the name in 16px semibold, %s",
            async (mode) => {
                const { style } = await openTable({ mode });

                expect(style(".decision-table-properties").backgroundColor).toBe(
                    FLAECHE_HOCH[mode],
                );
                expect(style(".decision-table-properties").borderTopColor).toBe(LINIE[mode]);
                expect([
                    style(".decision-table-name").fontSize,
                    style(".decision-table-name").fontWeight,
                ]).toEqual(["16px", "600"]);
            },
        );

        it.each(["light", "dark"] as const)(
            "quiets the rule numbers and badges, and frames the cell the caret is in, %s",
            async (mode) => {
                const { element, style } = await openTable({ mode });

                expect(style("th.index-column").color).toBe(TEXT_LEISE[mode]);
                expect(style("td.rule-index").color).toBe(TEXT_LEISE[mode]);
                expect(style(".dmn-expression-language").backgroundColor).toBe(HOVER[mode]);
                expect(style(".dmn-expression-language").color).toBe(TEXT[mode]);
                expect(style(".add-input .action-icon").backgroundColor).toBe(TEXT_LEISE[mode]);
                expect(style(".add-input .action-icon").color).toBe(PLOT[mode]);

                await userEvent.click(element("tbody tr:nth-child(2) td.output-cell"));
                await expect
                    .poll(() => style("tbody td.selected").boxShadow)
                    .toContain(`${INTERAKTION[mode]} 0px 0px 0px 2px inset`);

                // dmn-js keeps the cell selected after the caret leaves it.
                (document.activeElement as HTMLElement).blur();
                await expect.poll(() => style("tbody td.selected").boxShadow).toBe("none");
            },
        );

        it("sets the chrome in Geist and every FEEL cell in Geist Mono, the diff's read-only ones too", async () => {
            const modelerTable = await openTable({ mode: "light" });
            const diffTable = await openDiffTable("light");

            expect(modelerTable.style(".dmn-decision-table-container").fontFamily).toMatch(
                /^"Geist Variable"/,
            );
            expect(modelerTable.style("tbody td.input-cell .cell-editor").fontFamily).toMatch(
                /^"Geist Mono Variable"/,
            );
            expect(diffTable.style("tbody td.output-cell").fontFamily).toMatch(
                /^"Geist Mono Variable"/,
            );
        });

        it("draws high contrast edges and floating controls without a shadow", async () => {
            const { container, element, style } = await openTable({
                mode: "dark",
                contrast: "high",
            });
            await userEvent.hover(element("tbody tr:nth-child(1) td.input-cell"));
            const badge = style(".dmn-expression-language");
            expect(contrastRatio(badge.color, badge.backgroundColor)).toBeGreaterThanOrEqual(
                WCAG_AA_NORMAL_TEXT_CONTRAST,
            );
            expect(badge.boxShadow).toContain(`${INTERAKTION.dark} 0px 0px 0px 1px inset`);

            element("tbody tr:nth-child(2) td.input-cell").dispatchEvent(
                new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
            );
            await expect.poll(() => container.querySelector(".context-menu")).toBeTruthy();

            expect(style(".decision-table-properties").borderTopColor).toBe(LINIE_HIGH_CONTRAST);
            expect(style(".context-menu").boxShadow).toBe("none");
            // A menu takes the design system's `md` radius, not the 16px `lg` dmn-js's surfaces read.
            expect(style(".context-menu").borderTopLeftRadius).toBe("12px");
        });

        it.each(["light", "dark"] as const)(
            "raises the literal expression's properties and lays its text on the plot, %s",
            async (mode) => {
                const { element, style } = await openView({ mode }, "literalExpression");

                expect(style(".decision-properties").backgroundColor).toBe(FLAECHE_HOCH[mode]);
                expect(style(".textarea").backgroundColor).toBe(PLOT[mode]);
                expect(
                    getComputedStyle(element(".dmn-literal-expression-container"))
                        .getPropertyValue("--surface-border-radius")
                        .trim(),
                ).toBe("12px");
            },
        );

        it("lays the table as a plot sheet on a plain ground, no grid behind it", async () => {
            const { element, style } = await openTable({ mode: "light" });

            expect(style(".tjs-table").backgroundColor).toBe(PLOT.light);
            for (
                let node: HTMLElement | null = element(".tjs-table");
                node;
                node = node.parentElement
            ) {
                expect(getComputedStyle(node).backgroundImage, node.className).toBe("none");
            }
        });
    });
}
