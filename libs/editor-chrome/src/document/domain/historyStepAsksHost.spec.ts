import { describe, expect, it } from "vitest";

import { historyStepAsksHost } from "./historyStepAsksHost";

describe("historyStepAsksHost", () => {
    it.each<{
        canTakeStep: boolean;
        hostKeepsOwnHistory: boolean;
        hostStepUnanswered: boolean;
        asksHost: boolean;
    }>([
        {
            canTakeStep: true,
            hostKeepsOwnHistory: true,
            hostStepUnanswered: false,
            asksHost: false,
        },
        {
            canTakeStep: true,
            hostKeepsOwnHistory: false,
            hostStepUnanswered: false,
            asksHost: false,
        },
        {
            canTakeStep: false,
            hostKeepsOwnHistory: true,
            hostStepUnanswered: false,
            asksHost: true,
        },
        {
            canTakeStep: false,
            hostKeepsOwnHistory: false,
            hostStepUnanswered: false,
            asksHost: false,
        },
        { canTakeStep: true, hostKeepsOwnHistory: true, hostStepUnanswered: true, asksHost: true },
        { canTakeStep: false, hostKeepsOwnHistory: true, hostStepUnanswered: true, asksHost: true },
        {
            canTakeStep: true,
            hostKeepsOwnHistory: false,
            hostStepUnanswered: true,
            asksHost: false,
        },
    ])(
        "page can take it: $canTakeStep, host keeps a history: $hostKeepsOwnHistory, a host step unanswered: $hostStepUnanswered → asks the host: $asksHost",
        ({ canTakeStep, hostKeepsOwnHistory, hostStepUnanswered, asksHost }) => {
            expect(
                historyStepAsksHost({ canTakeStep, hostKeepsOwnHistory, hostStepUnanswered }),
            ).toBe(asksHost);
        },
    );
});
