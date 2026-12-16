import { describe, expect, it } from "vitest";

import { relaidFlowRoute, type RouteEnd } from "./relaidFlowRoute";

const task = (x: number, y: number, delta?: RouteEnd["delta"]): RouteEnd => ({
    type: "task",
    x,
    y,
    width: 100,
    height: 80,
    delta,
});

describe("relaidFlowRoute", () => {
    it("re-lays the moved source of a route the other side bent by its own move", () => {
        // theirs moved the target up 80 and bpmn-js laid h:h; ours moved the source down 80
        const route = relaidFlowRoute({
            flowType: "sequenceFlow",
            route: [
                { x: 200, y: 140 },
                { x: 250, y: 140 },
                { x: 250, y: 60 },
                { x: 300, y: 60 },
            ],
            source: task(100, 180, { x: 0, y: 80 }),
            target: task(300, 20),
            horizontal: true,
        });

        expect(route).toEqual([
            { x: 200, y: 220 },
            { x: 250, y: 220 },
            { x: 250, y: 60 },
            { x: 300, y: 60 },
        ]);
    });

    it("keeps a bend point the other side added and docks the moved end", () => {
        const route = relaidFlowRoute({
            flowType: "sequenceFlow",
            route: [
                { x: 200, y: 140 },
                { x: 250, y: 110 },
                { x: 300, y: 140 },
            ],
            source: task(100, 180, { x: 0, y: 80 }),
            target: task(300, 100),
            horizontal: true,
        });

        expect(route).toEqual([
            { x: 200, y: 220 },
            { x: 250, y: 110 },
            { x: 300, y: 140 },
        ]);
    });

    it("re-lays a straight route from scratch once its moved target leaves the line", () => {
        const route = relaidFlowRoute({
            flowType: "sequenceFlow",
            route: [
                { x: 200, y: 140 },
                { x: 300, y: 140 },
            ],
            source: task(100, 100),
            target: task(300, 20, { x: 0, y: -80 }),
            horizontal: true,
        });

        expect(route).toEqual([
            { x: 200, y: 140 },
            { x: 250, y: 140 },
            { x: 250, y: 60 },
            { x: 300, y: 60 },
        ]);
    });

    it("crops the route at an event's circle", () => {
        const route = relaidFlowRoute({
            flowType: "sequenceFlow",
            route: [
                { x: 136, y: 140 },
                { x: 300, y: 140 },
            ],
            source: { type: "startEvent", x: 100, y: 202, width: 36, height: 36, delta: { x: 0, y: 80 } },
            target: task(300, 100),
            horizontal: true,
        });

        expect(route?.[0]).toEqual({ x: 136, y: 220 });
        expect(route?.[route.length - 1]).toEqual({ x: 300, y: 140 });
    });

    it("docks a gateway's outgoing flow, laid vertical first, at the corner it left", () => {
        const route = relaidFlowRoute({
            flowType: "sequenceFlow",
            route: [
                { x: 150, y: 140 },
                { x: 300, y: 140 },
            ],
            source: { type: "exclusiveGateway", x: 100, y: 115, width: 50, height: 50 },
            target: task(300, 180, { x: 0, y: 80 }),
            horizontal: true,
        });

        expect(route).toEqual([
            { x: 150, y: 140 },
            { x: 150, y: 220 },
            { x: 300, y: 220 },
        ]);
    });

    it("re-lays a flow into a gateway horizontal first", () => {
        const route = relaidFlowRoute({
            flowType: "sequenceFlow",
            route: [
                { x: 200, y: 140 },
                { x: 300, y: 140 },
            ],
            source: task(100, 180, { x: 0, y: 80 }),
            target: { type: "parallelGateway", x: 300, y: 115, width: 50, height: 50 },
            horizontal: true,
        });

        expect(route).toEqual([
            { x: 200, y: 220 },
            { x: 300, y: 220 },
            { x: 300, y: 140 },
        ]);
    });

    it("refuses an end of a type it cannot draw", () => {
        expect(
            relaidFlowRoute({
                flowType: "sequenceFlow",
                route: [
                    { x: 200, y: 140 },
                    { x: 300, y: 140 },
                ],
                source: { ...task(100, 180, { x: 0, y: 80 }), type: "dataStoreReference" },
                target: task(300, 100),
                horizontal: true,
            }),
        ).toBeUndefined();
    });

    it("refuses a flow other than a sequence flow and a boundary event's flow", () => {
        const input = {
            route: [
                { x: 200, y: 140 },
                { x: 300, y: 140 },
            ],
            source: task(100, 180, { x: 0, y: 80 }),
            target: task(300, 100),
            horizontal: true,
        };
        expect(relaidFlowRoute({ ...input, flowType: "messageFlow" })).toBeUndefined();
        expect(
            relaidFlowRoute({
                ...input,
                flowType: "sequenceFlow",
                source: { ...input.source, type: "boundaryEvent" },
            }),
        ).toBeUndefined();
    });

    it("refuses a route whose unmoved end does not touch its shape", () => {
        expect(
            relaidFlowRoute({
                flowType: "sequenceFlow",
                route: [
                    { x: 200, y: 140 },
                    { x: 250, y: 140 },
                    { x: 250, y: 600 },
                    { x: 260, y: 600 },
                ],
                source: task(100, 180, { x: 0, y: 80 }),
                target: task(300, 100),
                horizontal: true,
            }),
        ).toBeUndefined();
    });
});
