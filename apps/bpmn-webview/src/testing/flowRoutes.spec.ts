import { describe, expect, it } from "vitest";

import {
    BEND_OFF_THE_PLAY,
    BEND_X_MOVE,
    BEND_X_MOVE_PLAYED,
    BENT_FLOW_ID,
} from "../__fixtures__/bendCrossingMove";
import {
    bendsDrawn,
    bendsLeftOut,
    flowsOnPlay,
    misplacedOffPlay,
    type PlayedRoute,
    type Route,
    routesOf,
    sameRoute,
    type SideRoute,
} from "./flowRoutes";

const ROUTE: Route = [
    { x: 500, y: 219 },
    { x: 531, y: 230 },
];
const shifted = (x: number, y: number): Route => [ROUTE[0], { x: 531 + x, y: 230 + y }];

describe("sameRoute", () => {
    it.each<[string, Route | undefined, boolean]>([
        ["itself", ROUTE, true],
        ["one a point 1 px off", shifted(-1, 1), true],
        ["one a point 2 px off in x", shifted(2, 0), false],
        ["one a point 2 px off in y", shifted(0, -2), false],
        ["one with a point more", [...ROUTE, { x: 562, y: 100 }], false],
        ["one with a point less", [ROUTE[0]], false],
        ["none", undefined, false],
    ])("holds a route against %s", (_, other, same) => {
        expect(sameRoute(ROUTE, other)).toBe(same);
        expect(sameRoute(other, ROUTE)).toBe(same);
    });

    it("holds two missing routes for none", () => {
        expect(sameRoute(undefined, undefined)).toBe(false);
    });
});

describe("bendsDrawn", () => {
    const [first, last] = ROUTE;
    const bend = { x: 515, y: 260 };

    it("names the inner points of a drawn route that no laid route holds", () => {
        const laid = { x: 515, y: 219 };

        expect(bendsDrawn([first, bend, laid, last], [ROUTE, [first, laid, last]])).toEqual([bend]);
        expect(bendsDrawn([first, bend, last], [ROUTE, undefined])).toEqual([bend]);
    });

    it("names no end, and no point within 1 px of a laid one", () => {
        expect(bendsDrawn([{ x: 1, y: 1 }, bend, { x: 9, y: 9 }], [[{ x: 516, y: 259 }]])).toEqual(
            [],
        );
        expect(bendsDrawn(undefined, [ROUTE])).toEqual([]);
    });
});

describe("bendsLeftOut", () => {
    const baseRoute: Route = [
        { x: 340, y: 200 },
        { x: 395, y: 200 },
    ];
    // Two moves of one end lay other corners than the one move the text shows.
    const movedTwice: Route = [
        { x: 340, y: 200 },
        { x: 368, y: 200 },
        { x: 368, y: 130 },
        { x: 395, y: 130 },
    ];
    const laidForItsMove: Route = [
        { x: 340, y: 200 },
        { x: 370, y: 200 },
        { x: 370, y: 130 },
        { x: 395, y: 130 },
    ];
    const written = [{ x: 340, y: 280 }, { x: 368, y: 280 }, ...movedTwice.slice(2)];

    it("leaves a corner that slid along its segment to a side that moved an end", () => {
        const sides = [{ baseRoute, keptRoute: movedTwice, laidForItsMove }];

        expect(bendsLeftOut(written, { sides })).toEqual([]);
        expect(bendsLeftOut(undefined, { sides })).toEqual(movedTwice.slice(1, -1));
    });

    it("names it for a side that moved none", () => {
        const sides = [{ baseRoute, keptRoute: movedTwice }];

        expect(bendsLeftOut(written, { sides })).toEqual([movedTwice[1]]);
    });
});

describe("a route the merge derived", () => {
    const route = routesOf(BEND_X_MOVE_PLAYED).get(BENT_FLOW_ID);
    const bentAt = (y: number): SideRoute => {
        const baseRoute = routesOf(BEND_X_MOVE.base).get(BENT_FLOW_ID) ?? [];
        return { baseRoute, keptRoute: [baseRoute[0], { x: 531, y }, ...baseRoute.slice(-1)] };
    };
    const played = new Map<string, PlayedRoute>([[BENT_FLOW_ID, { route, sides: [bentAt(230)] }]]);
    const misplaced = (merged: string, onPlay = flowsOnPlay(merged, played)) =>
        misplacedOffPlay(BEND_X_MOVE, merged, onPlay);

    it("is not misplaced where it is the play's", () => {
        expect(misplaced(BEND_X_MOVE_PLAYED)).toEqual([]);
    });

    it("is misplaced where it is off the play, or no play judged it", () => {
        expect(misplaced(BEND_OFF_THE_PLAY)).toEqual(["Flow_ToEnd_di"]);
        expect(misplacedOffPlay(BEND_X_MOVE, BEND_X_MOVE_PLAYED, undefined)).toEqual([
            "Flow_ToEnd_di",
        ]);
        expect(
            flowsOnPlay(
                BEND_X_MOVE_PLAYED,
                new Map([[BENT_FLOW_ID, { route: undefined, sides: [] }]]),
            ).size,
        ).toBe(0);
    });

    it("is misplaced where it is the play's, but holds not every bend a side drew", () => {
        const withBend = (y: number) =>
            flowsOnPlay(
                BEND_X_MOVE_PLAYED,
                new Map([[BENT_FLOW_ID, { route, sides: [bentAt(y)] }]]),
            );

        expect([...withBend(231)]).toEqual([BENT_FLOW_ID]);
        expect(misplaced(BEND_X_MOVE_PLAYED, withBend(232))).toEqual(["Flow_ToEnd_di"]);
    });

    it("hides neither another element nor the rest of its own edge", () => {
        const elsewhere = BEND_X_MOVE_PLAYED.replace('name="Ship order"', 'name="other"').replace(
            'id="Flow_ToEnd_di"',
            'id="Flow_ToEnd_di" color="red"',
        );

        expect(misplaced(elsewhere)).toEqual(["Flow_ToEnd_di", "Task_ShipOrder"]);
    });
});
