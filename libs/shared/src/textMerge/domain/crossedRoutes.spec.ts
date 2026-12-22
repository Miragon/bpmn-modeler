import { describe, expect, it } from "vitest";

import {
    BASE_ROUTE,
    base,
    fuzzCase31,
    gatewayDroppedBend,
    lanesDroppedBend,
    MOVED_BOTH_ENDS_ROUTE,
    MOVED_SOURCE_ROUTE,
    MOVED_TARGET_ROUTE,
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
import {
    type CrossedRoutes,
    crossedRoutesOf,
    type LaidRoutes,
    type MoveAlone,
    routeSidesOf,
} from "./crossedRoutes";
import type { CrossingEditSides } from "./crossingEdit";
import type { RelaidEnd, RoutePoint, RouteRelay } from "./routeRelay";

const box = (x: number, y: number, width = 100, height = 80) => ({ x, y, width, height });

const taskEnd = (before: Xy, after: Xy, movedBy?: RelaidEnd["movedBy"]): RelaidEnd => ({
    type: "task",
    before: box(...before),
    after: box(...after),
    expanded: false,
    ...(movedBy ? { movedBy } : {}),
});

const routeOf = (points: readonly Xy[]) => points.map(point);

type Layout<T> = (laid: T) => readonly RoutePoint[] | undefined;

const asDrawn: Layout<MoveAlone> = (move) => move.drawn;

const laidAs = (
    crossed: CrossedRoutes,
    route: Layout<RouteRelay>,
    alone: Layout<MoveAlone> = asDrawn,
): LaidRoutes =>
    new Map([
        ...crossed.relays.map((relay) => [relay, route(relay)] as const),
        ...crossed.movesAlone.map((move) => [move.relay, alone(move)] as const),
        ...crossed.keptMovesAlone.map((relay) => {
            const drawn = crossed.relays.find(({ flowId }) => flowId === relay.flowId)!.keptRoute;
            return [relay, alone({ relay, drawn })] as const;
        }),
    ]);

/** The route sides with each crossed route laid as `route`, and each side's move alone as `alone` lays it. */
function routeSidesLaid(
    sides: CrossingEditSides,
    route: readonly RoutePoint[] | undefined,
    alone: Layout<MoveAlone> = asDrawn,
) {
    const crossed = crossedRoutesOf(sides);
    return routeSidesOf(
        crossed,
        laidAs(crossed, () => route, alone),
    );
}

const bendRoute = (bend: Xy) => [BASE_ROUTE[0], bend, BASE_ROUTE[1]];

/** What bpmn-js lays on the base route for the page's move of Task_A alone, or the peer's of Task_B. */
const movedAlone: Layout<MoveAlone> = ({ relay }) =>
    routeOf(relay.source.movedBy === "relaying" ? MOVED_SOURCE_ROUTE : MOVED_TARGET_ROUTE);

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

    it("move × bend: lays the page's move alone on the base route, to hold against the route the page drew", () => {
        const crossed = crossedRoutesOf({ base, ours: oursMovedSource, theirs: theirsBent });

        expect(crossed.movesAlone).toEqual([
            {
                relay: {
                    flowId: "Flow_1",
                    flowType: "sequenceFlow",
                    baseRoute: routeOf(BASE_ROUTE),
                    keptRoute: routeOf(BASE_ROUTE),
                    source: taskEnd([100, 100], [100, 180], "relaying"),
                    target: taskEnd([300, 100], [300, 100]),
                    horizontal: true,
                },
                drawn: routeOf(MOVED_SOURCE_ROUTE),
            },
        ]);
    });

    it("move × move: lays each side's move alone, the peer's to tell its bends from the points its move laid", () => {
        const crossed = crossedRoutesOf({ base, ours: oursMovedSource, theirs: theirsMovedTarget });

        expect(crossed.movesAlone).toMatchObject([
            {
                relay: {
                    keptRoute: routeOf(BASE_ROUTE),
                    source: taskEnd([100, 100], [100, 180], "relaying"),
                    target: taskEnd([300, 100], [300, 100]),
                },
                drawn: routeOf(MOVED_SOURCE_ROUTE),
            },
        ]);
        expect(crossed.keptMovesAlone).toMatchObject([
            {
                flowId: "Flow_1",
                keptRoute: routeOf(BASE_ROUTE),
                source: taskEnd([100, 100], [100, 100]),
                target: taskEnd([300, 100], [300, 20], "relaying"),
            },
        ]);
    });

    it("bend × move: lays only the peer's move alone", () => {
        const crossed = crossedRoutesOf({ base, ours: oursBent, theirs: theirsMovedTarget });

        expect(crossed.movesAlone).toMatchObject([
            {
                relay: { target: taskEnd([300, 100], [300, 20], "relaying") },
                drawn: routeOf(MOVED_TARGET_ROUTE),
            },
        ]);
        expect(crossed.keptMovesAlone).toEqual([]);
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
            "a flow the side reconnected at its source",
            oursMovedSource.replace(
                'sourceRef="Task_A" targetRef="Task_B"',
                'sourceRef="Task_C" targetRef="Task_B"',
            ),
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

        const routeSides = routeSidesLaid(sides, routeOf(MOVED_BOTH_ENDS_ROUTE));

        expect(routeSides).toEqual({
            base: base.replace(edgeOf(base)!, derived!),
            ours: oursMovedSource.replace(edgeOf(oursMovedSource)!, derived!),
            theirs: theirsMovedTarget.replace(edgeOf(theirsMovedTarget)!, derived!),
            routesNotDerived: [],
            routesDerived: ["Flow_1"],
        });
    });

    it("writes the route in each side's own waypoint format", () => {
        const theirs = theirsMovedTarget.replaceAll("<di:waypoint ", "<omgdi:waypoint ");

        const routeSides = routeSidesLaid(
            { base, ours: oursMovedSource, theirs },
            routeOf(MOVED_BOTH_ENDS_ROUTE),
        );

        expect(edgeOf(routeSides.theirs)).toBe(
            edgeOf(threeTasks({ route: MOVED_BOTH_ENDS_ROUTE }))?.replaceAll(
                "<di:waypoint ",
                "<omgdi:waypoint ",
            ),
        );
        expect(edgeOf(routeSides.ours)).toBe(edgeOf(threeTasks({ route: MOVED_BOTH_ENDS_ROUTE })));
    });

    it("writes the route in single quotes where a side quotes its waypoints so", () => {
        const singleQuoted = (text: string) =>
            text.replace(/<di:waypoint x="(\d+)" y="(\d+)" \/>/g, "<di:waypoint x='$1' y='$2' />");
        const sides = {
            base: singleQuoted(base),
            ours: singleQuoted(oursMovedSource),
            theirs: theirsMovedTarget,
        };

        const routeSides = routeSidesLaid(sides, routeOf(MOVED_BOTH_ENDS_ROUTE));

        expect(edgeOf(routeSides.ours)).toBe(
            singleQuoted(edgeOf(threeTasks({ route: MOVED_BOTH_ENDS_ROUTE }))!),
        );
        expect(edgeOf(routeSides.theirs)).toBe(
            edgeOf(threeTasks({ route: MOVED_BOTH_ENDS_ROUTE })),
        );
    });

    it("writes the route where a side spaces its waypoint attributes", () => {
        const spaced = (text: string) =>
            text.replace(
                /<di:waypoint x="(\d+)" y="(\d+)" \/>/g,
                '<di:waypoint x = "$1" y = "$2" />',
            );
        const sides = {
            base: spaced(base),
            ours: spaced(oursMovedSource),
            theirs: theirsMovedTarget,
        };

        const routeSides = routeSidesLaid(sides, routeOf(MOVED_BOTH_ENDS_ROUTE));

        expect(edgeOf(routeSides.ours)).toBe(
            spaced(edgeOf(threeTasks({ route: MOVED_BOTH_ENDS_ROUTE }))!),
        );
    });

    it("names a flow whose route the layout could not lay, and writes nothing for it", () => {
        const sides = { base, ours: oursMovedSource, theirs: theirsMovedTarget };

        expect(routeSidesLaid(sides, undefined)).toEqual({
            ...sides,
            routesNotDerived: ["Flow_1"],
            routesDerived: [],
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
            routesDerived: [],
        });
    });

    it("keeps a laid route that holds every bend point the bend side added", () => {
        const laid = [point([186, 180]), point([250, 110]), point([300, 125])];

        const routeSides = routeSidesLaid(
            { base, ours: oursMovedSource, theirs: theirsBent },
            laid,
        );

        expect(routeSides.routesNotDerived).toEqual([]);
        expect(edgeOf(routeSides.theirs)).toContain('<di:waypoint x="250" y="110" />');
        expect(edgeOf(routeSides.theirs)).toContain('<di:waypoint x="186" y="180" />');
    });

    it("keeps a bend point bpmn-js laid within a pixel", () => {
        const laid = [point([186, 180]), point([251, 109]), point([300, 125])];

        expect(
            routeSidesLaid({ base, ours: oursMovedSource, theirs: theirsBent }, laid)
                .routesNotDerived,
        ).toEqual([]);
    });

    it("move × bend: names the flow where the laid route drops the peer's bend (lanes: move Task_Check x waypoint Flow_2)", () => {
        const laid = routeOf([
            [310, 310],
            [310, 450],
            [420, 450],
        ]);

        expect(routeSidesLaid(lanesDroppedBend, laid)).toEqual({
            ...lanesDroppedBend,
            routesNotDerived: ["Flow_1"],
            routesDerived: [],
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

        expect(routeSidesLaid(fuzzCase31, laid).routesNotDerived).toEqual(["Flow_1"]);
        expect(routeSidesLaid(swapped, laid).routesNotDerived).toEqual(["Flow_1"]);
    });

    it.each([
        [
            "the page moved the source and bent the flow too, the peer bent it",
            threeTasks({
                source: [100, 180],
                route: [
                    [200, 220],
                    [250, 220],
                    [250, 170],
                    [280, 170],
                    [280, 140],
                    [300, 140],
                ],
            }),
            theirsBent,
        ],
        [
            "the peer moved the source and bent the flow too, the page bent it",
            oursBent,
            threeTasks({
                source: [100, 180],
                route: [
                    [200, 220],
                    [250, 220],
                    [250, 110],
                    [280, 110],
                    [280, 140],
                    [300, 140],
                ],
            }),
        ],
        [
            "the page moved the source and dragged the route's middle segment, the peer bent it",
            threeTasks({
                source: [100, 180],
                route: [
                    [200, 220],
                    [270, 220],
                    [270, 140],
                    [300, 140],
                ],
            }),
            theirsBent,
        ],
        [
            "move × move: the page moved the source and bent the flow too",
            threeTasks({
                source: [100, 180],
                route: [
                    [200, 220],
                    [250, 220],
                    [250, 170],
                    [280, 170],
                    [280, 140],
                    [300, 140],
                ],
            }),
            theirsMovedTarget,
        ],
    ])(
        "names the flow where %s: the route that side drew is not its move alone, so the merge would drop its bend",
        (_case, ours, theirs) => {
            const laid = [
                point([186, 180]),
                point([250, 110]),
                point([250, 170]),
                point([300, 125]),
            ];

            expect(routeSidesLaid({ base, ours, theirs }, laid, movedAlone)).toEqual({
                base,
                ours,
                theirs,
                routesNotDerived: ["Flow_1"],
                routesDerived: [],
            });
        },
    );

    it("move × move: keeps the route where the peer, whose route is kept, also bent the flow", () => {
        const theirs = threeTasks({
            target: [300, 20],
            route: [
                [200, 140],
                [230, 140],
                [230, 100],
                [250, 100],
                [250, 60],
                [300, 60],
            ],
        });
        const laid = routeOf([
            [200, 220],
            [230, 220],
            [230, 100],
            [250, 100],
            [250, 60],
            [300, 60],
        ]);

        expect(
            routeSidesLaid({ base, ours: oursMovedSource, theirs }, laid, movedAlone),
        ).toMatchObject({ routesNotDerived: [], routesDerived: ["Flow_1"] });
    });

    it("keeps a route where the relaying side's move alone lays within a pixel of the route it drew", () => {
        const alone: Layout<MoveAlone> = (move) =>
            movedAlone(move)?.map(({ x, y }) => ({ x: x + 1, y: y - 1 }));

        expect(
            routeSidesLaid(
                { base, ours: oursMovedSource, theirs: theirsMovedTarget },
                routeOf(MOVED_BOTH_ENDS_ROUTE),
                alone,
            ).routesNotDerived,
        ).toEqual([]);
    });

    it("names the flow where a side's move alone cannot be laid", () => {
        expect(
            routeSidesLaid(
                { base, ours: oursMovedSource, theirs: theirsBent },
                [point([186, 180]), point([250, 110]), point([300, 125])],
                () => undefined,
            ).routesNotDerived,
        ).toEqual(["Flow_1"]);
    });

    it.each([
        [
            "a bend",
            [
                [200, 140],
                [230, 110],
                [250, 60],
                [300, 60],
            ],
        ],
        [
            "a dragged segment",
            [
                [200, 140],
                [280, 140],
                [280, 60],
                [300, 60],
            ],
        ],
    ] as const)(
        "move × move: names the flow where the laid route drops %s of the peer, whose move is kept",
        (_case, route) => {
            const theirs = threeTasks({ target: [300, 20], route });

            expect(
                routeSidesLaid(
                    { base, ours: oursMovedSource, theirs },
                    routeOf(MOVED_BOTH_ENDS_ROUTE),
                    movedAlone,
                ),
            ).toMatchObject({ routesNotDerived: ["Flow_1"], routesDerived: [] });
        },
    );

    it("move × move: names the flow where bpmn-js lays the peer's bend beside the moved start away (gateway: move Gateway_Approved x move EndEvent_Rejected and waypoint Flow_5)", () => {
        const alone: Layout<MoveAlone> = ({ relay }) =>
            routeOf(
                relay.source.movedBy
                    ? [
                          [420, 255],
                          [420, 322],
                      ]
                    : [
                          [420, 225],
                          [420, 282],
                      ],
            );
        const laid = routeOf([
            [420, 255],
            [420, 282],
        ]);

        expect(routeSidesLaid(gatewayDroppedBend, laid, alone).routesNotDerived).toEqual([
            "Flow_1",
        ]);
    });

    it("move × move: keeps a route where the peer moved its end twice, whose corners the page's move slides along their segment", () => {
        const theirs = threeTasks({
            target: [300, 20],
            route: [
                [200, 140],
                [230, 140],
                [230, 60],
                [300, 60],
            ],
        });
        const laid = routeOf([
            [200, 220],
            [230, 220],
            [230, 60],
            [300, 60],
        ]);

        expect(
            routeSidesLaid({ base, ours: oursMovedSource, theirs }, laid, movedAlone),
        ).toMatchObject({ routesNotDerived: [], routesDerived: ["Flow_1"] });
    });

    it("move × move: keeps the route where the peer's move alone cannot be laid, as its bends cannot be told from the points that move laid", () => {
        const theirs = threeTasks({
            target: [300, 20],
            route: [
                [200, 140],
                [230, 110],
                [300, 60],
            ],
        });

        expect(
            routeSidesLaid(
                { base, ours: oursMovedSource, theirs },
                routeOf(MOVED_BOTH_ENDS_ROUTE),
                (move) => (move.relay.source.movedBy ? move.drawn : undefined),
            ),
        ).toMatchObject({ routesNotDerived: [], routesDerived: ["Flow_1"] });
    });

    it("names the flow where the laid route passes the bend point's x but not its y", () => {
        const laid = [point([186, 180]), point([250, 200]), point([300, 125])];

        expect(
            routeSidesLaid({ base, ours: oursMovedSource, theirs: theirsBent }, laid)
                .routesNotDerived,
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

        expect(routeSidesLaid({ base: baseBent, ours, theirs }, laid).routesNotDerived).toEqual([]);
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

        expect(routeSidesLaid({ base, ours, theirs }, laid).routesNotDerived).toEqual([]);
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
        const laid = new Map([
            ["Flow_1", routeOf(flow1)],
            ["Flow_2", routeOf(flow2)],
        ]);
        const crossed = crossedRoutesOf({ base, ours, theirs: theirsMovedTarget });

        const routeSides = routeSidesOf(
            crossed,
            laidAs(crossed, (relay) => laid.get(relay.flowId)),
        );

        expect(routeSides.routesNotDerived).toEqual([]);
        expect(routeSides.routesDerived).toEqual(["Flow_1", "Flow_2"]);
        expect(routeSides.base).toBe(threeTasks({ route: flow1, otherRoute: flow2 }));
    });

    it("leaves the sides as they are where no route crossed", () => {
        const sides = { base, ours: oursMovedSource, theirs: base };

        expect(routeSidesOf(crossedRoutesOf(sides), new Map())).toEqual({
            ...sides,
            routesNotDerived: [],
            routesDerived: [],
        });
    });
});
