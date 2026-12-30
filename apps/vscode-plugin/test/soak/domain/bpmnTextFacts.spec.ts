import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
    holdsElement,
    idsIn,
    inputParameterNameIn,
    isDiagramText,
    nameIn,
    renameIn,
    renameInputParameterIn,
    shapeBoundsIn,
    shapeIdsIn,
    withInputParameter,
} from "./bpmnTextFacts";

const FIXTURE = readFileSync(new URL("../fixtures/processes/order.bpmn", import.meta.url), "utf8");

describe("bpmnTextFacts", () => {
    it("reads every id, the drawing's too", () => {
        expect(idsIn(FIXTURE)).toEqual(
            expect.arrayContaining(["Process_Order", "Task_ShipOrder", "Task_ShipOrder_di"]),
        );
        expect(idsIn(FIXTURE)).toHaveLength(FIXTURE.split(' id="').length - 1);
    });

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

    it.each([
        ["Task_ShipOrder", true],
        ["Flow_ToShip", true],
        ["Task_Missing", false],
        ["Task_Ship", false],
    ])("tells whether the process holds %s", (id, holds) => {
        expect(holdsElement(FIXTURE, id)).toBe(holds);
    });

    it("reads no input parameter of an element that has none", () => {
        expect(inputParameterNameIn(FIXTURE, "Task_ShipOrder")).toBeNull();
        expect(inputParameterNameIn(FIXTURE, "Task_Missing")).toBeNull();
    });

    it("gives one element an input parameter, as its first child, and leaves the others alone", () => {
        const text = withInputParameter(FIXTURE, "Task_ShipOrder", "carrier", "DHL");
        expect(text).toContain(`camunda:class="com.example.ShipOrder">
      <bpmn:extensionElements>
        <camunda:inputOutput>
          <camunda:inputParameter name="carrier">DHL</camunda:inputParameter>
        </camunda:inputOutput>
      </bpmn:extensionElements>
      <bpmn:incoming>Flow_ToShip</bpmn:incoming>`);
        expect(inputParameterNameIn(text, "Task_ShipOrder")).toBe("carrier");
        expect(inputParameterNameIn(text, "Task_CheckOrder")).toBeNull();
        expect(nameIn(text, "Task_ShipOrder")).toBe("Ship order");
    });

    it("refuses to add an input parameter to an element the text does not hold", () => {
        expect(() => withInputParameter(FIXTURE, "Task_Missing", "carrier", "DHL")).toThrow(
            /Task_Missing/,
        );
    });

    it("refuses to add an input parameter to an element that has extension elements", () => {
        const text = withInputParameter(FIXTURE, "Task_ShipOrder", "carrier", "DHL");
        expect(() => withInputParameter(text, "Task_ShipOrder", "carrier", "DHL")).toThrow(
            /extension elements/,
        );
    });

    it("renames the input parameter of one element and keeps the rest of the text", () => {
        const text = withInputParameter(FIXTURE, "Task_ShipOrder", "carrier", "DHL");
        const renamed = renameInputParameterIn(text, "Task_ShipOrder", "carrier3Z1");
        expect(inputParameterNameIn(renamed, "Task_ShipOrder")).toBe("carrier3Z1");
        expect(renamed.replace("carrier3Z1", "carrier")).toBe(text);
    });

    it("refuses to rename an input parameter the element does not have", () => {
        expect(() => renameInputParameterIn(FIXTURE, "Task_ShipOrder", "x")).toThrow(
            /Task_ShipOrder/,
        );
    });
});
