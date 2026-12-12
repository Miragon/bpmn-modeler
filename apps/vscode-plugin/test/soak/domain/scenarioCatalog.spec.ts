import { describe, expect, it } from "vitest";

import { limitsOf } from "./scenarioCatalog";

const MECHANISM_B = /mechanism B of design-iq#522 \(files over 192 KiB\) is not covered/;
const SMALL = 4_600;
const LARGE = 310_621;

describe("limitsOf", () => {
    it("says save does not cover mechanism B on a small model", () => {
        expect(limitsOf(["save"], SMALL).join("\n")).toMatch(MECHANISM_B);
    });

    it.each([
        [["save", "save-large-change"], LARGE, false],
        [["save-large-change"], LARGE, false],
        [["save"], LARGE, true],
        [["save", "save-large-change"], SMALL, true],
    ] as const)("of %j on %i bytes names mechanism B: %s", (scenarios, bytes, named) => {
        expect(MECHANISM_B.test(limitsOf(scenarios, bytes).join("\n"))).toBe(named);
    });

    it("says a large-model save on a small model reaches no mechanism B", () => {
        expect(limitsOf(["save-large-change"], SMALL).join("\n")).toMatch(
            /save-large-change: the fixture is below 192 KiB/,
        );
    });
});
