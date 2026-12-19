import { describe, expect, it } from "vitest";

import { median, nearestRankPercentile, shownTimeSummary } from "./statistics";

const oneToHundred = Array.from({ length: 100 }, (_, index) => index + 1);

describe("median", () => {
    it.each([
        [[3, 1, 2], 2],
        [[4, 1, 3, 2], 3],
        [[], null],
    ])("of %j is %s", (values, expected) => {
        expect(median(values)).toBe(expected);
    });
});

describe("nearestRankPercentile", () => {
    it.each([
        [[], 0.95, null],
        [[7], 0.95, 7],
        [oneToHundred, 0.95, 95],
        [[30, 10, 20], 0.95, 30],
        [[30, 10, 20], 0.5, 20],
    ])("of %j at %s is %s", (values, fraction, expected) => {
        expect(nearestRankPercentile(values, fraction)).toBe(expected);
    });
});

describe("shownTimeSummary", () => {
    const notShown = (count: number) => Array.from({ length: count }, () => null);

    it.each([
        ["no tries", [], { shown: 0, notShown: 0, medianMs: null, p95Ms: null }],
        ["one try", [7], { shown: 1, notShown: 0, medianMs: 7, p95Ms: 7 }],
        ["100 shown", oneToHundred, { shown: 100, notShown: 0, medianMs: 51, p95Ms: 95 }],
        ["unsorted", [40, 10, 30, 20], { shown: 4, notShown: 0, medianMs: 30, p95Ms: 40 }],
        [
            "4 of 100 not shown, below the 95th rank",
            [...oneToHundred.slice(0, 96), ...notShown(4)],
            { shown: 96, notShown: 4, medianMs: 51, p95Ms: 95 },
        ],
        [
            "6 of 100 not shown, reaching the 95th rank",
            [...notShown(6), ...oneToHundred.slice(0, 94)],
            { shown: 94, notShown: 6, medianMs: 51, p95Ms: "aboveTimeout" },
        ],
        [
            "none shown",
            notShown(3),
            { shown: 0, notShown: 3, medianMs: "aboveTimeout", p95Ms: "aboveTimeout" },
        ],
    ])("ranks a not-shown try above every shown one: %s", (_name, samples, expected) => {
        expect(shownTimeSummary(samples)).toEqual(expected);
    });
});
