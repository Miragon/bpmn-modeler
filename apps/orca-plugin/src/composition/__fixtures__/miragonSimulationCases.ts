import { createModeler, type DmnModelerHandle } from "@miragon/dmn-modeler";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

const WHITE = "rgb(255, 255, 255)";
const FLAECHE_HOCH = { light: WHITE, dark: "rgb(47, 47, 47)" };
const INTERAKTION = { light: "rgb(51, 93, 229)", dark: "rgb(107, 138, 255)" };
const BLAU = "rgb(51, 93, 229)";

type Mode = "light" | "dark";

/** One decision fed by one input data, so the DRD can be simulated. */
const DECISION = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" xmlns:dmndi="https://www.omg.org/spec/DMN/20191111/DMNDI/" xmlns:dc="http://www.omg.org/spec/DMN/20180521/DC/" xmlns:di="http://www.omg.org/spec/DMN/20180521/DI/" id="Definitions_1" name="Shipping" namespace="http://camunda.org/schema/1.0/dmn">
  <decision id="Decision_1" name="Choose carrier">
    <informationRequirement id="IR_1"><requiredInput href="#Input_1" /></informationRequirement>
    <decisionTable id="Table_1" hitPolicy="FIRST">
      <input id="In_A" label="Country"><inputExpression id="Expr_A" typeRef="string"><text>country</text></inputExpression></input>
      <output id="Out_X" label="Carrier" name="carrier" typeRef="string" />
      <rule id="R1"><inputEntry id="R1_A"><text>"DE"</text></inputEntry><outputEntry id="R1_X"><text>"DHL"</text></outputEntry></rule>
    </decisionTable>
  </decision>
  <inputData id="Input_1" name="country" />
  <dmndi:DMNDI><dmndi:DMNDiagram id="DRD_1">
    <dmndi:DMNShape id="Shape_1" dmnElementRef="Decision_1"><dc:Bounds height="80" width="180" x="160" y="80" /></dmndi:DMNShape>
    <dmndi:DMNShape id="Shape_2" dmnElementRef="Input_1"><dc:Bounds height="45" width="125" x="187" y="260" /></dmndi:DMNShape>
    <dmndi:DMNEdge id="Edge_1" dmnElementRef="IR_1"><di:waypoint x="250" y="260" /><di:waypoint x="250" y="160" /></dmndi:DMNEdge>
  </dmndi:DMNDiagram></dmndi:DMNDI>
</definitions>`;

const mounted: HTMLElement[] = [];
const modelers: DmnModelerHandle[] = [];

async function simulateDrd(mode: Mode) {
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
    const simulate = container.querySelector<HTMLElement>(".modeler-simulate")!;
    await userEvent.click(simulate);
    await userEvent.type(
        container.querySelector<HTMLInputElement>(".dmn-simulation-bar input")!,
        "DE",
    );
    await expect
        .poll(() => container.querySelector(".dmn-sim-badge"), { timeout: 3000 })
        .toBeTruthy();
    const style = (selector: string) => getComputedStyle(container.querySelector(selector)!);
    return { simulate: getComputedStyle(simulate), style };
}

/** The Miragon look of the decision simulation, in one order of the theme and the package's sheets. */
export function describeMiragonSimulation(order: string): void {
    afterEach(async () => {
        await userEvent.unhover(document.body);
        modelers.splice(0).forEach((modeler) => modeler.destroy());
        mounted.splice(0).forEach((element) => element.remove());
    });

    describe(`the Miragon decision simulation ${order}`, () => {
        it.each(["light", "dark"] as const)(
            "draws the result as a chip outlined in the interaction colour in %s",
            async (mode) => {
                const { style } = await simulateDrd(mode);
                const badge = style(".dmn-sim-badge");

                expect([badge.backgroundColor, badge.borderTopColor, badge.borderTopStyle]).toEqual(
                    [FLAECHE_HOCH[mode], INTERAKTION[mode], "solid"],
                );
                expect(badge.fontFamily).toMatch(/Geist Mono/);
            },
        );

        it.each(["light", "dark"] as const)(
            "outlines the fired decision in the interaction colour, unfilled, in %s",
            async (mode) => {
                const { style } = await simulateDrd(mode);
                const shape = style(".djs-element.dmn-sim-fired .djs-visual > :first-child");

                expect(shape.stroke).toBe(INTERAKTION[mode]);
                expect(shape.fill).toMatch(/^rgba\(0, 0, 0, 0\)$|^transparent$/);
            },
        );

        it.each(["light", "dark"] as const)(
            "fills a running Simulate with the brand blue in %s",
            async (mode) => {
                const { simulate } = await simulateDrd(mode);

                expect([simulate.backgroundColor, simulate.color]).toEqual([BLAU, WHITE]);
            },
        );
    });
}
