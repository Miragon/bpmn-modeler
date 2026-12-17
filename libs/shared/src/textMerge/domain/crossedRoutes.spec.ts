import { describe, expect, it } from "vitest";

import {
    BASE_ROUTE,
    base,
    fuzzCase31,
    lanesDroppedBend,
    MOVED_BOTH_ENDS_ROUTE,
    oneFlow,
    oursBent,
    oursMovedSource,
    point,
    task,
    theirsBent,
    theirsMovedTarget,
    threeTasks,
    type Xy,
} from "../../testing/flowRouteDrawings";
import { crossedRoutesOf, type LaidRoutes, routeSidesOf } from "./crossedRoutes";
import type { RelaidEnd, RoutePoint } from "./routeRelay";

const box = (x: number, y: number, width = 100, height = 80) => ({ x, y, width, height });

const taskEnd = (before: Xy, after: Xy, movedBy?: RelaidEnd["movedBy"]): RelaidEnd => ({
    type: "task",
    before: box(...before),
    after: box(...after),
    expanded: false,
    ...(movedBy ? { movedBy } : {}),
});

const routeOf = (points: readonly Xy[]) => points.map(point);

const laidAs = (route: readonly RoutePoint[] | undefined): LaidRoutes =>
    new Map([["Flow_1", route]]);

const bendRoute = (bend: Xy) => [BASE_ROUTE[0], bend, BASE_ROUTE[1]];

/** Flow_1's tag in `text`, with its waypoints. */
const edgeOf = (text: string) =>
    /<bpmndi:BPMNEdge id="Flow_1_di"[\s\S]*?<\/bpmndi:BPMNEdge>/.exec(text)?.[0];

describe("crossedRoutesOf", () => {
    it("move × move, peer first: re-lays the end the page moved on the route the peer's move left", () => {
        const crossed = crossedRoutesOf({ base, ours: oursMovedSource, theirs: theirsMovedTarget });

        expect(crossed.relays).toEqual([
            {
                flowId: "Flow_1",
                flowType: "sequenceFlow",
                baseRoute: routeOf(BASE_ROUTE),
                keptRoute: routeOf([
                    [200, 140],
                    [250, 140],
                    [250, 60],
                    [300, 60],
                ]),
                source: taskEnd([100, 100], [100, 180], "relaying"),
                target: taskEnd([300, 100], [300, 20], "kept"),
                horizontal: true,
            },
        ]);
        expect(crossed.notDerivable).toEqual([]);
    });

    it("move × bend, bend side first: re-lays the end the page moved on the route the peer bent", () => {
        const crossed = crossedRoutesOf({ base, ours: oursMovedSource, theirs: theirsBent });

        expect(crossed.relays).toMatchObject([
            {
                flowId: "Flow_1",
                keptRoute: routeOf(bendRoute([250, 110])),
                source: taskEnd([100, 100], [100, 180], "relaying"),
                target: taskEnd([300, 100], [300, 100]),
            },
        ]);
    });

    it("bend × move, bend side first: re-lays the end the peer moved on the route the page bent", () => {
        const theirs = threeTasks({
            target: [300, 180],
            route: [
                [200, 140],
                [250, 140],
                [250, 220],
                [300, 220],
            ],
        });

        expect(crossedRoutesOf({ base, ours: oursBent, theirs }).relays).toMatchObject([
            {
                flowId: "Flow_1",
                keptRoute: routeOf(bendRoute([250, 170])),
                source: taskEnd([100, 100], [100, 100]),
                target: taskEnd([300, 100], [300, 180], "relaying"),
            },
        ]);
    });

    it.each([
        ["two bends of one flow", oursBent, theirsBent],
        [
            "a move of one end by both sides",
            oursMovedSource,
            threeTasks({
                source: [100, 20],
                route: [
                    [200, 60],
                    [250, 60],
                    [250, 140],
                    [300, 140],
                ],
            }),
        ],
        ["a route only one side changed", oursMovedSource, base],
        ["a route neither side changed", threeTasks({ other: [500, 300] }), base],
        [
            "a flow the peer deleted",
            oursMovedSource,
            theirsBent.replace(/\s*<bpmndi:BPMNEdge id="Flow_1_di"[\s\S]*?<\/bpmndi:BPMNEdge>/, ""),
        ],
    ])("leaves %s to the other rules", (_case, ours, theirs) => {
        const crossed = crossedRoutesOf({ base, ours, theirs });

        expect(crossed.relays).toEqual([]);
        expect(crossed.notDerivable).toEqual([]);
    });

    it.each([
        [
            "an end that changed its size",
            oursMovedSource.replace('x="100" y="180" width="100"', 'x="100" y="180" width="120"'),
        ],
        [
            "a side that moved both ends",
            threeTasks({
                source: [100, 180],
                target: [300, 180],
                route: [
                    [200, 220],
                    [300, 220],
                ],
            }),
        ],
        [
            "an end that changed its height",
            oursMovedSource.replace(
                'x="100" y="180" width="100" height="80"',
                'x="100" y="180" width="100" height="90"',
            ),
        ],
        [
            "an end resized in place",
            threeTasks({
                route: [
                    [220, 140],
                    [300, 140],
                ],
            }).replace('x="100" y="100" width="100"', 'x="100" y="100" width="120"'),
        ],
        [
            "an end resized in height in place",
            threeTasks({
                route: [
                    [200, 145],
                    [300, 140],
                ],
            }).replace(
                'x="100" y="100" width="100" height="80"',
                'x="100" y="100" width="100" height="90"',
            ),
        ],
        [
            "a flow the side reconnected",
            oursMovedSource.replace('targetRef="Task_B" />', 'targetRef="Task_C" />'),
        ],
        [
            "a flow whose end the base does not draw",
            oursMovedSource.replace(
                /\s*<bpmndi:BPMNShape id="Task_B_di"[\s\S]*?<\/bpmndi:BPMNShape>/,
                "",
            ),
            base.replace(/\s*<bpmndi:BPMNShape id="Task_B_di"[\s\S]*?<\/bpmndi:BPMNShape>/, ""),
        ],
    ])("cannot derive the route of %s", (_case, ours, baseText = base) => {
        const crossed = crossedRoutesOf({ base: baseText, ours, theirs: theirsBent });

        expect(crossed.relays).toEqual([]);
        expect(crossed.notDerivable).toEqual(["Flow_1"]);
    });

    it("re-lays an end moved only sideways", () => {
        const ours = threeTasks({
            source: [60, 100],
            route: [
                [160, 140],
                [300, 140],
            ],
        });

        expect(crossedRoutesOf({ base, ours, theirs: theirsBent }).relays).toMatchObject([
            { flowId: "Flow_1", source: taskEnd([100, 100], [60, 100], "relaying") },
        ]);
    });

    it("takes the base's place for an end a side no longer draws", () => {
        const theirs = theirsBent.replace(
            /\s*<bpmndi:BPMNShape id="Task_B_di"[\s\S]*?<\/bpmndi:BPMNShape>/,
            "",
        );

        expect(crossedRoutesOf({ base, ours: oursMovedSource, theirs }).relays).toMatchObject([
            { flowId: "Flow_1", target: taskEnd([300, 100], [300, 100]) },
        ]);
    });

    it.each([
        ["the page", oursMovedSource, base],
        ["the peer", base, theirsMovedTarget],
    ])("reads no drawing where %s changed no route line", (_case, ours, theirs) => {
        expect(crossedRoutesOf({ base, ours, theirs }).drawings).toBeUndefined();
        expect(
            crossedRoutesOf({ base, ours: oursBent, theirs: theirsBent }).drawings,
        ).toBeDefined();
    });

    it.each([
        ["a message flow", task(100, 100), "messageFlow"],
        [
            "a boundary event's flow",
            { type: "boundaryEvent", bounds: [182, 122, 36, 36] } as const,
            "sequenceFlow",
        ],
    ])("cannot derive the route of %s both sides changed", (_case, source, flowType) => {
        const route: readonly Xy[] = [
            [200, 140],
            [300, 140],
        ];
        const target = task(300, 100);
        const sides = {
            base: oneFlow(source, target, route, flowType),
            ours: oneFlow(
                source,
                task(300, 180),
                [
                    [200, 140],
                    [250, 140],
                    [250, 220],
                    [300, 220],
                ],
                flowType,
            ),
            theirs: oneFlow(
                source,
                target,
                [
                    [200, 140],
                    [250, 110],
                    [300, 140],
                ],
                flowType,
            ),
        };

        const crossed = crossedRoutesOf(sides);

        expect(crossed.relays).toEqual([]);
        expect(crossed.notDerivable).toEqual(["Flow_1"]);
    });

    it("reads a vertical pool's flow as vertical", () => {
        const vertical = (text: string) =>
            text
                .replace(
                    '<bpmn:process id="Process_1">',
                    '<bpmn:collaboration id="Collaboration_1"><bpmn:participant id="Pool" processRef="Process_1" /></bpmn:collaboration>\n  <bpmn:process id="Process_1">',
                )
                .replace(
                    '<bpmndi:BPMNShape id="Task_A_di"',
                    '<bpmndi:BPMNShape id="Pool_di" bpmnElement="Pool" isHorizontal="false">\n        <dc:Bounds x="0" y="0" width="700" height="400" />\n      </bpmndi:BPMNShape>\n      <bpmndi:BPMNShape id="Task_A_di"',
                );
        const sides = {
            base: vertical(base),
            ours: vertical(oursMovedSource),
            theirs: vertical(theirsBent),
        };

        expect(crossedRoutesOf(sides).relays).toMatchObject([
            { flowId: "Flow_1", horizontal: false },
        ]);
    });
});

describe("routeSidesOf", () => {
    it("writes each laid route into all three sides, so the line merge sees no side change it", () => {
        const sides = { base, ours: oursMovedSource, theirs: theirsMovedTarget };
        const derived = edgeOf(threeTasks({ route: MOVED_BOTH_ENDS_ROUTE }));

        const routeSides = routeSidesOf(
            crossedRoutesOf(sides),
            laidAs(routeOf(MOVED_BOTH_ENDS_ROUTE)),
        );

        expect(routeSides).toEqual({
            base: base.replace(edgeOf(base)!, derived!),
            ours: oursMovedSource.replace(edgeOf(oursMovedSource)!, derived!),
            theirs: theirsMovedTarget.replace(edgeOf(theirsMovedTarget)!, derived!),
            routesNotDerived: [],
        });
    });

    it("writes the route in each side's own waypoint format", () => {
        const theirs = theirsMovedTarget.replaceAll("<di:waypoint ", "<omgdi:waypoint ");

        const routeSides = routeSidesOf(
            crossedRoutesOf({ base, ours: oursMovedSource, theirs }),
            laidAs(routeOf(MOVED_BOTH_ENDS_ROUTE)),
        );

        expect(edgeOf(routeSides.theirs)).toBe(
            edgeOf(threeTasks({ route: MOVED_BOTH_ENDS_ROUTE }))?.replaceAll(
                "<di:waypoint ",
                "<omgdi:waypoint ",
            ),
        );
        expect(edgeOf(routeSides.ours)).toBe(edgeOf(threeTasks({ route: MOVED_BOTH_ENDS_ROUTE })));
    });

    it("names a flow whose route the layout could not lay, and writes nothing for it", () => {
        const sides = { base, ours: oursMovedSource, theirs: theirsMovedTarget };

        expect(routeSidesOf(crossedRoutesOf(sides), laidAs(undefined))).toEqual({
            ...sides,
            routesNotDerived: ["Flow_1"],
        });
    });

    it("names a flow it cannot derive", () => {
        const ours = threeTasks({
            source: [100, 180],
            target: [300, 180],
            route: [
                [200, 220],
                [300, 220],
            ],
        });
        const sides = { base, ours, theirs: theirsBent };

        expect(routeSidesOf(crossedRoutesOf(sides), new Map())).toEqual({
            ...sides,
            routesNotDerived: ["Flow_1"],
        });
    });

    it("keeps a laid route that holds every bend point the bend side added", () => {
        const laid = [point([186, 180]), point([250, 110]), point([300, 125])];

        const routeSides = routeSidesOf(
            crossedRoutesOf({ base, ours: oursMovedSource, theirs: theirsBent }),
            laidAs(laid),
        );

        expect(routeSides.routesNotDerived).toEqual([]);
        expect(edgeOf(routeSides.theirs)).toContain('<di:waypoint x="250" y="110" />');
        expect(edgeOf(routeSides.theirs)).toContain('<di:waypoint x="186" y="180" />');
    });

    it("keeps a bend point bpmn-js laid within a pixel", () => {
        const laid = [point([186, 180]), point([251, 109]), point([300, 125])];

        expect(
            routeSidesOf(
                crossedRoutesOf({ base, ours: oursMovedSource, theirs: theirsBent }),
                laidAs(laid),
            ).routesNotDerived,
        ).toEqual([]);
    });

    it("move × bend: names the flow where the laid route drops the peer's bend (lanes: move Task_Check x waypoint Flow_2)", () => {
        const laid = routeOf([
            [310, 310],
            [310, 450],
            [420, 450],
        ]);

        expect(routeSidesOf(crossedRoutesOf(lanesDroppedBend), laidAs(laid))).toEqual({
            ...lanesDroppedBend,
            routesNotDerived: ["Flow_1"],
        });
    });

    it("move × bend and bend × move: names the flow where the laid route drops the bend (fuzz seed 3037, case 31)", () => {
        const laid = routeOf([
            [301, 328],
            [368, 328],
            [368, 408],
            [434, 408],
        ]);
        const swapped = { base: fuzzCase31.base, ours: fuzzCase31.theirs, theirs: fuzzCase31.ours };

        expect(routeSidesOf(crossedRoutesOf(fuzzCase31), laidAs(laid)).routesNotDerived).toEqual([
            "Flow_1",
        ]);
        expect(routeSidesOf(crossedRoutesOf(swapped), laidAs(laid)).routesNotDerived).toEqual([
            "Flow_1",
        ]);
    });

    it("move × move: keeps a laid route that leaves out a bend point, since no side bent the flow", () => {
        const peerRoute = threeTasks({
            target: [300, 20],
            route: [
                [200, 140],
                [230, 100],
                [250, 60],
                [300, 60],
            ],
        });

        expect(
            routeSidesOf(
                crossedRoutesOf({ base, ours: oursMovedSource, theirs: peerRoute }),
                laidAs(routeOf(MOVED_BOTH_ENDS_ROUTE)),
            ).routesNotDerived,
        ).toEqual([]);
    });

    it("names the flow where the laid route passes the bend point's x but not its y", () => {
        const laid = [point([186, 180]), point([250, 200]), point([300, 125])];

        expect(
            routeSidesOf(
                crossedRoutesOf({ base, ours: oursMovedSource, theirs: theirsBent }),
                laidAs(laid),
            ).routesNotDerived,
        ).toEqual(["Flow_1"]);
    });

    it("keeps a laid route that drops only a bend point the base already had", () => {
        const baseBent = threeTasks({ route: bendRoute([250, 120]) });
        const ours = threeTasks({
            source: [100, 180],
            route: [
                [200, 220],
                [250, 220],
                [250, 140],
                [300, 140],
            ],
        });
        const theirs = threeTasks({
            route: [
                [200, 140],
                [250, 120],
                [280, 100],
                [300, 140],
            ],
        });
        const laid = [point([186, 180]), point([280, 100]), point([300, 125])];

        expect(
            routeSidesOf(crossedRoutesOf({ base: baseBent, ours, theirs }), laidAs(laid))
                .routesNotDerived,
        ).toEqual([]);
    });

    it("move × move: keeps a laid route without the peer's re-laid points where the peer moved the source", () => {
        const ours = threeTasks({
            target: [300, 180],
            route: [
                [200, 140],
                [250, 140],
                [250, 220],
                [300, 220],
            ],
        });
        const theirs = threeTasks({
            source: [100, 20],
            route: [
                [200, 60],
                [230, 100],
                [250, 140],
                [300, 140],
            ],
        });
        const laid = routeOf([
            [200, 60],
            [250, 60],
            [250, 220],
            [300, 220],
        ]);

        expect(
            routeSidesOf(crossedRoutesOf({ base, ours, theirs }), laidAs(laid)).routesNotDerived,
        ).toEqual([]);
    });

    it("writes two laid routes into one text, each at its own place", () => {
        const ours = threeTasks({
            source: [100, 180],
            other: [500, 180],
            route: [
                [200, 220],
                [250, 220],
                [250, 140],
                [300, 140],
            ],
            otherRoute: [
                [400, 140],
                [450, 140],
                [450, 220],
                [500, 220],
            ],
        });
        const flow1: readonly Xy[] = [
            [200, 220],
            [250, 220],
            [250, 60],
            [300, 60],
        ];
        const flow2: readonly Xy[] = [
            [400, 60],
            [450, 60],
            [450, 220],
            [500, 220],
        ];
        const laid: LaidRoutes = new Map([
            ["Flow_1", routeOf(flow1)],
            ["Flow_2", routeOf(flow2)],
        ]);

        const routeSides = routeSidesOf(
            crossedRoutesOf({ base, ours, theirs: theirsMovedTarget }),
            laid,
        );

        expect(routeSides.routesNotDerived).toEqual([]);
        expect(routeSides.base).toBe(threeTasks({ route: flow1, otherRoute: flow2 }));
    });

    it("leaves the sides as they are where no route crossed", () => {
        const sides = { base, ours: oursMovedSource, theirs: base };

        expect(routeSidesOf(crossedRoutesOf(sides), new Map())).toEqual({
            ...sides,
            routesNotDerived: [],
        });
    });
});
