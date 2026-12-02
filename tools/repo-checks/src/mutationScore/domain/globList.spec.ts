import { describe, expect, it } from "vitest";

import { GlobList } from "./globList";

const exact = (glob: string, path: string): boolean => glob === path;

describe("a glob list", () => {
    it.each([
        { case: "a path one glob matches", path: "a.ts", matches: true },
        { case: "a path no glob matches", path: "c.ts", matches: false },
        { case: "a path a `!` glob takes back", path: "b.ts", matches: false },
    ])("matches $case: $matches", ({ path, matches }) => {
        expect(new GlobList(["a.ts", "b.ts", "!b.ts"], exact).matches(path)).toBe(matches);
    });

    it("matches nothing with only `!` globs", () => {
        expect(new GlobList(["!a.ts"], exact).matches("b.ts")).toBe(false);
    });
});
