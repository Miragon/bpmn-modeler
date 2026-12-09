import { describe, expect, it } from "vitest";

import { type LocalInputLoss, localInputLossWarning } from "./localInputLoss";

const REIMPORTED = "the diagram was re-imported before it was applied";

describe("localInputLossWarning", () => {
    it.each<{ name: string; loss: LocalInputLoss; warning: string }>([
        {
            name: "a value typed into a panel field",
            loss: {
                kind: "panelInput",
                elementId: "Task_ShipOrder",
                field: "name",
                text: "Dispatch order",
            },
            warning: `Dropped "Dispatch order" typed into the name field of Task_ShipOrder: ${REIMPORTED}`,
        },
        {
            name: "panel input of an unknown field",
            loss: { kind: "panelInput", elementId: "Task_ShipOrder", text: "Dispatch order" },
            warning: `Dropped "Dispatch order" typed into the properties panel of Task_ShipOrder: ${REIMPORTED}`,
        },
        {
            name: "panel input of no known element",
            loss: { kind: "panelInput", field: "name", text: "Dispatch order" },
            warning: `Dropped "Dispatch order" typed into the name field: ${REIMPORTED}`,
        },
        {
            name: "panel input that is no text",
            loss: { kind: "panelInput", elementId: "Task_ShipOrder", field: "priority" },
            warning: `Dropped input typed into the priority field of Task_ShipOrder: ${REIMPORTED}`,
        },
        {
            name: "a label edit",
            loss: { kind: "labelEdit", elementId: "Task_ShipOrder", text: "Dispatch order" },
            warning: `Dropped "Dispatch order" typed into the label of Task_ShipOrder: ${REIMPORTED}`,
        },
        {
            name: "a gesture",
            loss: { kind: "gesture", elementId: "Task_ShipOrder" },
            warning: `Dropped a gesture on Task_ShipOrder: ${REIMPORTED}`,
        },
        {
            name: "a gesture on no known element",
            loss: { kind: "gesture" },
            warning: `Dropped a gesture: ${REIMPORTED}`,
        },
        {
            name: "a value of exactly 80 characters, kept whole",
            loss: { kind: "labelEdit", elementId: "Task_1", text: "y".repeat(80) },
            warning: `Dropped "${"y".repeat(80)}" typed into the label of Task_1: ${REIMPORTED}`,
        },
    ])("names what was dropped for $name", ({ loss, warning }) => {
        expect(localInputLossWarning(loss)).toBe(warning);
    });

    it("cuts a long value and puts a multi-line value on one line", () => {
        const script = `print("first")\n${"x".repeat(100)}`;

        const warning = localInputLossWarning({
            kind: "panelInput",
            elementId: "Task_ShipOrder",
            field: "scriptValue",
            text: script,
        });

        expect(warning).toBe(
            `Dropped "print("first") ${"x".repeat(64)}…" typed into the scriptValue field of Task_ShipOrder: ${REIMPORTED}`,
        );
    });
});
