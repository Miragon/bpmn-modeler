import { describe, expect, it } from "vitest";

import { crossedBy, LOOP_DELAY_LIMIT_MS, measuredUnder, spreadOf } from "./runTiming";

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
