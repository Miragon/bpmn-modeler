import { describe, expect, it } from "vitest";

import { canZoomIn, canZoomOut, nextZoom, ZOOM_LIMITS } from "./zoomSteps";

describe("the zoom steps", () => {
    it.each([
        [0.95, 1, 1.35],
        [0.95, -1, 0.74],
        [0.2, 1, 0.3],
        [4, -1, 3.31],
        [1, 1, 1.35],
        [1, -1, 0.74],
        [3.31, 1, 4],
        [0.22, -1, 0.2],
        [0.1, 1, 0.3],
        [5, -1, 3.31],
    ])("go from %s by %s to %s, starting at the nearest full step", (current, direction, next) => {
        expect(nextZoom(current, direction as 1 | -1)).toBe(next);
    });

    it("stop at the limits", () => {
        expect(nextZoom(ZOOM_LIMITS.min, -1)).toBe(ZOOM_LIMITS.min);
        expect(nextZoom(ZOOM_LIMITS.max, 1)).toBe(ZOOM_LIMITS.max);
    });

    it.each([
        [0.2, false, true],
        [0.15, false, true],
        [1, true, true],
        [4, true, false],
        [4.5, true, false],
    ])("at %s can zoom out: %s, in: %s", (zoom, out, into) => {
        expect(canZoomOut(zoom)).toBe(out);
        expect(canZoomIn(zoom)).toBe(into);
    });
});
