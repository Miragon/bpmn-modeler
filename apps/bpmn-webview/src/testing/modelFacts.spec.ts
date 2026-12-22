import { describe, expect, it } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { changedFacts, elementFacts, misplacedFacts } from "./modelFacts";
import { moveShape, renameElement } from "./peerEdits";

const OPENED = C7_ORDER_PROCESS_XML;
const factsOf = (xml: string) => {
    const facts = elementFacts(xml);
    if (!facts) throw new Error("does not parse");
    return facts;
};
const changed = (before: string, after: string) =>
    changedFacts(factsOf(before), factsOf(after)).map(({ id, fact }) => `${id} ${fact}`);

const TASK_CHECK_BLOCK = [
    '    <bpmn:userTask id="Task_CheckOrder" name="Check order">',
    "      <bpmn:incoming>Flow_ToCheck</bpmn:incoming>",
    "      <bpmn:outgoing>Flow_ToShip</bpmn:outgoing>",
    "    </bpmn:userTask>",
    "",
].join("\n");

describe("elementFacts", () => {
    it("reads an element's tag, parent, attributes, children and drawing", () => {
        const task = factsOf(OPENED).get("Task_ShipOrder");

        expect(Object.fromEntries(task ?? [])).toEqual({
            "tag": "{http://www.omg.org/spec/BPMN/20100524/MODEL}serviceTask",
            "parent": "Process_Order",
            "attr:name": "Ship order",
            "attr:camunda:class": "com.example.ShipOrder",
            "child:incoming":
                '<{http://www.omg.org/spec/BPMN/20100524/MODEL}incoming >"Flow_ToShip"</>',
            "child:outgoing":
                '<{http://www.omg.org/spec/BPMN/20100524/MODEL}outgoing >"Flow_ToEnd"</>',
            "di.id": "Task_ShipOrder_di",
            "di.bounds": "400,160,100,80",
        });
        expect(factsOf(OPENED).get("Flow_ToShip")?.get("di.waypoints")).toBe("340,200 400,200");
        expect(factsOf(OPENED).get("StartEvent_OrderReceived")?.get("di.label")).toBe(
            "134,225,73,14",
        );
    });

    it("counts an id the text holds twice", () => {
        const twice = OPENED.replace(TASK_CHECK_BLOCK, TASK_CHECK_BLOCK + TASK_CHECK_BLOCK);

        expect(factsOf(twice).get("Task_CheckOrder")?.get("count")).toBe("2");
    });

    it("reads nothing from a text that does not parse", () => {
        expect(elementFacts(OPENED.slice(0, -30))).toBeUndefined();
    });
});

describe("changedFacts", () => {
    it("names the facts an edit changed, a move's drawing under the element it draws", () => {
        const edited = moveShape(
            renameElement(OPENED, "Task_CheckOrder", "Check"),
            "Task_ShipOrder",
            0,
            40,
        );

        expect(changed(OPENED, edited)).toEqual([
            "Task_CheckOrder attr:name",
            "Task_ShipOrder di.bounds",
        ]);
    });

    it("changes no fact where a block only moved", () => {
        const moved = OPENED.replace(TASK_CHECK_BLOCK, "").replace(
            '    <bpmn:sequenceFlow id="Flow_ToCheck"',
            `${TASK_CHECK_BLOCK}    <bpmn:sequenceFlow id="Flow_ToCheck"`,
        );

        expect(moved).not.toBe(OPENED);
        expect(changed(OPENED, moved)).toEqual([]);
    });

    it("compares which flows a node refers to, not their order", () => {
        const [toShip, second] = ["Flow_ToShip", "Flow_Second"].map(
            (id) => `      <bpmn:outgoing>${id}</bpmn:outgoing>\n`,
        );
        const withRefs = (...refs: string[]) => OPENED.replace(toShip, refs.join(""));
        const both = withRefs(toShip, second);

        expect(changed(both, withRefs(second, toShip))).toEqual([]);
        expect(changed(both, withRefs(second))).toEqual(["Task_CheckOrder child:outgoing"]);
        expect(changed(both, withRefs(toShip, second, second))).toEqual([
            "Task_CheckOrder child:outgoing",
        ]);
    });

    it("names an element one text lacks once, as exists", () => {
        expect(changed(OPENED, OPENED.replace(TASK_CHECK_BLOCK, ""))).toEqual([
            "Task_CheckOrder exists",
        ]);
    });
});

describe("misplacedFacts", () => {
    const ours = renameElement(OPENED, "Task_CheckOrder", "ours");
    const theirs = moveShape(OPENED, "Task_ShipOrder", 0, 40);

    it("passes a merge that keeps each side's change", () => {
        const merged = moveShape(ours, "Task_ShipOrder", 0, 40);

        expect(misplacedFacts(OPENED, ours, theirs, merged)).toEqual([]);
    });

    it("names a change that landed in another element than the one it was made in", () => {
        const intoTwin = moveShape(
            renameElement(OPENED, "Task_ShipOrder", "ours"),
            "Task_ShipOrder",
            0,
            40,
        );

        expect(misplacedFacts(OPENED, ours, theirs, intoTwin)).toEqual([
            { id: "Task_CheckOrder", fact: "attr:name" },
            { id: "Task_ShipOrder", fact: "attr:name" },
        ]);
    });

    it("accepts either side's value where both changed a fact", () => {
        const peerRenamed = renameElement(OPENED, "Task_CheckOrder", "theirs");

        expect(misplacedFacts(OPENED, ours, peerRenamed, peerRenamed)).toEqual([]);
        expect(misplacedFacts(OPENED, ours, peerRenamed, ours)).toEqual([]);
    });

    it("reads nothing where a text does not parse", () => {
        expect(misplacedFacts(OPENED, ours, theirs, OPENED.slice(0, -30))).toBeUndefined();
    });
});
