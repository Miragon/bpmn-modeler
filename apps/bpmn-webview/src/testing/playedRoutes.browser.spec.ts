import { afterEach, describe, expect, it } from "vitest";

import {
    BEND_OFF_THE_PLAY,
    BEND_X_MOVE,
    BEND_X_MOVE_PLAYED,
    BENT_FLOW_ID,
} from "../__fixtures__/bendCrossingMove";
import { bootstrap } from "../composition/bootstrap";
import { routesOf } from "./flowRoutes";
import type { HostTextVersion } from "./hostDocument";
import { judgedHistory, playedRoute, type WithPage } from "./playedRoutes";
import { WebviewUnderTest } from "./webviewUnderTest";

const withPage: WithPage = async (play) => {
    const webview = await WebviewUnderTest.boot(bootstrap, { xml: BEND_X_MOVE.base });
    try {
        return await play(webview.surface);
    } finally {
        webview.dispose();
    }
};

afterEach(() => {
    WebviewUnderTest.disposeLive();
});

describe("playedRoute", () => {
    const route = (text: string) => routesOf(text).get(BENT_FLOW_ID);
    const { base, ours, theirs } = BEND_X_MOVE;

    it("plays a bend before the move of the flow's end, whichever side made it", async () => {
        const [local, peer, unknown] = await withPage(async (surface) => [
            await playedRoute(surface, BEND_X_MOVE, BENT_FLOW_ID),
            await playedRoute(surface, { base, ours: theirs, theirs: ours }, BENT_FLOW_ID),
            await playedRoute(surface, BEND_X_MOVE, "Flow_Unknown"),
        ]);

        expect(local).toEqual({ route: route(BEND_X_MOVE_PLAYED) });
        expect(peer).toEqual({ route: route(BEND_X_MOVE_PLAYED) });
        expect(unknown).toEqual({ error: "the base holds no flow Flow_Unknown" });
    });
});

describe("judgedHistory", () => {
    const opened: HostTextVersion = { revision: 0, text: BEND_X_MOVE.base, cause: "opened" };
    const merged = (text: string, routesDerived: readonly string[]): HostTextVersion => ({
        revision: 2,
        text,
        cause: "mergedWrite",
        sides: BEND_X_MOVE,
        routesDerived,
    });

    it("names the derived routes that lie where bpmn-js lays them, and none that is off", async () => {
        const judged = await judgedHistory(
            [
                opened,
                merged(BEND_X_MOVE_PLAYED, [BENT_FLOW_ID]),
                merged(BEND_OFF_THE_PLAY, [BENT_FLOW_ID]),
                merged(BEND_X_MOVE_PLAYED, ["Flow_Unknown"]),
            ],
            withPage,
        );

        expect(judged.map(({ routesOnPlay }) => routesOnPlay && [...routesOnPlay])).toEqual([
            undefined,
            [BENT_FLOW_ID],
            [],
            [],
        ]);
        expect(judged.map(({ routePlayErrors }) => routePlayErrors)).toEqual([
            undefined,
            [],
            [],
            ["Flow_Unknown: the base holds no flow Flow_Unknown"],
        ]);
    });

    it("boots no page where no write derived a route", async () => {
        const history = [opened, merged(BEND_X_MOVE_PLAYED, [])];

        expect(
            await judgedHistory(history, () => Promise.reject(new Error("booted a page"))),
        ).toEqual(history);
    });
});
