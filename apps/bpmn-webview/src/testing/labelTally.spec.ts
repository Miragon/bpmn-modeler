import { describe, expect, it } from "vitest";

import type { LabelsOffPlay } from "./labelBounds";
import { emptyLabelTally, labelWords, tallyLabels } from "./labelTally";

const NONE: LabelsOffPlay = { displaced: [], resized: [], unmatched: [], missing: [] };

describe("tallyLabels", () => {
    it("counts a judged merge once per kind of label off, however many labels it has off", () => {
        const tally = emptyLabelTally();

        tallyLabels(tally, { ...NONE, displaced: ["A", "B"], missing: ["C"] }, ["D"]);
        tallyLabels(tally, NONE, []);

        expect(tally).toEqual({
            cleanMerges: 2,
            judged: 2,
            displaced: 1,
            resized: 0,
            unmatched: 0,
            missing: 1,
            far: 1,
        });
    });

    it("counts a far label of a merge it could not judge against the play", () => {
        const tally = emptyLabelTally();

        tallyLabels(tally, undefined, ["A"]);

        expect(tally).toEqual({ ...emptyLabelTally(), cleanMerges: 1, far: 1 });
    });
});

describe("labelWords", () => {
    it("says ok where no label is off the play and none is far", () => {
        expect(labelWords(NONE, [])).toEqual(["labels=ok"]);
    });

    it.each([
        ["displaced", { ...NONE, displaced: ["A"] }, ["labels=off", "displaced=A"]],
        ["resized", { ...NONE, resized: ["A", "B"] }, ["labels=off", "resized=A,B"]],
        ["unmatched", { ...NONE, unmatched: ["A"] }, ["labels=off", "unmatched=A"]],
        ["missing", { ...NONE, missing: ["A"] }, ["labels=off", "missing=A"]],
    ])("says off where a label is %s", (_, off, words) => {
        expect(labelWords(off, [])).toEqual(words);
    });

    it("names a re-homed label by both ids", () => {
        expect(labelWords({ ...NONE, unmatched: ["Flow_new"], missing: ["Flow_5"] }, [])).toEqual([
            "labels=off",
            "unmatched=Flow_new",
            "missing=Flow_5",
        ]);
    });

    it("adds far labels apart from the play's verdict", () => {
        expect(labelWords(NONE, ["A"])).toEqual(["labels=ok", "far=A"]);
    });

    it("says not judged where the play failed", () => {
        expect(labelWords(undefined, ["A"])).toEqual(["labels=notJudged", "far=A"]);
    });
});
