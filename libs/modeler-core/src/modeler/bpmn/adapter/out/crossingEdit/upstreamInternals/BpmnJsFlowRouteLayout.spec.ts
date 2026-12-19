import type { RelaidEnd, RouteRelay } from "@miragon/bpmn-modeler-shared";
import { describe, expect, it } from "vitest";

import { BpmnJsFlowRouteLayout } from "./BpmnJsFlowRouteLayout";

type Xy = readonly [number, number];

const route = (...points: Xy[]) => points.map(([x, y]) => ({ x, y }));

const end = (
    type: string,
    [x, y, width, height]: readonly [number, number, number, number],
    movedTo?: Xy,
    movedBy: RelaidEnd["movedBy"] = "relaying",
): RelaidEnd => ({
    type,
    before: { x, y, width, height },
    after: movedTo ? { x: movedTo[0], y: movedTo[1], width, height } : { x, y, width, height },
    expanded: false,
    ...(movedTo ? { movedBy } : {}),
});

const task = (x: number, y: number, movedTo?: Xy, movedBy?: RelaidEnd["movedBy"]) =>
    end("task", [x, y, 100, 80], movedTo, movedBy);

const STRAIGHT = route([200, 140], [300, 140]);

const relay = (overrides: Partial<RouteRelay>): RouteRelay => ({
    flowId: "Flow_1",
    flowType: "sequenceFlow",
    baseRoute: STRAIGHT,
    keptRoute: STRAIGHT,
    source: task(100, 100),
    target: task(300, 100),
    horizontal: true,
    ...overrides,
});

const layout = new BpmnJsFlowRouteLayout();

describe("BpmnJsFlowRouteLayout", () => {
    it("move × move, peer first: re-lays the page's moved source on the route the peer's move left", () => {
        expect(
            layout.relaidRoute(
                relay({
                    keptRoute: route([200, 140], [250, 140], [250, 60], [300, 60]),
                    source: task(100, 100, [100, 180]),
                    target: task(300, 100, [300, 20], "kept"),
                }),
            ),
        ).toEqual(route([200, 220], [250, 220], [250, 60], [300, 60]));
    });

    it("move × bend: keeps the peer's bend point and docks the moved source from its imported docking", () => {
        expect(
            layout.relaidRoute(
                relay({
                    keptRoute: route([200, 140], [250, 110], [300, 140]),
                    source: task(100, 100, [100, 180]),
                }),
            ),
        ).toEqual(route([186, 180], [250, 110], [300, 125]));
    });

    it("bend × move: keeps the page's bend point and docks the peer's moved target", () => {
        expect(
            layout.relaidRoute(
                relay({
                    keptRoute: route([200, 140], [250, 170], [300, 140]),
                    target: task(300, 100, [300, 180]),
                }),
            ),
        ).toEqual(route([200, 155], [250, 170], [300, 195]));
    });

    it("re-lays a straight route from scratch once its moved target leaves the line", () => {
        expect(layout.relaidRoute(relay({ target: task(300, 100, [300, 20]) }))).toEqual(
            route([200, 140], [250, 140], [250, 60], [300, 60]),
        );
    });

    it("crops the route at an event's circle", () => {
        const straight = route([136, 140], [300, 140]);
        const laid = layout.relaidRoute(
            relay({
                baseRoute: straight,
                keptRoute: straight,
                source: end("startEvent", [100, 122, 36, 36], [100, 202]),
            }),
        );

        expect(laid?.[0]).toEqual({ x: 136, y: 220 });
        expect(laid?.at(-1)).toEqual({ x: 300, y: 140 });
    });

    it("docks a gateway's outgoing flow, laid vertical first, at its bottom corner", () => {
        const straight = route([150, 140], [300, 140]);

        expect(
            layout.relaidRoute(
                relay({
                    baseRoute: straight,
                    keptRoute: straight,
                    source: end("exclusiveGateway", [100, 115, 50, 50]),
                    target: task(300, 100, [300, 180]),
                }),
            ),
        ).toEqual(route([125, 165], [125, 220], [300, 220]));
    });

    it("re-lays a flow into a gateway horizontal first, cropped at its diamond", () => {
        expect(
            layout.relaidRoute(
                relay({
                    source: task(100, 100, [100, 180]),
                    target: end("parallelGateway", [300, 115, 50, 50]),
                }),
            ),
        ).toEqual(route([200, 220], [325, 220], [325, 165]));
    });

    it("lays a vertical pool's flow vertical first", () => {
        const down = route([150, 180], [150, 300]);
        const moved = relay({
            baseRoute: down,
            keptRoute: down,
            source: task(100, 100, [260, 100]),
            target: task(100, 300),
        });

        expect(layout.relaidRoute({ ...moved, horizontal: false })).toEqual(
            route([310, 180], [310, 240], [150, 240], [150, 300]),
        );
        expect(layout.relaidRoute(moved)).toEqual(
            route([260, 140], [230, 140], [230, 340], [200, 340]),
        );
    });

    it("lays a flow into an expanded sub-process straight, into a collapsed one around", () => {
        const subProcess = end("subProcess", [300, 60, 350, 200]);
        const into = relay({ source: task(100, 100, [100, 180]), target: subProcess });

        expect(layout.relaidRoute({ ...into, target: { ...subProcess, expanded: true } })).toEqual(
            route([200, 220], [300, 220]),
        );
        expect(layout.relaidRoute(into)).toEqual(
            route([200, 220], [250, 220], [250, 140], [300, 140]),
        );
    });

    it("docks the end the kept side moved where that move left its docking", () => {
        const movedByKept = relay({
            keptRoute: route([200, 140], [250, 110], [300, 140]),
            source: task(100, 100, [100, 180]),
            target: task(300, 100, [420, 70], "kept"),
        });

        expect(layout.relaidRoute(movedByKept)).toEqual(route([186, 180], [250, 110], [420, 110]));
        expect(
            layout.relaidRoute({
                ...movedByKept,
                target: { ...movedByKept.target, movedBy: undefined },
            }),
        ).toBeUndefined();
    });

    it.each([
        [
            "an end of a type it cannot draw",
            relay({ source: { ...task(100, 100, [100, 180]), type: "dataStoreReference" } }),
        ],
        [
            "a boundary event's flow",
            relay({ source: { ...task(100, 100, [100, 180]), type: "boundaryEvent" } }),
        ],
        [
            "an end named as an object's built-in key",
            relay({ source: { ...task(100, 100, [100, 180]), type: "toString" } }),
        ],
        [
            "an end named as an object's constructor",
            relay({
                source: task(100, 100, [100, 180]),
                target: { ...task(300, 100), type: "constructor" },
            }),
        ],
        ["a message flow", relay({ flowType: "messageFlow", source: task(100, 100, [100, 180]) })],
        [
            "both ends moved by the relaying side",
            relay({ source: task(100, 100, [100, 180]), target: task(300, 100, [300, 180]) }),
        ],
        ["no end moved by the relaying side", relay({})],
        [
            "a route whose unmoved end does not touch its shape",
            relay({
                baseRoute: route([200, 140], [250, 140], [250, 600], [260, 600]),
                keptRoute: route([200, 140], [250, 140], [250, 600], [260, 600]),
                source: task(100, 100, [100, 180]),
            }),
        ],
    ])("lays no route for %s", (_case, input) => {
        expect(layout.relaidRoute(input)).toBeUndefined();
    });
});
