import { describe, expect, it } from "vitest";

import {
    crossedBy,
    LOOP_DELAY_LIMIT_MS,
    measuredUnder,
    offCanvasMs,
    shownAfterMs,
    spreadOf,
} from "./runTiming";

describe("spreadOf", () => {
    it("gives the median, the 90th percentile and the ends, rounded", () => {
        expect(spreadOf([30.4, 10, 20, 50, 40, 70, 60, 90, 80, 100.6])).toEqual({
            count: 10,
            mean: 55,
            p50: 60,
            p90: 101,
            min: 10,
            max: 101,
        });
    });

    it("gives nothing for no values", () => {
        expect(spreadOf([])).toBeUndefined();
    });
});

describe("measuredUnder", () => {
    const latency = spreadOf([40, 60]);
    const late = (ms: number) => spreadOf([0, ms, ms]);

    it("shows a latency of a run whose loop kept the schedule", () => {
        expect(measuredUnder(late(LOOP_DELAY_LIMIT_MS), latency)).toEqual(latency);
        expect(measuredUnder(undefined, latency)).toEqual(latency);
    });

    it("shows none of a run whose loop ran later than the limit: it would measure the lag", () => {
        expect(measuredUnder(late(LOOP_DELAY_LIMIT_MS + 1), latency)).toBe("not measurable");
    });

    it("shows nothing where nothing was measured", () => {
        expect(measuredUnder(late(2_000), undefined)).toBeUndefined();
    });
});

describe("offCanvasMs", () => {
    const shown = (...texts: Array<[at: number, holdsEdit: boolean]>) =>
        texts.map(([at, holdsEdit]) => ({ at, holdsEdit }));

    it("adds up the times from a text without the edit to the next one with it", () => {
        const texts = shown([10, false], [100, true], [200, false], [250, false], [400, true]);

        expect(offCanvasMs(50, texts)).toBe(200);
        expect(offCanvasMs(5, texts)).toBe(290);
    });

    it("gives nothing for an edit no text took off", () => {
        expect(offCanvasMs(50, shown([10, false], [100, true]))).toBeUndefined();
    });

    it("gives nothing for an edit no text brought back", () => {
        expect(offCanvasMs(50, shown([100, false]))).toBeUndefined();
    });
});

describe("shownAfterMs", () => {
    const shown = [
        { revision: 2, at: 100 },
        { revision: 5, at: 300 },
    ];

    it("counts to the first text at or past the write's revision", () => {
        expect(shownAfterMs({ revision: 3, at: 120 }, shown)).toBe(180);
        expect(shownAfterMs({ revision: 2, at: 60 }, shown)).toBe(40);
    });

    it("gives nothing for a write the page never showed", () => {
        expect(shownAfterMs({ revision: 6, at: 310 }, shown)).toBeUndefined();
    });
});

describe("crossedBy", () => {
    it("names the peer writes that reached the document after the write's revision and before it", () => {
        const peers = [
            { revision: 1, at: 10 },
            { revision: 2, at: 20 },
            { revision: 4, at: 30 },
            { revision: 5, at: 50 },
        ];

        expect(crossedBy({ documentRevision: 1, at: 40 }, peers)).toEqual([peers[1], peers[2]]);
        expect(crossedBy({ documentRevision: undefined, at: 15 }, peers)).toEqual([peers[0]]);
    });
});
