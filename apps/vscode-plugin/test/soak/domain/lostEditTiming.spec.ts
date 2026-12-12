import { describe, expect, it } from "vitest";

import { judgedNoticeOf, type LostEditClocks, lostEditTiming } from "./lostEditTiming";

const T0 = 1_000_000;
const OUR_NOTICE = 'Your last edit of "Ship order" in order.bpmn was discarded: the file changed.';

const clocks = (overrides: Partial<LostEditClocks> = {}): LostEditClocks => ({
    gesture: { startedAt: T0, endedAt: T0 + 8 },
    workbench: { offsetMs: 0, uncertaintyMs: 0.5 },
    hostWall: { offsetMs: 0, uncertaintyMs: 1 },
    ...overrides,
});

describe("lostEditTiming", () => {
    it("times the notice from the drop's log line and from the gesture", () => {
        expect(
            lostEditTiming({
                dropAt: T0 + 40,
                notices: [{ at: T0 + 1_060.5, text: OUR_NOTICE }],
                clocks: clocks(),
            }),
        ).toEqual({
            outcome: "timed",
            dropToNoticeMs: 1_020,
            gestureToNoticeMs: 1_060.5,
            uncertaintyMs: 2,
            noticeText: OUR_NOTICE,
        });
    });

    it("puts each clock on the runner's before it subtracts", () => {
        expect(
            lostEditTiming({
                dropAt: T0 + 40 + 30,
                notices: [{ at: T0 + 1_060.5 - 200, text: OUR_NOTICE }],
                clocks: clocks({
                    hostWall: { offsetMs: 30, uncertaintyMs: 1 },
                    workbench: { offsetMs: -200, uncertaintyMs: 0.5 },
                }),
            }),
        ).toMatchObject({ dropToNoticeMs: 1_020, gestureToNoticeMs: 1_060.5 });
    });

    it("takes the first of our notices at or after the drop, not a designIQ or check toast", () => {
        expect(
            lostEditTiming({
                dropAt: T0 + 40,
                notices: [
                    { at: T0 + 20, text: "real-chain soak: notice detector check" },
                    { at: T0 + 500, text: "designIQ: reconnecting" },
                    { at: T0 + 1_040.5, text: OUR_NOTICE },
                    { at: T0 + 1_400, text: OUR_NOTICE },
                ],
                clocks: clocks(),
            }),
        ).toMatchObject({ outcome: "timed", dropToNoticeMs: 1_000 });
    });

    it.each([
        ["no drop", null, [{ at: T0 + 1_000, text: OUR_NOTICE }], clocks(), "noDrop"],
        [
            "no notice of ours",
            T0 + 40,
            [{ at: T0 + 1_000, text: "designIQ: x" }],
            clocks(),
            "noNotice",
        ],
        [
            "a notice before the drop",
            T0 + 400,
            [{ at: T0 + 100, text: OUR_NOTICE }],
            clocks(),
            "clockUnusable",
        ],
        [
            "no host clock",
            T0 + 40,
            [{ at: T0 + 1_000, text: OUR_NOTICE }],
            clocks({ hostWall: null }),
            "clockUnusable",
        ],
        [
            "no workbench clock",
            T0 + 40,
            [{ at: T0 + 1_000, text: OUR_NOTICE }],
            clocks({ workbench: null }),
            "clockUnusable",
        ],
    ] as const)("tells %s", (_name, dropAt, notices, tryClocks, outcome) => {
        expect(lostEditTiming({ dropAt, notices, clocks: tryClocks })).toEqual({ outcome });
    });

    it("counts a notice within the clocks' uncertainty before the drop as at it", () => {
        expect(
            lostEditTiming({
                dropAt: T0 + 40,
                notices: [{ at: T0 + 39, text: OUR_NOTICE }],
                clocks: clocks(),
            }),
        ).toMatchObject({ outcome: "timed", dropToNoticeMs: 0 });
    });
});

describe("judgedNoticeOf", () => {
    const EARLIER = 'Your label "Ours 3" for "Ship order" in order.bpmn was discarded.';
    const notices = [
        { at: T0, text: "designIQ: reconnecting" },
        { at: T0 + 10, text: EARLIER },
        { at: T0 + 1_040, text: OUR_NOTICE },
    ];

    it("judges the notice the drop was timed by", () => {
        const timing = lostEditTiming({ dropAt: T0 + 400, notices, clocks: clocks() });
        expect(judgedNoticeOf(timing, notices)).toBe(OUR_NOTICE);
    });

    it.each([
        ["an untimed drop", { outcome: "noDrop" } as const],
        ["a try that forced no loss", null],
    ])("judges the try's first notice of ours for %s", (_name, timing) => {
        expect(judgedNoticeOf(timing, notices)).toBe(EARLIER);
    });

    it("judges none without a notice of ours", () => {
        expect(judgedNoticeOf(null, [notices[0]])).toBeNull();
    });
});
