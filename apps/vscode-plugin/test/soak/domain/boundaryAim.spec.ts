import { describe, expect, it } from "vitest";

import {
    type BoundaryAim,
    boundaryAimAfter,
    INITIAL_BOUNDARY_AIM,
    landingClassOf,
    MAX_STEP_MS,
} from "./boundaryAim";

const aim = (overrides: Partial<BoundaryAim> = {}): BoundaryAim => ({
    ...INITIAL_BOUNDARY_AIM,
    ...overrides,
});

describe("boundaryAimAfter", () => {
    it("starts at the release with a step of 4 ms", () => {
        expect(INITIAL_BOUNDARY_AIM).toEqual({
            delayMs: 0,
            stepMs: 4,
            lastMove: null,
            jitterMs: 1,
        });
    });

    it.each([
        [
            "fires later after the peer landed first",
            aim(),
            "peerLandedFirst",
            { delayMs: 4, stepMs: 4, lastMove: "later" },
        ],
        [
            "fires earlier after ours landed first",
            aim(),
            "oursLandedFirst",
            { delayMs: -4, stepMs: 4, lastMove: "earlier" },
        ],
        [
            "halves the step on a reversal",
            aim({ delayMs: 8, lastMove: "later" }),
            "oursLandedFirst",
            { delayMs: 6, stepMs: 2, lastMove: "earlier" },
        ],
        [
            "doubles the step on a second miss the same way",
            aim({ delayMs: 4, lastMove: "later" }),
            "peerLandedFirst",
            { delayMs: 12, stepMs: 8, lastMove: "later" },
        ],
        [
            "keeps the step at 1 ms at least",
            aim({ delayMs: 8, stepMs: 1, lastMove: "later" }),
            "oursLandedFirst",
            { delayMs: 7, stepMs: 1, lastMove: "earlier" },
        ],
        [
            "keeps the step at 16 ms at most",
            aim({ delayMs: 40, stepMs: MAX_STEP_MS, lastMove: "later" }),
            "peerLandedFirst",
            { delayMs: 56, stepMs: 16, lastMove: "later" },
        ],
    ] as const)("%s", (_name, before, landing, after) => {
        expect(boundaryAimAfter(before, landing)).toMatchObject(after);
    });

    it("samples the band around a hit, one ms either way in turn", () => {
        const first = boundaryAimAfter(aim({ delayMs: 10, lastMove: "later" }), "bandHit");
        const second = boundaryAimAfter(first, "bandHit");
        expect([first.delayMs, second.delayMs]).toEqual([11, 10]);
        expect(second).toMatchObject({ stepMs: 4, lastMove: "later" });
    });

    it("changes nothing after a try that tells nothing", () => {
        const before = aim({ delayMs: 6 });
        expect(boundaryAimAfter(before, "unknown")).toBe(before);
    });
});

describe("landingClassOf", () => {
    it.each([
        ["any refusal as a band hit", 1, ["peers"], "bandHit"],
        ["the peer's name first", 0, ["before", "peers", "ours"], "peerLandedFirst"],
        ["our name first", 0, ["ours", "mixed"], "oursLandedFirst"],
        ["our name first after a mixed one", 0, ["before", "mixed", "ours"], "oursLandedFirst"],
        ["a mixed name alone as unknown", 0, ["mixed"], "unknown"],
        ["no change as unknown", 0, [], "unknown"],
    ] as const)("reads %s", (_name, refusals, documentNames, landing) => {
        expect(landingClassOf({ refusals, documentNames })).toBe(landing);
    });
});
