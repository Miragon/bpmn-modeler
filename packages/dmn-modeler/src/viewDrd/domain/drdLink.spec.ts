import { describe, expect, it } from "vitest";

import { drdLinkOf, type LinkedView } from "./drdLink";

const drd = (name?: string): LinkedView => ({
    id: "Definitions_1",
    type: "drd",
    element: { id: "Definitions_1", name },
});
const table: LinkedView = {
    id: "Decision_1",
    type: "decisionTable",
    element: { id: "Decision_1", name: "Choose carrier" },
};

describe("drdLinkOf", () => {
    it("leads from the open decision back to the DRD's view, named by the definitions", () => {
        const definitions = drd("Shipping");

        expect(drdLinkOf([definitions, table], table)).toEqual({
            drdName: "Shipping",
            elementId: "Decision_1",
            drd: definitions,
        });
    });

    it.each([
        ["literal expression", "literalExpression"],
        ["business knowledge model", "boxedExpression"],
    ])("leads back from a %s view too", (_, type) => {
        const view = { ...table, type };

        expect(drdLinkOf([drd("Shipping"), view], view)?.elementId).toBe("Decision_1");
    });

    it("names unnamed definitions by their id", () => {
        expect(drdLinkOf([drd(), table], table)?.drdName).toBe("Definitions_1");
    });

    it.each([
        ["the DRD is open", [drd("Shipping"), table], drd("Shipping")],
        ["no view is open", [drd("Shipping"), table], undefined],
        ["there is no DRD to lead back to", [table], table],
    ] as const)("leads nowhere when %s", (_, views, active) => {
        expect(drdLinkOf(views, active)).toBeUndefined();
    });
});
