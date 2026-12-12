import { describe, expect, it } from "vitest";

import { pageClockOffset, shownMs, toRunnerTime } from "./pageClock";

describe("pageClockOffset", () => {
    it("takes the sample with the shortest round trip", () => {
        const offset = pageClockOffset([
            { sentAt: 1_000, pageAt: 1_520, receivedAt: 1_040 },
            { sentAt: 2_000, pageAt: 2_502, receivedAt: 2_004 },
            { sentAt: 3_000, pageAt: 3_530, receivedAt: 3_020 },
        ]);
        expect(offset).toEqual({ offsetMs: 500, uncertaintyMs: 2 });
    });

    it("is exact for a symmetric round trip", () => {
        expect(pageClockOffset([{ sentAt: 100, pageAt: 95, receivedAt: 110 }])).toEqual({
            offsetMs: -10,
            uncertaintyMs: 5,
        });
    });

    it("is unknown without a sample", () => {
        expect(pageClockOffset([])).toBeNull();
    });
});

describe("toRunnerTime", () => {
    it("moves a page time onto the runner's clock", () => {
        expect(toRunnerTime(1_500, { offsetMs: 500, uncertaintyMs: 2 })).toBe(1_000);
    });
});

describe("shownMs", () => {
    const offset = { offsetMs: 500, uncertaintyMs: 3 };

    it.each([
        ["after the write", 1_000, 1_584.26, 84.3],
        ["within the uncertainty before the write", 1_000, 1_498, 0],
        ["beyond the uncertainty before the write", 1_000, 1_496, null],
    ])("%s", (_name, writtenAt, paintedAtPage, expected) => {
        expect(shownMs(writtenAt, paintedAtPage, offset)).toBe(expected);
    });
});
