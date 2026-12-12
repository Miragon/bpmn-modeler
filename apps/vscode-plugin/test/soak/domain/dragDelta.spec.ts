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
        ["twice the units at half the zoom", { x: 260, y: 200 }, 60, 0.5, "asDragged"],
        ["the screen delta at half the zoom", { x: 260, y: 140 }, 60, 0.5, "partial"],
        ["upward", { x: 260, y: 20 }, -60, 1, "asDragged"],
        ["a shape no longer in the room", null, 60, 1, "notMoved"],
    ] as const)("%s", (_name, after, screenDy, scale, expected) => {
        expect(judgeDragDelta({ before, after, screenDelta: { dx: 0, dy: screenDy }, scale })).toBe(
            expected,
        );
    });
});
