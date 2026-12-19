import { describe, expect, it } from "vitest";

import {
    type AttemptResult,
    firstAttempt,
    nextStep,
    type OpeningAttempt,
    type OpeningStep,
} from "./pluginOpening";

const BROKE = new Error("broke");
const OPENED: AttemptResult = { kind: "opened" };
const BUILD_FAILED: AttemptResult = { kind: "buildFailed", error: BROKE };
const OPEN_FAILED: AttemptResult = { kind: "openFailed", error: BROKE };

const PROBED_PLUGINS: OpeningAttempt = { withPlugins: true, probe: true };
const PLUGINS: OpeningAttempt = { withPlugins: true, probe: false };
const PROBED_PLAIN_BLAMED: OpeningAttempt = {
    withPlugins: false,
    probe: true,
    blame: { error: BROKE },
};
const PLAIN_BLAMED: OpeningAttempt = { withPlugins: false, probe: false, blame: { error: BROKE } };

describe("firstAttempt", () => {
    it.each([true, false])("builds with the plugins, probing: %s", (probe) => {
        expect(firstAttempt(probe)).toEqual({ withPlugins: true, probe });
    });
});

describe("nextStep", () => {
    it.each<{ name: string; attempt: OpeningAttempt; result: AttemptResult; step: OpeningStep }>([
        {
            name: "keeps a surface with the plugins that opened",
            attempt: PROBED_PLUGINS,
            result: OPENED,
            step: { kind: "keep" },
        },
        {
            name: "builds without the plugins, unprobed, when they break the construction",
            attempt: PROBED_PLUGINS,
            result: BUILD_FAILED,
            step: { kind: "retry", attempt: PLAIN_BLAMED },
        },
        {
            name: "probes a plain surface when the plugins' surface fails to open the diagram",
            attempt: PROBED_PLUGINS,
            result: OPEN_FAILED,
            step: { kind: "retry", attempt: PROBED_PLAIN_BLAMED },
        },
        {
            name: "keeps the plain surface and blames the plugins once it opens the diagram",
            attempt: PROBED_PLAIN_BLAMED,
            result: OPENED,
            step: { kind: "keep", blame: { error: BROKE } },
        },
        {
            name: "rebuilds with the plugins, unprobed and unblamed, when the diagram fails without them too",
            attempt: PROBED_PLAIN_BLAMED,
            result: OPEN_FAILED,
            step: { kind: "retry", attempt: PLUGINS },
        },
        {
            name: "fails with its own error when the plain surface cannot be built",
            attempt: PROBED_PLAIN_BLAMED,
            result: BUILD_FAILED,
            step: { kind: "fail", error: BROKE },
        },
        {
            name: "keeps an unprobed surface with the plugins",
            attempt: PLUGINS,
            result: OPENED,
            step: { kind: "keep" },
        },
        {
            name: "falls back once more when the unprobed plugins break the construction",
            attempt: PLUGINS,
            result: BUILD_FAILED,
            step: { kind: "retry", attempt: PLAIN_BLAMED },
        },
        {
            name: "fails when the unprobed plain surface cannot be built",
            attempt: PLAIN_BLAMED,
            result: BUILD_FAILED,
            step: { kind: "fail", error: BROKE },
        },
    ])("$name", ({ attempt, result, step }) => {
        expect(nextStep(attempt, result)).toEqual(step);
    });

    it.each([
        {
            name: "a probe",
            probe: true,
            results: [OPEN_FAILED, OPEN_FAILED, BUILD_FAILED, BUILD_FAILED],
        },
        { name: "no probe", probe: false, results: [BUILD_FAILED, BUILD_FAILED] },
    ])("ends within four builds with $name, however every build fails", ({ probe, results }) => {
        let step: OpeningStep = { kind: "retry", attempt: firstAttempt(probe) };
        let builds = 0;
        while (step.kind === "retry") {
            const result = results[builds] ?? OPENED;
            step = nextStep(step.attempt, result);
            builds += 1;
        }
        expect(builds).toBeLessThanOrEqual(4);
        expect(step.kind).toBe("fail");
    });
});
