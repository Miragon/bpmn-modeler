import { describe, expect, it } from "vitest";

import { DocumentWriteOutcome, hostWriteOutcome } from "./documentWrite";

describe("hostWriteOutcome", () => {
    it.each<[DocumentWriteOutcome, boolean, DocumentWriteOutcome]>([
        ["applied", false, "applied"],
        ["applied", true, "applied"],
        ["unchanged", false, "unchanged"],
        ["unchanged", true, "unchanged"],
        ["refused", false, "refused"],
        ["refused", true, "stale"],
        ["stale", false, "stale"],
        ["stale", true, "stale"],
    ])(
        "reads the host's %s, revision moved during the write: %s, as %s",
        (answer, moved, expected) => {
            expect(hostWriteOutcome(answer, moved)).toBe(expected);
        },
    );
});
