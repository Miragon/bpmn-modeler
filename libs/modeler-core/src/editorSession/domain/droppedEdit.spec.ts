import { describe, expect, it } from "vitest";

import {
    DocumentSyncOutcome,
    documentHoldsWrite,
    writeBaseRevision,
    writeChangedDocument,
} from "./documentWrite";
import { DroppedEditCause, lostEditCause } from "./droppedEdit";

describe("lostEditCause", () => {
    it.each<[string, DocumentSyncOutcome, DroppedEditCause | undefined]>([
        ["counts a sync made against a replaced revision as lost", "stale", "staleRevision"],
        ["counts a write the editor refused as lost", "refused", "writeRefused"],
        ["keeps an applied write", "applied", undefined],
        ["keeps a write whose content the document already held", "unchanged", undefined],
        [
            "reports no lost edit for a write that threw: its error is already shown",
            "failed",
            undefined,
        ],
    ])("%s", (_case, outcome, cause) => {
        expect(lostEditCause(outcome)).toBe(cause);
    });
});

describe("documentWrite", () => {
    it.each<[DocumentSyncOutcome, boolean, boolean]>([
        ["applied", true, true],
        ["unchanged", true, false],
        ["refused", false, false],
        ["stale", false, false],
        ["failed", false, false],
    ])(
        "a %s write: the document holds it %s, it changed the document %s",
        (outcome, holds, changed) => {
            expect(documentHoldsWrite(outcome)).toBe(holds);
            expect(writeChangedDocument(outcome)).toBe(changed);
        },
    );
});

describe("writeBaseRevision", () => {
    it.each<[number | undefined, number]>([
        [undefined, 0],
        [0, 0],
        [3, 3],
    ])("reads a write made against %s as made against revision %s", (revision, base) => {
        expect(writeBaseRevision(revision)).toBe(base);
    });
});
