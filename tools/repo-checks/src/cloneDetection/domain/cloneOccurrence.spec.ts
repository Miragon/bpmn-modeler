import { describe, expect, it } from "vitest";

import { type CloneOccurrence, inReportOrder } from "./cloneOccurrence";

function at(path: string, line: number): CloneOccurrence {
    return { path, line, name: `${path}:${line}` };
}

describe("inReportOrder", () => {
    it("orders each group's occurrences by path and line, and the groups by their first one", () => {
        const groups = inReportOrder([
            { occurrences: [at("b.ts", 1), at("a.ts", 9)] },
            { occurrences: [at("a.ts", 12), at("a.ts", 2)] },
            { occurrences: [at("a.ts", 5), at("c.ts", 1)] },
        ]);

        expect(groups).toEqual([
            { occurrences: [at("a.ts", 2), at("a.ts", 12)] },
            { occurrences: [at("a.ts", 5), at("c.ts", 1)] },
            { occurrences: [at("a.ts", 9), at("b.ts", 1)] },
        ]);
    });
});
