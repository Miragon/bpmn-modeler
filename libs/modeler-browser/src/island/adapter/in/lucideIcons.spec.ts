import { CircleX, Play, Square, TriangleAlert } from "lucide";
import { describe, expect, it } from "vitest";

import { CIRCLE_X, PLAY, SQUARE, TRIANGLE_ALERT } from "./lucideIcons";

// The nodes are copied, not imported, so the packages ship four icons and not the whole set.
describe("the vendored Lucide icons", () => {
    it.each([
        ["play", PLAY, Play],
        ["square", SQUARE, Square],
        ["circle-x", CIRCLE_X, CircleX],
        ["triangle-alert", TRIANGLE_ALERT, TriangleAlert],
    ])("keep %s as the pinned Lucide release draws it", (_, vendored, lucide) => {
        expect(vendored).toEqual(lucide);
    });
});
