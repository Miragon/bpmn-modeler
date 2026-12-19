import { describe, expect, it } from "vitest";

import { type ImportOutcome, restoresInputAfter, restoresViewAfter } from "./importOutcome";

describe("restoresInputAfter", () => {
    it.each<[ImportOutcome, boolean]>([
        ["imported", true],
        ["failed", false],
    ])("after a re-import that %s: %s", (outcome, restores) => {
        expect(restoresInputAfter(outcome)).toBe(restores);
    });
});

describe("restoresViewAfter", () => {
    it.each<[ImportOutcome, boolean, boolean]>([
        ["imported", true, true],
        ["failed", true, true],
        ["failed", false, false],
    ])("after a re-import that %s, cleared %s: %s", (outcome, cleared, restores) => {
        expect(restoresViewAfter(outcome, cleared)).toBe(restores);
    });
});
