import { describe, expect, it } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { foreignSerialization, moveShape, renameElement } from "./peerEdits";

function changedLines(before: string, after: string): string[] {
    const beforeLines = before.split("\n");
    return after.split("\n").filter((line, index) => line !== beforeLines[index]);
}

describe("a live-sync peer's edits as text", () => {
    it("renames one element in place", () => {
        const renamed = renameElement(
            C7_ORDER_PROCESS_XML,
            "Task_CheckOrder",
            'Check "big" & <rush>',
        );

        expect(changedLines(C7_ORDER_PROCESS_XML, renamed)).toEqual([
            '    <bpmn:userTask id="Task_CheckOrder" name="Check &quot;big&quot; &amp; &lt;rush>">',
        ]);
    });

    it("adds a name to an element without one", () => {
        const renamed = renameElement(C7_ORDER_PROCESS_XML, "Flow_ToShip", "Valid $&");

        expect(changedLines(C7_ORDER_PROCESS_XML, renamed)).toEqual([
            '    <bpmn:sequenceFlow id="Flow_ToShip" name="Valid $&amp;" sourceRef="Task_CheckOrder" targetRef="Task_ShipOrder" />',
        ]);
    });

    it("moves a shape and its label, and leaves the other shapes alone", () => {
        const moved = moveShape(C7_ORDER_PROCESS_XML, "StartEvent_OrderReceived", 40, -20.5);

        expect(changedLines(C7_ORDER_PROCESS_XML, moved)).toEqual([
            '        <dc:Bounds x="192" y="161.5" width="36" height="36" />',
            '          <dc:Bounds x="174" y="204.5" width="73" height="14" />',
        ]);
    });

    it("names an element or shape it cannot find", () => {
        expect(() => renameElement(C7_ORDER_PROCESS_XML, "Task_Missing", "x")).toThrow(
            'No element with id "Task_Missing"',
        );
        expect(() => moveShape(C7_ORDER_PROCESS_XML, "Task_Missing", 1, 1)).toThrow(
            'No shape for "Task_Missing"',
        );
    });

    it("serializes without the Camunda package: its namespace and attributes stay, after the BPMN ones", async () => {
        const camundaFirst = C7_ORDER_PROCESS_XML.replace(
            ' xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:camunda="http://camunda.org/schema/1.0/bpmn"',
            ' xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"',
        ).replace(
            'name="Ship order" camunda:class="com.example.ShipOrder"',
            'camunda:class="com.example.ShipOrder" name="Ship order"',
        );

        const foreign = await foreignSerialization(camundaFirst);

        expect(changedLines(camundaFirst, foreign)).toHaveLength(2);
        expect(foreign).toBe(C7_ORDER_PROCESS_XML);
    });
});
