import { describe, expect, it } from "vitest";

import { CrossingMergeCost, crossingMergeLogLine } from "./crossingMergeLog";
import { DocumentSyncOutcome } from "./documentWrite";

const COST: CrossingMergeCost = {
    ms: 45.24,
    attempts: 1,
    unitsTried: 0,
    gateRuns: 1,
    characters: 312691,
};
const editedElements = [{ elementId: "Task_1", elementName: "Check the secret" }];

describe("crossingMergeLogLine", () => {
    it.each<[DocumentSyncOutcome, string]>([
        ["merged", "merged"],
        ["alreadyMerged", "alreadyMerged"],
        [{ partRefused: "sameLines", editedElements }, "merged in part, dropped: sameLines"],
        [{ refusedMerge: "invalidMerge", editedElements }, "refused: invalidMerge"],
        ["stale", "stale"],
        ["refused", "refused by the editor"],
        ["failed", "failed"],
    ])("says what the merge cost and how it ended, for %j", (outcome, ended) => {
        expect(crossingMergeLogLine("order.bpmn", COST, outcome)).toBe(
            `order.bpmn: crossing merge took 45.2 ms (attempts 1, units tried 0, gate runs 1, document 312691 characters): ${ended}`,
        );
    });

    it("counts what the merge tried", () => {
        const cost = { ms: 2700, attempts: 3, unitsTried: 8, gateRuns: 11, characters: 20 };

        expect(crossingMergeLogLine("order.bpmn", cost, "merged")).toBe(
            "order.bpmn: crossing merge took 2700.0 ms (attempts 3, units tried 8, gate runs 11, document 20 characters): merged",
        );
    });
});
