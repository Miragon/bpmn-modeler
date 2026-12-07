import { describe, expect, it } from "vitest";

import { SimulationTrail, type TracedElement } from "./simulationTrail";

const element = (type: string, name?: string, id = "Element_1"): TracedElement => ({
    id,
    type: `bpmn:${type}`,
    businessObject: { name },
});

describe("the simulation trail", () => {
    it("records an element a token enters, numbered from one, as its kind", () => {
        const trail = new SimulationTrail();
        trail.record("enter", element("ServiceTask", "Check stock"), "#335de5");
        trail.record("enter", element("ExclusiveGateway", "In stock?"), "#335de5");
        trail.record("enter", element("EndEvent", "Order shipped"), null);

        expect(trail.steps).toEqual([
            { number: 1, name: "Check stock", kind: "activity", color: "#335de5" },
            { number: 2, name: "In stock?", kind: "gateway", color: "#335de5" },
            { number: 3, name: "Order shipped", kind: "event", color: null },
        ]);
    });

    it("records a start event and a boundary event when they are signalled", () => {
        const trail = new SimulationTrail();
        trail.record("signal", element("StartEvent", "Order received"), null);
        trail.record("signal", element("BoundaryEvent", "After 3 days"), null);
        trail.record("signal", element("IntermediateCatchEvent", "Payment received"), null);

        expect(trail.steps.map((step) => step.name)).toEqual(["Order received", "After 3 days"]);
    });

    it("leaves out how a token gets there and the other trace actions", () => {
        const trail = new SimulationTrail();
        trail.record("enter", element("SequenceFlow"), null);
        trail.record("enter", element("MessageFlow"), null);
        trail.record("enter", element("Process"), null);
        trail.record("enter", element("Participant"), null);
        trail.record("exit", element("Task", "A"), null);

        expect(trail.steps).toEqual([]);
    });

    it("names an unnamed element by its id", () => {
        const trail = new SimulationTrail();
        trail.record("enter", element("ParallelGateway", "  ", "Gateway_Split"), null);

        expect(trail.steps[0]?.name).toBe("Gateway_Split");
    });

    it("keeps the newest 500 steps and counts on past those it drops", () => {
        const trail = new SimulationTrail();
        for (let index = 0; index < 502; index++) {
            trail.record("enter", element("Task", `Step ${index + 1}`), null);
        }

        expect(trail.steps).toHaveLength(500);
        expect(trail.steps[0]).toMatchObject({ number: 3, name: "Step 3" });
        expect(trail.steps.at(-1)).toMatchObject({ number: 502, name: "Step 502" });
    });

    it("starts again from one once cleared", () => {
        const trail = new SimulationTrail();
        trail.record("enter", element("Task", "A"), null);
        trail.clear();
        trail.record("enter", element("Task", "B"), null);

        expect(trail.steps).toEqual([{ number: 1, name: "B", kind: "activity", color: null }]);
    });

    it("tells whether a trace was a step", () => {
        const trail = new SimulationTrail();

        expect(trail.record("enter", element("Task", "A"), null)).toBe(true);
        expect(trail.record("enter", element("SequenceFlow"), null)).toBe(false);
    });
});
