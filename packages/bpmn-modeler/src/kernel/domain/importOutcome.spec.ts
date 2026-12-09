import { describe, expect, it } from "vitest";

import { type ImportOutcome, restoresInputAfter } from "./importOutcome";

describe("restoresInputAfter", () => {
    it.each<[ImportOutcome, boolean]>([
        ["imported", true],
        ["failed", false],
    ])("after a re-import that %s: %s", (outcome, restores) => {
        expect(restoresInputAfter(outcome)).toBe(restores);
    });
});
