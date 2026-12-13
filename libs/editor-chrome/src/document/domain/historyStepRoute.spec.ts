import { describe, expect, it } from "vitest";

import { type HistoryStepRoute, historyStepRoute } from "./historyStepRoute";

describe("historyStepRoute", () => {
    it.each<{ canTakeStep: boolean; hostKeepsOwnHistory: boolean; route: HistoryStepRoute }>([
        { canTakeStep: true, hostKeepsOwnHistory: true, route: "page" },
        { canTakeStep: true, hostKeepsOwnHistory: false, route: "page" },
        { canTakeStep: false, hostKeepsOwnHistory: true, route: "host" },
        { canTakeStep: false, hostKeepsOwnHistory: false, route: "pageWithHint" },
    ])(
        "takes a step the page can take: $canTakeStep, host keeps a history: $hostKeepsOwnHistory → $route",
        ({ canTakeStep, hostKeepsOwnHistory, route }) => {
            expect(historyStepRoute(canTakeStep, hostKeepsOwnHistory)).toBe(route);
        },
    );
});
