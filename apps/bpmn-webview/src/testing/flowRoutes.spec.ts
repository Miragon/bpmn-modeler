import { describe, expect, it } from "vitest";

import {
    BEND_OFF_THE_PLAY,
    BEND_X_MOVE,
    BEND_X_MOVE_PLAYED,
    BENT_FLOW_ID,
} from "../__fixtures__/bendCrossingMove";
import { flowsOnPlay, misplacedOffPlay, type Route, routesOf, sameRoute } from "./flowRoutes";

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

describe("a route the merge derived", () => {
    const played = new Map([[BENT_FLOW_ID, routesOf(BEND_X_MOVE_PLAYED).get(BENT_FLOW_ID)]]);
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
        expect(flowsOnPlay(BEND_X_MOVE_PLAYED, new Map([[BENT_FLOW_ID, undefined]])).size).toBe(0);
    });

    it("hides neither another element nor the rest of its own edge", () => {
        const elsewhere = BEND_X_MOVE_PLAYED.replace('name="Ship order"', 'name="other"').replace(
            'id="Flow_ToEnd_di"',
            'id="Flow_ToEnd_di" color="red"',
        );

        expect(misplaced(elsewhere)).toEqual(["Flow_ToEnd_di", "Task_ShipOrder"]);
    });
});
