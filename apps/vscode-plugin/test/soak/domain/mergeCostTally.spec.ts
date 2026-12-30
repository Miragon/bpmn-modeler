import { describe, expect, it } from "vitest";

import type { CrossingMerge } from "./logLines";
import { addMergeCost, emptyMergeCostTally } from "./mergeCostTally";

const merge = (overrides: Partial<CrossingMerge> = {}): CrossingMerge => ({
    ms: 10,
    attempts: 1,
    unitsTried: 0,
    gateRuns: 1,
    characters: 4_600,
    outcome: "merged",
    ...overrides,
});

describe("addMergeCost", () => {
    it("adds up the merges and the full imports of several tries", () => {
        const tally = emptyMergeCostTally();

        addMergeCost(tally, { merges: [merge(), merge({ ms: 40 })], fullImports: ["threw"] });
        addMergeCost(tally, { merges: [], fullImports: [] });
        addMergeCost(tally, {
            merges: [merge({ ms: 90, unitsTried: 2, outcome: "refused: sameLines" })],
            fullImports: ["threw", "… has no bounds"],
        });

        expect(tally).toEqual({
            mergeMs: [10, 40, 90],
            inParts: 1,
            outcomes: { "merged": 2, "refused: sameLines": 1 },
            fullImports: { "threw": 2, "… has no bounds": 1 },
        });
    });
});
