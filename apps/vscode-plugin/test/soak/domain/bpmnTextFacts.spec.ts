import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { isDiagramText, nameIn, renameIn, shapeBoundsIn, shapeIdsIn } from "./bpmnTextFacts";

const FIXTURE = readFileSync(new URL("../fixtures/processes/order.bpmn", import.meta.url), "utf8");

describe("bpmnTextFacts", () => {
    it.each([
        ["Task_CheckOrder", "Check order"],
        ["Task_ShipOrder", "Ship order"],
        ["EndEvent_OrderShipped", "Order shipped"],
        ["Task_Missing", null],
    ])("reads the name of %s", (id, name) => {
        expect(nameIn(FIXTURE, id)).toBe(name);
    });

    it.each([
        ["Task_ShipOrder", { x: 400, y: 160 }],
        ["EndEvent_OrderShipped", { x: 562, y: 182 }],
        ["Task_Missing", null],
    ])("reads the bounds of %s", (id, bounds) => {
        expect(shapeBoundsIn(FIXTURE, id)).toEqual(bounds);
    });

    it("lists the shapes of the diagram", () => {
        expect(shapeIdsIn(FIXTURE)).toEqual([
            "StartEvent_OrderReceived",
            "Task_CheckOrder",
            "Task_ShipOrder",
            "EndEvent_OrderShipped",
        ]);
    });

    it.each([
        [FIXTURE, true],
        ["", false],
        ["<bpmn:definitions>", false],
        [FIXTURE.slice(0, 2000), false],
    ])("tells a diagram from other text (%#)", (text, isDiagram) => {
        expect(isDiagramText(text)).toBe(isDiagram);
    });

    it("renames one element and keeps the rest of the text", () => {
        const renamed = renameIn(FIXTURE, "Task_CheckOrder", "Race 7");
        expect(nameIn(renamed, "Task_CheckOrder")).toBe("Race 7");
        expect(nameIn(renamed, "Task_ShipOrder")).toBe("Ship order");
        expect(renamed.length).toBe(FIXTURE.length - "Check order".length + "Race 7".length);
    });

    it("refuses to rename an element the text does not hold", () => {
        expect(() => renameIn(FIXTURE, "Task_Missing", "x")).toThrow(/Task_Missing/);
    });
});
