import { afterEach, describe, expect, it } from "vitest";

import {
    BEND_OFF_THE_PLAY,
    BEND_X_MOVE,
    BEND_X_MOVE_PLAYED,
    BENT_FLOW_ID,
} from "../__fixtures__/bendCrossingMove";
import { GATEWAY_PAIRS_XML } from "../__fixtures__/pairModels";
import { bootstrap } from "../composition/bootstrap";
import { applyPeerEdit, type Edit, isSkipped, type OpEffect } from "./crossingOps";
import { misplacedOffPlay, routesOf, sameRoute } from "./flowRoutes";
import type { HostTextVersion } from "./hostDocument";
import { bpmnJsSerialization } from "./peerEdits";
import { inLandingOrder } from "./landingOrder";
import { judgePlacement } from "./placementOracle";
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

        const played = {
            route: route(BEND_X_MOVE_PLAYED),
            sides: [
                { baseRoute: route(base), keptRoute: route(ours) },
                { baseRoute: route(base), keptRoute: route(theirs), laidForItsMove: route(theirs) },
            ],
        };
        expect(local).toEqual(played);
        expect(peer).toEqual(played);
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

describe("a bend of a flow whose route the merge derived", () => {
    type Step = Pick<Edit, "kind" | "target" | "dy">;
    const move = (target: string, dy: number): Step => ({ kind: "move", target, dy });
    const bend = (target: string, dy: number): Step => ({ kind: "waypoint", target, dy });

    function made(base: string, actor: number, steps: readonly Step[]) {
        const effects: OpEffect[] = [];
        let text = base;
        for (const step of steps) {
            const tag = `${actor === 0 ? "L" : "P"}${effects.length + 1}`;
            const outcome = applyPeerEdit(text, { ...step, tag, actor });
            if (isSkipped(outcome)) throw new Error(outcome.skipped);
            ({ text } = outcome);
            effects.push(outcome.effect);
        }
        return { text, effects };
    }

    function withRoute(text: string, flowId: string, route: string): string {
        const waypoints = route
            .split(" ")
            .map((point) => point.split(","))
            .map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`)
            .join("");
        return text.replace(
            new RegExp(`(<bpmndi:BPMNEdge id="${flowId}_di"[^>]*>)[^]*?(</bpmndi:BPMNEdge>)`),
            `$1${waypoints}$2`,
        );
    }

    /** Judges the merge that writes `route`, the play's, as a host does whose gate admits it. */
    async function judged(crossing: {
        flow: string;
        local: readonly Step[];
        peer: readonly Step[];
        route: string;
    }) {
        const { flow, local, peer, route } = crossing;
        const base = await bpmnJsSerialization(GATEWAY_PAIRS_XML);
        const [ours, theirs] = [made(base, 0, local), made(base, 1, peer)];
        const moves = [...peer, ...local].filter(({ kind }) => kind === "move");
        const text = withRoute(made(base, 0, moves).text, flow, route);
        const sides = { base, ours: ours.text, theirs: theirs.text };
        const history = await judgedHistory(
            [
                { revision: 0, text: base, cause: "opened" },
                { revision: 1, text: theirs.text, cause: "outsideChange" },
                { revision: 2, text, cause: "mergedWrite", sides, routesDerived: [flow] },
            ],
            withPage,
        );
        const edits = [
            ...theirs.effects.map((effect, at) => ({ effect, historyFrom: 1, madeAt: at })),
            ...ours.effects.map((effect, at) => ({ effect, historyFrom: 2, madeAt: 10 + at })),
        ];
        const { ops } = judgePlacement(base, text, inLandingOrder(edits, history), history, [
            sides.ours,
        ]);
        const played = await withPage((surface) => playedRoute(surface, sides, flow));
        return {
            isThePlay: "route" in played && sameRoute(played.route, routesOf(text).get(flow)),
            verdicts: ops.map(({ effect, verdict }) => `${effect.edit.tag} ${verdict}`).sort(),
            bendsDropped: history[2].bendsDropped,
            misplaced: misplacedOffPlay(sides, text, history[2].routesOnPlay)?.includes(
                `${flow}_di`,
            ),
        };
    }

    it("is lost where bpmn-js drops it as redundant after the move", async () => {
        expect(
            await judged({
                flow: "Flow_5",
                local: [bend("Flow_5", 80)],
                peer: [move("Gateway_Approved", -80)],
                route: "420,145 420,322",
            }),
        ).toMatchObject({
            isThePlay: true,
            verdicts: ["L1 lost", "P1 kept"],
            bendsDropped: ["Flow_5 420,354"],
        });
    });

    it("is lost where its side moved an end too, and only that move is re-laid", async () => {
        expect(
            await judged({
                flow: "Flow_1",
                local: [move("StartEvent_Received", 30), bend("Flow_1", 30)],
                peer: [move("Task_Review", -40)],
                route: "188,230 214,230 214,160 240,160",
            }),
        ).toEqual({
            isThePlay: true,
            verdicts: ["L1 kept", "L2 lost", "P1 kept"],
            bendsDropped: ["Flow_1 214,245"],
            misplaced: true,
        });
    });

    it("is not kept, and its edge misplaced, where the peer made it and bpmn-js drops it", async () => {
        expect(
            await judged({
                flow: "Flow_5",
                local: [move("Gateway_Approved", 30)],
                peer: [move("EndEvent_Rejected", -40), bend("Flow_5", -40)],
                route: "420,255 420,282",
            }),
        ).toEqual({
            isThePlay: true,
            verdicts: ["L1 kept", "P1 kept", "P2 superseded"],
            bendsDropped: ["Flow_5 420,214"],
            misplaced: true,
        });
    });

    it("is kept where the play holds it, though its side moved an end too", async () => {
        expect(
            await judged({
                flow: "Flow_1",
                local: [move("StartEvent_Received", 30)],
                peer: [move("Task_Review", -40), bend("Flow_1", -40)],
                route: "178,214 214,140 240,147",
            }),
        ).toEqual({
            isThePlay: true,
            verdicts: ["L1 kept", "P1 kept", "P2 derived"],
            bendsDropped: [],
            misplaced: false,
        });
    });
});
