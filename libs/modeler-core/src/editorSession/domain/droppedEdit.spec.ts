import { describe, expect, it } from "vitest";

import {
    DocumentSyncOutcome,
    DocumentWriteOutcome,
    documentHoldsMergedEdit,
    documentHoldsWrite,
    writeBaseRevision,
    writeChangedDocument,
} from "./documentWrite";
import type { PageEditLoss } from "@miragon/bpmn-modeler-types/domain";

import {
    DroppedEdit,
    DroppedEditCause,
    droppedPageEdit,
    droppedScriptEdit,
    droppedSyncEdit,
    lostEditCause,
} from "./droppedEdit";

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
        ["keeps an edit merged into the change that crossed it", "merged", undefined],
        ["keeps an edit the document already held merged", "alreadyMerged", undefined],
        [
            "counts an edit the merge refused as made against a replaced revision",
            { refusedMerge: "sameLines", editedElements: [] },
            "staleRevision",
        ],
        [
            "counts the part of an edit the merge left out as made against a replaced revision",
            { partRefused: "sameLines", editedElements: [] },
            "staleRevision",
        ],
    ])("%s", (_case, outcome, cause) => {
        expect(lostEditCause(outcome)).toBe(cause);
    });
});

describe("droppedSyncEdit", () => {
    it.each<[string, DocumentSyncOutcome, DroppedEdit | undefined]>([
        ["drops a stale sync without naming an element", "stale", { cause: "staleRevision" }],
        ["drops a refused write", "refused", { cause: "writeRefused" }],
        ["keeps a merged sync", "merged", undefined],
        [
            "drops a sync the merge refused with the reason and the elements it changed",
            {
                refusedMerge: "sameLines",
                editedElements: [{ elementId: "Task_1", elementName: "Ship order" }],
            },
            {
                cause: "staleRevision",
                refusedMerge: "sameLines",
                elements: [{ elementId: "Task_1", elementName: "Ship order" }],
            },
        ],
        [
            "drops only the part of a sync that was not merged with it",
            { partRefused: "sameLines", editedElements: [{ elementId: "Task_1" }] },
            {
                cause: "staleRevision",
                refusedMerge: "sameLines",
                inPart: true,
                elements: [{ elementId: "Task_1" }],
            },
        ],
        [
            "says the page cannot show a document the merge could not read",
            { refusedMerge: "unreadableDocument", editedElements: [] },
            {
                cause: "staleRevision",
                refusedMerge: "unreadableDocument",
                elements: [],
                fileNotShown: true,
            },
        ],
    ])("%s", (_case, outcome, dropped) => {
        expect(droppedSyncEdit(outcome)).toEqual(dropped);
    });

    it.each<[string, DocumentSyncOutcome, DroppedEdit | undefined]>([
        ["a stale sync", "stale", { cause: "staleRevision", fileNotShown: true }],
        [
            "a sync the merge refused",
            { refusedMerge: "noBase", editedElements: [] },
            {
                cause: "staleRevision",
                refusedMerge: "noBase",
                elements: [],
                fileNotShown: true,
            },
        ],
        [
            "a refused write, whose notice names no file content",
            "refused",
            { cause: "writeRefused" },
        ],
    ])("says a page owed its document does not show the file for %s", (_case, outcome, dropped) => {
        expect(droppedSyncEdit(outcome, { owesDocument: true })).toEqual(dropped);
    });
});

describe("droppedPageEdit", () => {
    it.each<[string, PageEditLoss, DroppedEdit]>([
        [
            "reads a label an outside change replaced as made against a replaced revision",
            {
                edit: "labelEdit",
                reason: "outsideChange",
                elementId: "Task_1",
                elementName: "Check order",
                text: "Ship it",
            },
            {
                cause: "staleRevision",
                lost: {
                    edit: "labelEdit",
                    elementId: "Task_1",
                    elementName: "Check order",
                    text: "Ship it",
                },
            },
        ],
        [
            "keeps a drag a failed re-import ended apart",
            { edit: "gesture", reason: "importFailed", elementId: "Task_1" },
            { cause: "importFailed", lost: { edit: "gesture", elementId: "Task_1" } },
        ],
        [
            "keeps a command that threw apart",
            { edit: "command", reason: "commandFailed" },
            { cause: "commandFailed", lost: { edit: "command" } },
        ],
        [
            "keeps an edit the read-only canvas refused apart",
            { edit: "refusedEdit", reason: "documentUnreadable" },
            { cause: "documentUnreadable", lost: { edit: "refusedEdit" } },
        ],
    ])("%s", (_case, loss, dropped) => {
        expect(droppedPageEdit(loss)).toEqual(dropped);
    });
});

describe("droppedScriptEdit", () => {
    it.each<[string, Parameters<typeof droppedScriptEdit>, DroppedEdit]>([
        [
            "names the element whose script changed outside",
            [{ elementId: "Task_Ship", elementName: "Ship order" }, "scriptRefused"],
            {
                cause: "scriptRefused",
                elements: [{ elementId: "Task_Ship", elementName: "Ship order" }],
            },
        ],
        [
            "names an element without a name by its id",
            [{ elementId: "Task_Ship" }, "scriptRefused"],
            { cause: "scriptRefused", elements: [{ elementId: "Task_Ship" }] },
        ],
        [
            "names the element of a script edit the core could not write",
            [{ elementId: "Task_Ship", elementName: "Ship order" }, "scriptUnwritten"],
            {
                cause: "scriptUnwritten",
                elements: [{ elementId: "Task_Ship", elementName: "Ship order" }],
            },
        ],
    ])("%s", (_case, [element, cause], dropped) => {
        expect(droppedScriptEdit(element, cause)).toEqual(dropped);
    });
});

describe("documentWrite", () => {
    it.each<[DocumentWriteOutcome, boolean, boolean]>([
        ["applied", true, true],
        ["unchanged", true, false],
        ["refused", false, false],
        ["stale", false, false],
    ])(
        "a %s write: the document holds it %s, it changed the document %s",
        (outcome, holds, changed) => {
            expect(documentHoldsWrite(outcome)).toBe(holds);
            expect(writeChangedDocument(outcome)).toBe(changed);
        },
    );

    it("counts a write that threw as no change of the document", () => {
        expect(writeChangedDocument("failed")).toBe(false);
    });
});

describe("documentHoldsMergedEdit", () => {
    it.each<[string, DocumentSyncOutcome, boolean]>([
        ["holds an edit merged into the change that crossed it", "merged", true],
        ["holds an edit it already held merged", "alreadyMerged", true],
        ["does not count an applied write: the document holds its text", "applied", false],
        ["does not hold a stale edit", "stale", false],
        [
            "does not hold an edit the merge refused",
            { refusedMerge: "invalidMerge", editedElements: [] },
            false,
        ],
    ])("%s", (_case, outcome, held) => {
        expect(documentHoldsMergedEdit(outcome)).toBe(held);
    });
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
