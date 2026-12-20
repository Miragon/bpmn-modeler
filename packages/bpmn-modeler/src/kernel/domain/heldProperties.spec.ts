import { BpmnModdle } from "bpmn-moddle";
import { describe, expect, it } from "vitest";

import type { ModdleElement } from "@miragon/bpmn-modeler-diff/domain";

import { keyedHolderIn, unkeyedStepKeys } from "./heldProperties";

const moddle = BpmnModdle() as unknown as { create(type: string, properties: object): unknown };
const create = (type: string, properties: object = {}) =>
    moddle.create(type, properties) as ModdleElement;

// No `$parent` anywhere, as the properties panel's factory leaves the elements it creates.
function task() {
    const text = create("bpmn:Documentation", { text: "Notes" });
    const expression = create("bpmn:FormalExpression", { body: "PT1H" });
    const timer = create("bpmn:TimerEventDefinition", { id: "Timer_1", timeDuration: expression });
    const message = create("bpmn:Message", { id: "Message_1" });
    const event = create("bpmn:BoundaryEvent", {
        id: "Event_1",
        documentation: [text],
        eventDefinitions: [timer],
    });
    const flow = create("bpmn:SequenceFlow", { id: "Flow_1", sourceRef: event });
    const definition = create("bpmn:MessageEventDefinition", { messageRef: message });
    return { event, text, timer, expression, message, flow, definition };
}

describe("keyedHolderIn", () => {
    it("finds the nearest element with an id that contains an element without one", () => {
        const { event, text, expression } = task();

        expect(keyedHolderIn([event], text)?.id).toBe("Event_1");
        expect(keyedHolderIn([event], expression)?.id).toBe("Timer_1");
    });

    it("finds an element with an id as its own holder", () => {
        const { event, timer } = task();

        expect(keyedHolderIn([event], timer)?.id).toBe("Timer_1");
    });

    it("looks through each root in turn", () => {
        const { event, flow, text } = task();

        expect(keyedHolderIn([flow, event], text)?.id).toBe("Event_1");
    });

    it("does not follow a reference to the element it references", () => {
        const { flow, text, definition, message } = task();

        expect(keyedHolderIn([flow], text)).toBeUndefined();
        expect(keyedHolderIn([definition], message)).toBeUndefined();
    });

    it("finds nothing for an element no root holds", () => {
        const { event } = task();

        expect(keyedHolderIn([event], create("bpmn:Documentation"))).toBeUndefined();
    });
});

describe("unkeyedStepKeys", () => {
    it("names the property by the type, and the type a replacement names", () => {
        expect(unkeyedStepKeys("bpmn:Documentation", "text")).toEqual([
            "bpmn:Documentation.text",
            "bpmn:Documentation",
        ]);
        expect(unkeyedStepKeys("camunda:Script", "camunda:value")).toEqual([
            "camunda:Script.value",
            "camunda:Script",
        ]);
    });
});
