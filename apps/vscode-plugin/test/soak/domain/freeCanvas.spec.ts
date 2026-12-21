import { describe, expect, it } from "vitest";

import { freeCanvas } from "./freeCanvas";

const container = { left: 350, top: 90, right: 870, bottom: 770 };
const palette = { left: 365, top: 102, right: 438, bottom: 572 };
const readOnlyBanner = { left: 366, top: 154, right: 858, bottom: 218 };

describe("freeCanvas", () => {
    it.each([
        [
            "above the bottom controls, with nothing else over it",
            { palette: null, readOnlyBanner: null },
            { left: 360, top: 100, right: 860, bottom: 680 },
        ],
        [
            "right of the palette",
            { palette, readOnlyBanner: null },
            { left: 448, top: 100, right: 860, bottom: 680 },
        ],
        [
            "below the read-only banner, which leaves no row above it",
            { palette, readOnlyBanner },
            { left: 448, top: 228, right: 860, bottom: 680 },
        ],
        [
            "all of its own area when both lie outside it",
            {
                palette: { left: 0, top: 102, right: 73, bottom: 572 },
                readOnlyBanner: { left: 366, top: 0, right: 858, bottom: 60 },
            },
            { left: 360, top: 100, right: 860, bottom: 680 },
        ],
    ] as const)("is the canvas %s", (_name, cover, free) => {
        expect(freeCanvas(container, cover)).toEqual(free);
    });
});
