import { describe, expect, it } from "vitest";

import {
    BAND_TARGETS_MS,
    aimAfter,
    classifyCrossing,
    INITIAL_AIM,
    nextFireDelay,
    zeroEventUpperBound,
} from "./raceAim";

describe("nextFireDelay", () => {
    it("sweeps every band target in turn", () => {
        const delays = BAND_TARGETS_MS.map((_, index) => nextFireDelay(INITIAL_AIM, index));
        expect(delays).toEqual(BAND_TARGETS_MS.map((target) => target - INITIAL_AIM.bias));
        expect(Math.min(...BAND_TARGETS_MS)).toBeLessThan(0);
        expect(Math.max(...BAND_TARGETS_MS)).toBeGreaterThan(0);
    });

    it("fires before the release when the peer is slower than our write", () => {
        // The peer's change reaches the document 9 ms after the release; ours 4 ms after.
        let aim = INITIAL_AIM;
        for (let index = 0; index < 5; index++) aim = aimAfter(aim, 0, 5);
        const zeroTarget = BAND_TARGETS_MS.indexOf(0);
        expect(nextFireDelay(aim, zeroTarget)).toBe(-5);
    });

    it("re-centres on the median of the recent offsets, not on one outlier", () => {
        let aim = INITIAL_AIM;
        for (const offset of [5, 5, 40, 5, 5]) aim = aimAfter(aim, 0, offset);
        expect(aim.bias).toBe(5);
    });

    it("follows a drift of the bias", () => {
        let aim = INITIAL_AIM;
        for (let index = 0; index < 10; index++) aim = aimAfter(aim, 0, 8);
        for (let index = 0; index < 10; index++) aim = aimAfter(aim, 0, 13);
        expect(aim.bias).toBe(13);
    });

    it("learns the bias from the delay it fired at", () => {
        const aim = aimAfter(INITIAL_AIM, -5, 1);
        expect(aim.bias).toBe(6);
    });

    it("keeps the aim when a try measured no offset", () => {
        const aim = aimAfter(aimAfter(INITIAL_AIM, 0, 4), 0, null);
        expect(aim.bias).toBe(4);
    });
});

describe("classifyCrossing", () => {
    it.each([
        [{ offsetMs: null, designIqRefused: true }, "inBand"],
        [{ offsetMs: 0.4, designIqRefused: true }, "inBand"],
        [{ offsetMs: -2, designIqRefused: false }, "before"],
        [{ offsetMs: 3, designIqRefused: false }, "after"],
        [{ offsetMs: 0, designIqRefused: false }, "after"],
        [{ offsetMs: null, designIqRefused: false }, "unknown"],
    ] as const)("classifies %j as %s", (crossing, expected) => {
        expect(classifyCrossing(crossing)).toBe(expected);
    });
});

describe("zeroEventUpperBound", () => {
    it.each([
        [100, 0.03],
        [10, 0.3],
        [2, 1],
        [0, null],
    ])("bounds 0 of %i at %s", (tries, bound) => {
        expect(zeroEventUpperBound(tries)).toBe(bound);
    });
});
