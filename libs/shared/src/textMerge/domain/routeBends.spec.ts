import { describe, expect, it } from "vitest";

import { point, type Xy } from "../../testing/flowRouteDrawings";
import { bendsDropped, sameRoute } from "./routeBends";
import type { RelaidEnd, RouteRelay } from "./routeRelay";

const box = { x: 0, y: 0, width: 100, height: 80 };
const end: RelaidEnd = { type: "task", before: box, after: box, expanded: false };

const relayOf = (baseRoute: readonly Xy[], keptRoute: readonly Xy[]): RouteRelay => ({
    flowId: "Flow_1",
    flowType: "sequenceFlow",
    baseRoute: baseRoute.map(point),
    keptRoute: keptRoute.map(point),
    source: end,
    target: end,
    horizontal: true,
});

const BASE: readonly Xy[] = [
    [0, 0],
    [100, 0],
];
const MOVED_ALONE: readonly Xy[] = [
    [0, 0],
    [50, 0],
    [50, 60],
    [100, 60],
];
const LONE_CORNER: readonly Xy[] = [
    [0, 0],
    [90, 0],
    [90, 60],
];
const DRAGGED: readonly Xy[] = [
    [0, 0],
    [70, 0],
    [70, 60],
    [100, 60],
];

describe("sameRoute", () => {
    it.each<[string, readonly Xy[] | undefined, readonly Xy[], boolean]>([
        [
            "within a pixel",
            [
                [1, 1],
                [99, 1],
            ],
            BASE,
            true,
        ],
        [
            "more than a pixel off in x",
            [
                [2, 0],
                [100, 0],
            ],
            BASE,
            false,
        ],
        [
            "more than a pixel off in y",
            [
                [0, 0],
                [100, 2],
            ],
            BASE,
            false,
        ],
        [
            "with a point more",
            [
                [0, 0],
                [50, 0],
                [100, 0],
            ],
            BASE,
            false,
        ],
        ["not laid", undefined, BASE, false],
    ])("%s", (_case, laid, drawn, same) => {
        expect(sameRoute(laid?.map(point), drawn.map(point))).toBe(same);
    });
});

describe("bendsDropped", () => {
    const drops = (laid: readonly Xy[], relay: RouteRelay, laidForItsMove?: readonly Xy[]) =>
        bendsDropped(laid.map(point), relay, laidForItsMove?.map(point)).length > 0;

    it("names each bend the route misses, in the drawn order", () => {
        const kept: readonly Xy[] = [
            [0, 0],
            [20, 40],
            [50, 40],
            [80, 20],
            [100, 0],
        ];
        const laid: readonly Xy[] = [
            [0, 30],
            [50, 40],
            [100, 0],
        ];

        expect(bendsDropped(laid.map(point), relayOf(BASE, kept))).toEqual(
            [kept[1], kept[3]].map(point),
        );
    });

    describe("of a side that moved no end", () => {
        it.each<[string, readonly Xy[], readonly Xy[], boolean]>([
            [
                "a bend it holds",
                [
                    [0, 0],
                    [50, 40],
                    [100, 0],
                ],
                [
                    [0, 30],
                    [50, 40],
                    [100, 0],
                ],
                false,
            ],
            [
                "a bend within a pixel",
                [
                    [0, 0],
                    [50, 40],
                    [100, 0],
                ],
                [
                    [0, 30],
                    [51, 39],
                    [100, 0],
                ],
                false,
            ],
            [
                "a bend it misses",
                [
                    [0, 0],
                    [50, 40],
                    [100, 0],
                ],
                [
                    [0, 30],
                    [100, 0],
                ],
                true,
            ],
            [
                "a corner that slid along its segment",
                DRAGGED,
                [
                    [0, 30],
                    [70, 30],
                    [70, 60],
                    [100, 60],
                ],
                true,
            ],
            [
                "its ends alone",
                BASE,
                [
                    [0, 30],
                    [90, 0],
                ],
                false,
            ],
        ])("%s", (_case, kept, laid, dropped) => {
            expect(drops(laid, relayOf(BASE, kept))).toBe(dropped);
        });

        it("leaves a bend the base had to bpmn-js", () => {
            const bent: readonly Xy[] = [
                [0, 0],
                [50, 40],
                [100, 0],
            ];

            expect(drops(BASE, relayOf(bent, bent))).toBe(false);
        });
    });

    describe("of a side that moved an end too", () => {
        it.each<[string, readonly Xy[], readonly Xy[], boolean]>([
            [
                "the corners its move laid",
                MOVED_ALONE,
                [
                    [0, 30],
                    [20, 30],
                    [20, 60],
                    [100, 60],
                ],
                false,
            ],
            [
                "a bend it holds",
                [
                    [0, 0],
                    [50, 0],
                    [60, 30],
                    [100, 60],
                ],
                [
                    [0, 30],
                    [60, 30],
                    [100, 60],
                ],
                false,
            ],
            [
                "a bend it misses",
                [
                    [0, 0],
                    [50, 0],
                    [60, 30],
                    [100, 60],
                ],
                [
                    [0, 30],
                    [100, 60],
                ],
                true,
            ],
            [
                "a bend at an angle on one side only",
                [
                    [0, 0],
                    [70, 0],
                    [80, 40],
                    [100, 60],
                ],
                [
                    [0, 30],
                    [80, 40],
                    [100, 60],
                ],
                true,
            ],
            [
                "a bend the line doubles back at, upright",
                [
                    [0, 0],
                    [0, -20],
                    [0, 60],
                ],
                [
                    [0, 30],
                    [0, 60],
                ],
                true,
            ],
            [
                "a bend the line doubles back at, level",
                [
                    [0, 0],
                    [-20, 0],
                    [60, 0],
                ],
                [
                    [30, 0],
                    [60, 0],
                ],
                true,
            ],
            [
                "corners slid along an upright segment",
                DRAGGED,
                [
                    [0, 30],
                    [70, 30],
                    [70, 80],
                    [100, 80],
                ],
                false,
            ],
            [
                "corners slid along an upright segment within a pixel",
                DRAGGED,
                [
                    [0, 30],
                    [71, 30],
                    [71, 80],
                    [100, 80],
                ],
                false,
            ],
            [
                "corners slid along a level segment",
                [
                    [0, 0],
                    [0, 40],
                    [90, 40],
                    [90, 60],
                ],
                [
                    [20, 0],
                    [20, 40],
                    [70, 40],
                    [70, 60],
                ],
                false,
            ],
            [
                "an upright segment laid elsewhere",
                DRAGGED,
                [
                    [0, 30],
                    [50, 30],
                    [50, 80],
                    [100, 80],
                ],
                true,
            ],
            [
                "a level segment laid elsewhere",
                [
                    [0, 0],
                    [0, 40],
                    [90, 40],
                    [90, 60],
                ],
                [
                    [20, 0],
                    [20, 50],
                    [70, 50],
                    [70, 60],
                ],
                true,
            ],
            [
                "an upright segment the laid route only crosses",
                DRAGGED,
                [
                    [0, 30],
                    [100, 30],
                    [100, 60],
                ],
                true,
            ],
            [
                "an upright segment whose x the laid route only touches at a point",
                DRAGGED,
                [
                    [70, 30],
                    [100, 30],
                    [100, 60],
                ],
                true,
            ],
            [
                "a level run through the x of an upright segment",
                DRAGGED,
                [
                    [0, 30],
                    [70, 30],
                    [100, 30],
                    [100, 60],
                ],
                true,
            ],
            [
                "a point at an angle before an upright segment laid",
                [
                    [0, 0],
                    [70, 30],
                    [70, 60],
                    [100, 60],
                ],
                [
                    [0, 50],
                    [70, 50],
                    [70, 60],
                    [100, 60],
                ],
                true,
            ],
            [
                "a point at an angle after an upright segment laid",
                [
                    [0, 0],
                    [70, 0],
                    [70, 40],
                    [100, 60],
                ],
                [
                    [0, 10],
                    [70, 10],
                    [70, 20],
                    [100, 60],
                ],
                true,
            ],
            [
                "a corner whose segment after it is laid elsewhere",
                [
                    [0, 0],
                    [70, 0],
                    [70, 30],
                    [90, 30],
                    [90, 60],
                ],
                [
                    [0, 20],
                    [70, 20],
                    [70, 45],
                    [90, 45],
                    [90, 30],
                    [90, 60],
                ],
                true,
            ],
            [
                "a corner whose segment before it is laid elsewhere",
                [
                    [0, 0],
                    [70, 0],
                    [70, 30],
                    [90, 30],
                    [90, 60],
                ],
                [
                    [70, 0],
                    [50, 0],
                    [50, 30],
                    [90, 30],
                    [90, 60],
                ],
                true,
            ],
            [
                "the one corner between its ends, slid along its level segment",
                LONE_CORNER,
                [
                    [0, 0],
                    [80, 0],
                    [80, 60],
                ],
                false,
            ],
            [
                "the one corner between its ends, slid along its upright segment",
                LONE_CORNER,
                [
                    [0, 30],
                    [90, 30],
                    [90, 60],
                ],
                false,
            ],
            [
                "the one corner between its ends, both its segments laid elsewhere",
                LONE_CORNER,
                [
                    [30, 0],
                    [30, 80],
                    [100, 80],
                ],
                true,
            ],
            [
                "the one corner between its ends, laid straight",
                LONE_CORNER,
                [
                    [0, 30],
                    [90, 30],
                ],
                true,
            ],
            [
                "the second of two segments",
                [
                    [0, 0],
                    [70, 0],
                    [70, 30],
                    [90, 30],
                    [90, 60],
                ],
                [
                    [0, 20],
                    [70, 20],
                    [70, 60],
                    [90, 60],
                ],
                true,
            ],
        ])("%s", (_case, kept, laid, dropped) => {
            expect(drops(laid, relayOf(BASE, kept), MOVED_ALONE)).toBe(dropped);
        });
    });
});
