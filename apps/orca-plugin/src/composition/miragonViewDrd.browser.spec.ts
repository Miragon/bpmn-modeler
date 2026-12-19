// The DMN way back to the DRD in the Miragon look, in Orca's own load order: the theme before the package.
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";
import "@miragon/dmn-modeler";

import { createModeler, type DmnModelerHandle } from "@miragon/dmn-modeler";
import { afterEach, describe, expect, it } from "vitest";

const TEXT = { light: "rgb(29, 29, 29)", dark: "rgb(255, 255, 255)" };

const DECISION = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" xmlns:dmndi="https://www.omg.org/spec/DMN/20191111/DMNDI/" xmlns:dc="http://www.omg.org/spec/DMN/20180521/DC/" id="Definitions_1" name="Shipping" namespace="http://camunda.org/schema/1.0/dmn">
  <decision id="Decision_1" name="Choose carrier">
    <decisionTable id="Table_1">
      <input id="In_A" label="Country"><inputExpression id="Expr_A" typeRef="string"><text>country</text></inputExpression></input>
      <output id="Out_X" label="Carrier" name="carrier" typeRef="string" />
    </decisionTable>
  </decision>
  <decision id="Decision_2" name="Surcharge">
    <literalExpression id="Literal_2"><text>weight * 0.5</text></literalExpression>
  </decision>
  <businessKnowledgeModel id="BKM_1" name="Rate">
    <encapsulatedLogic id="Logic_1"><literalExpression id="Literal_BKM"><text>1.2</text></literalExpression></encapsulatedLogic>
  </businessKnowledgeModel>
  <dmndi:DMNDI><dmndi:DMNDiagram id="DRD_1"><dmndi:DMNShape id="Shape_1" dmnElementRef="Decision_1"><dc:Bounds height="80" width="180" x="160" y="80" /></dmndi:DMNShape></dmndi:DMNDiagram></dmndi:DMNDI>
</definitions>`;

const mounted: HTMLElement[] = [];
const modelers: DmnModelerHandle[] = [];

afterEach(() => {
    modelers.splice(0).forEach((modeler) => modeler.destroy());
    mounted.splice(0).forEach((node) => node.remove());
});

type ViewType = "decisionTable" | "literalExpression" | "boxedExpression";

async function viewDrdButton(mode: "light" | "dark", type: ViewType = "decisionTable") {
    const container = document.createElement("div");
    container.style.cssText = "position: relative; width: 900px; height: 500px;";
    const panelParent = document.createElement("div");
    document.body.append(container, panelParent);
    mounted.push(container, panelParent);
    const modeler = await createModeler(container, {
        propertiesPanel: { parent: panelParent },
        theme: mode,
    });
    modelers.push(modeler);
    await modeler.loadDiagram(DECISION);
    await modeler.openView(modeler.getViews().find((view) => view.type === type)!);
    await expect.poll(() => container.querySelector(".dmn-view-drd button")).toBeTruthy();
    return container.querySelector<HTMLButtonElement>(".dmn-view-drd button")!;
}

describe("the Miragon DMN way back to the DRD", () => {
    it.each(["light", "dark"] as const)(
        "names the DRD in the text colour and Geist on an island, %s",
        async (mode) => {
            const button = await viewDrdButton(mode);

            expect(button).toHaveAccessibleName("View DRD: Shipping");
            expect(getComputedStyle(button)).toMatchObject({ color: TEXT[mode] });
            expect(getComputedStyle(button).fontFamily).toMatch(/^"Geist Variable"/);
            expect(getComputedStyle(button.parentElement!).borderTopLeftRadius).toBe("12px");
        },
    );

    // Each view container sets its own font; the button keeps the island's.
    it.each(["literalExpression", "boxedExpression"] as const)(
        "keeps Geist at the island's size in the %s view",
        async (type) => {
            const button = await viewDrdButton("light", type);

            expect(getComputedStyle(button).fontFamily).toMatch(/^"Geist Variable"/);
            expect(getComputedStyle(button).fontSize).toBe("13px");
        },
    );
});
