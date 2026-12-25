import { describe, expect, it } from "vitest";

import {
    DocumentSyncOutcome,
    DocumentWriteOutcome,
    documentHoldsSync,
    hostWriteOutcome,
} from "./documentWrite";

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

describe("documentHoldsSync", () => {
    it.each<[DocumentSyncOutcome, boolean]>([
        ["applied", true],
        ["unchanged", true],
        ["merged", true],
        ["alreadyMerged", true],
        ["refused", false],
        ["stale", false],
        ["failed", false],
        [{ partRefused: "sameLines", editedElements: [] }, true],
        [{ refusedMerge: "sameLines", editedElements: [] }, false],
    ])("says whether the document holds a sync answered %j: %s", (outcome, holds) => {
        expect(documentHoldsSync(outcome)).toBe(holds);
    });
});
