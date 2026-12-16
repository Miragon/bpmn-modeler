import { describe, expect, it } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { modelGraph } from "./modelGraph";

describe("modelGraph", () => {
    const graph = modelGraph(C7_ORDER_PROCESS_XML);

    it("reads the flow nodes with their kind and outgoing flows, and the flows", () => {
        expect(graph.nodes).toEqual([
            { id: "EndEvent_OrderShipped", kind: "endEvent", outgoing: 0 },
            { id: "StartEvent_OrderReceived", kind: "startEvent", outgoing: 1 },
            { id: "Task_CheckOrder", kind: "userTask", outgoing: 1 },
            { id: "Task_ShipOrder", kind: "serviceTask", outgoing: 1 },
        ]);
        expect(graph.flows.map((flow) => flow.id)).toEqual([
            "Flow_ToCheck",
            "Flow_ToEnd",
            "Flow_ToShip",
        ]);
    });

    it("links a node to its flows and their other ends", () => {
        expect([...graph.neighbours("Task_CheckOrder")].sort()).toEqual([
            "Flow_ToCheck",
            "Flow_ToShip",
            "StartEvent_OrderReceived",
            "Task_ShipOrder",
        ]);
    });

    it("links a flow to its ends and the flows at them", () => {
        expect([...graph.neighbours("Flow_ToShip")].sort()).toEqual([
            "Flow_ToCheck",
            "Flow_ToEnd",
            "Task_CheckOrder",
            "Task_ShipOrder",
        ]);
    });

    it("links nothing to an id it does not know", () => {
        expect(graph.neighbours("Task_Missing").size).toBe(0);
    });
});
