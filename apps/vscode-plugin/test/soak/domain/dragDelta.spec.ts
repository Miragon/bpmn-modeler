import { describe, expect, it } from "vitest";

import { judgeDragDelta } from "./dragDelta";

const before = { x: 260, y: 80 };

describe("judgeDragDelta", () => {
    it.each([
        ["the whole delta", { x: 260, y: 140 }, 60, 1, "asDragged"],
        ["the delta snapped to the grid", { x: 260, y: 130 }, 60, 1, "asDragged"],
        ["half of it, a drag restarted midway", { x: 260, y: 110 }, 60, 1, "partial"],
        ["nothing", { x: 260, y: 80 }, 60, 1, "notMoved"],
        ["a sideways move", { x: 290, y: 140 }, 60, 1, "offAxis"],
        ["a pixel's more units off at a coarser zoom", { x: 260, y: 152 }, 60, 0.5, "asDragged"],
        ["beyond the grid and a pixel", { x: 260, y: 153 }, 60, 1, "overshot"],
        [
            "twice the delta, a drag that went on from the redrawn shape",
            { x: 260, y: 200 },
            60,
            1,
            "overshot",
        ],
        ["the other way", { x: 260, y: 20 }, 60, 1, "reversed"],
        ["the other way, upward", { x: 260, y: 140 }, -60, 1, "reversed"],
        ["upward", { x: 260, y: 20 }, -60, 1, "asDragged"],
        ["a shape no longer in the room", null, 60, 1, "notMoved"],
    ] as const)("%s", (_name, after, dy, scale, expected) => {
        expect(judgeDragDelta({ before, after, delta: { dx: 0, dy }, scale })).toBe(expected);
    });
});
