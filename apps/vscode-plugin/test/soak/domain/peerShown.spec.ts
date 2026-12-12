import { describe, expect, it } from "vitest";

import { peerShownObservation } from "./peerShown";

const offset = { offsetMs: 500, uncertaintyMs: 2 };

describe("peerShownObservation", () => {
    it("times the drawn change from the peer's write, on the runner's clock", () => {
        expect(
            peerShownObservation({
                writtenAt: 1_000,
                sighting: { domAt: 1_580, paintedAt: 1_590 },
                offset,
            }),
        ).toEqual({
            writtenAt: 1_000,
            shownMs: 90,
            domMs: 80,
            clockUncertaintyMs: 2,
            outcome: "shown",
        });
    });

    it("reads a change never drawn as not shown", () => {
        expect(peerShownObservation({ writtenAt: 1_000, sighting: null, offset })).toMatchObject({
            shownMs: null,
            outcome: "notShown",
        });
    });

    it.each([
        ["no clock sample", { domAt: 1_580, paintedAt: 1_590 }, null],
        ["a drawn time before the write", { domAt: 1_400, paintedAt: 1_410 }, offset],
    ])("leaves the time unmeasured with %s", (_name, sighting, clock) => {
        expect(peerShownObservation({ writtenAt: 1_000, sighting, offset: clock })).toMatchObject({
            shownMs: null,
            outcome: "clockUnusable",
        });
    });
});
