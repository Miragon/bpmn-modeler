import { afterEach, describe, expect, it, vi } from "vitest";

import { createModeler } from "./createModeler";
import type { DmnModelerHandle, DmnViewType } from "../modeler/port/publicApi";

const DECISIONS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" xmlns:dmndi="https://www.omg.org/spec/DMN/20191111/DMNDI/" xmlns:dc="http://www.omg.org/spec/DMN/20180521/DC/" id="Definitions_1" name="D" namespace="http://camunda.org/schema/1.0/dmn">
  <decision id="Decision_T" name="Table">
    <decisionTable id="DecisionTable_1">
      <input id="Input_1"><inputExpression id="InputExpression_1" typeRef="string"><text>a</text></inputExpression></input>
      <output id="Output_1" typeRef="string" />
      <rule id="Rule_1"><inputEntry id="UnaryTests_1"><text>"x"</text></inputEntry><outputEntry id="LiteralExpression_1"><text>"y"</text></outputEntry></rule>
    </decisionTable>
  </decision>
  <decision id="Decision_L" name="Literal">
    <variable id="Var_L" name="lit" typeRef="number" />
    <literalExpression id="Literal_L"><text>1 + 2</text></literalExpression>
  </decision>
  <businessKnowledgeModel id="BKM_1" name="Bkm">
    <encapsulatedLogic id="Fn_1">
      <literalExpression id="BoxedLit_1"><text>1</text></literalExpression>
    </encapsulatedLogic>
  </businessKnowledgeModel>
</definitions>`;

interface CommandStack {
    undo(): void;
    redo(): void;
}

const modelers: DmnModelerHandle[] = [];
const mounts: HTMLElement[] = [];

async function openView(type: DmnViewType): Promise<{
    modeler: DmnModelerHandle;
    container: HTMLElement;
}> {
    const container = document.createElement("div");
    container.style.cssText = "position: relative; width: 800px; height: 500px;";
    const panelParent = document.createElement("div");
    document.body.append(container, panelParent);
    mounts.push(container, panelParent);
    const modeler = await createModeler(container, { propertiesPanel: { parent: panelParent } });
    modelers.push(modeler);
    await modeler.loadDiagram(DECISIONS_XML);
    await modeler.openView(modeler.getViews().find((view) => view.type === type)!);
    return { modeler, container };
}

afterEach(() => {
    modelers.splice(0).forEach((modeler) => modeler.destroy());
    mounts.splice(0).forEach((mount) => mount.remove());
});

describe("the command stack of an open DMN view (real dmn-js)", () => {
    it.each<DmnViewType>(["drd", "decisionTable", "literalExpression", "boxedExpression"])(
        "undoes and redoes in the %s view through getService",
        async (type) => {
            const { modeler } = await openView(type);

            const commandStack = modeler.getService<CommandStack>("commandStack");

            expect([typeof commandStack.undo, typeof commandStack.redo]).toEqual([
                "function",
                "function",
            ]);
        },
    );

    it("has no open view once a document failed to import", async () => {
        const { modeler } = await openView("decisionTable");

        await expect(modeler.loadDiagram("<definitions")).rejects.toThrow();

        expect(modeler.getActiveView()).toBeFalsy();
    });
});

describe("Ctrl+Z with the caret in a text field of a view (real dmn-js)", () => {
    it.each<{ type: DmnViewType; undoesModel: boolean }>([
        { type: "decisionTable", undoesModel: true },
        { type: "literalExpression", undoesModel: true },
        { type: "boxedExpression", undoesModel: false },
    ])("undoes the model in the $type view: $undoesModel", async ({ type, undoesModel }) => {
        const { modeler, container } = await openView(type);
        const undo = vi.spyOn(modeler.getService<CommandStack>("commandStack"), "undo");
        const field = container.querySelector<HTMLElement>("[contenteditable=true]")!;
        field.focus();

        field.dispatchEvent(
            new KeyboardEvent("keydown", {
                key: "z",
                keyCode: 90,
                ctrlKey: true,
                bubbles: true,
                cancelable: true,
            }),
        );

        expect(undo.mock.calls.length > 0).toBe(undoesModel);
    });
});
