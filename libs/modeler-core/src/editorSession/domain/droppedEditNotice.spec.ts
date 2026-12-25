import { describe, expect, it } from "vitest";

import type { PageEditLoss } from "@miragon/bpmn-modeler-types/domain";

import { MergeRefusal } from "./documentWrite";
import { DroppedEdit, DroppedEditCause, droppedPageEdit, HostLossCause } from "./droppedEdit";
import {
    DROPPED_EDIT_NOTICE_ID,
    droppedEditLogLine,
    droppedEditNotice,
    refusedForOutsideChangeLogLine,
    scriptEditLogLine,
    SHOW_LOG_LABEL,
    UnwrittenScriptEdit,
} from "./droppedEditNotice";

const drop = (cause: HostLossCause): DroppedEdit => ({ cause });
const pageDrop = (loss: PageEditLoss): DroppedEdit => droppedPageEdit(loss);
const STALE = "the file changed at the same time, and the editor now shows the file's content";
const UNREADABLE =
    "the editor cannot read the file's current content, so the diagram is read-only until it can";

describe("droppedEditNotice", () => {
    it.each<[HostLossCause, string]>([
        [
            "staleRevision",
            "Your last edit in order.bpmn was discarded: the file changed at the same time, and the editor now shows the file's content.",
        ],
        ["writeRefused", "Your last edit in order.bpmn could not be written to the file."],
        [
            "exportFailed",
            "Your last edit in order.bpmn could not be written to the file: the editor could not export it.",
        ],
    ])("names the file and the reason of a single %s drop", (cause, message) => {
        expect(droppedEditNotice("order.bpmn", [drop(cause)]).message).toBe(message);
    });

    // A page reports its own causes only with the edit it lost; these name no element.
    it.each<[DroppedEditCause, DroppedEdit, string]>([
        [
            "staleRevision",
            drop("staleRevision"),
            "Some of your recent edits in order.bpmn were discarded: the file changed at the same time, and the editor now shows the file's content.",
        ],
        [
            "writeRefused",
            drop("writeRefused"),
            "Some of your recent edits in order.bpmn could not be written to the file.",
        ],
        [
            "exportFailed",
            drop("exportFailed"),
            "Some of your recent edits in order.bpmn could not be written to the file: the editor could not export it.",
        ],
        [
            "importFailed",
            pageDrop({ edit: "gesture", reason: "importFailed" }),
            "Some of your recent edits in order.bpmn were discarded: the editor could not show the file's new content.",
        ],
        [
            "commandFailed",
            pageDrop({ edit: "command", reason: "commandFailed" }),
            "Some edits in order.bpmn failed and were stopped: what they changed before they failed stays in the diagram.",
        ],
        [
            "documentUnreadable",
            pageDrop({ edit: "refusedEdit", reason: "documentUnreadable" }),
            `Some edits in order.bpmn were not applied: ${UNREADABLE}.`,
        ],
    ])("speaks of edits, without a count, for several %s drops", (_cause, dropped, message) => {
        expect(droppedEditNotice("order.bpmn", [dropped, dropped]).message).toBe(message);
    });

    it.each<[string, DroppedEdit[], string]>([
        [
            "one edit",
            [{ cause: "staleRevision", fileNotShown: true }],
            "Your last edit in order.bpmn was discarded: the file changed at the same time.",
        ],
        [
            "several edits",
            [
                { cause: "staleRevision", fileNotShown: true },
                { cause: "staleRevision", fileNotShown: true },
            ],
            "Some of your recent edits in order.bpmn were discarded: the file changed at the same time.",
        ],
        [
            "a window where one page showed the file and one did not",
            [{ cause: "staleRevision" }, { cause: "staleRevision", fileNotShown: true }],
            "Some of your recent edits in order.bpmn were discarded: the file changed at the same time.",
        ],
        [
            "a label the page lost to an outside change, which it imported",
            [pageDrop({ edit: "labelEdit", reason: "outsideChange", text: "Ship it" })],
            `Your label "Ship it" in order.bpmn was discarded: ${STALE}.`,
        ],
    ])(
        "says the editor shows the file's content only where it does, for %s",
        (_case, drops, message) => {
            expect(
                droppedEditNotice("order.bpmn", drops as [DroppedEdit, ...DroppedEdit[]]).message,
            ).toBe(message);
        },
    );

    it("points to the log once any drop of the window has another cause", () => {
        expect(
            droppedEditNotice("order.bpmn", [
                drop("writeRefused"),
                drop("writeRefused"),
                drop("exportFailed"),
            ]).message,
        ).toBe(
            "Some of your recent edits in order.bpmn did not reach the file. The log lists them.",
        );
    });

    it("points to the log for mixed causes", () => {
        expect(
            droppedEditNotice("order.bpmn", [drop("staleRevision"), drop("writeRefused")]).message,
        ).toBe(
            "Some of your recent edits in order.bpmn did not reach the file. The log lists them.",
        );
    });

    it("names the element and the text of a label a peer's rename replaced", () => {
        expect(
            droppedEditNotice("order.bpmn", [
                pageDrop({
                    edit: "labelEdit",
                    reason: "outsideChange",
                    elementId: "Task_1",
                    elementName: "Check order",
                    text: "Ship it",
                }),
            ]).message,
        ).toBe(`Your label "Ship it" for "Check order" in order.bpmn was discarded: ${STALE}.`);
    });

    it.each<[string, PageEditLoss, string]>([
        [
            "panel input of an unnamed element by its id",
            { edit: "panelInput", reason: "outsideChange", elementId: "Flow_1", text: "x > 1" },
            `Your input "x > 1" for Flow_1 in order.bpmn was discarded: ${STALE}.`,
        ],
        [
            "panel input that is no text",
            { edit: "panelInput", reason: "outsideChange", elementId: "Task_1", elementName: "A" },
            `Your input for "A" in order.bpmn was discarded: ${STALE}.`,
        ],
        [
            "an empty label",
            { edit: "labelEdit", reason: "outsideChange", elementId: "Task_1", text: "" },
            `Your label for Task_1 in order.bpmn was discarded: ${STALE}.`,
        ],
        [
            "a drag of a removed element",
            { edit: "gesture", reason: "outsideChange", elementId: "Task_1", elementName: "A" },
            `Your drag of "A" in order.bpmn was ended: ${STALE}.`,
        ],
        [
            "a drag of no known element",
            { edit: "gesture", reason: "outsideChange" },
            `Your drag in order.bpmn was ended: ${STALE}.`,
        ],
        [
            "a label a failed re-import dropped",
            { edit: "labelEdit", reason: "importFailed", elementId: "Task_1", text: "Ship it" },
            `Your label "Ship it" for Task_1 in order.bpmn was discarded: the editor could not show the file's new content.`,
        ],
        [
            "a command that threw on a named element",
            { edit: "command", reason: "commandFailed", elementId: "Task_1", elementName: "A" },
            `An edit of "A" in order.bpmn failed and was stopped: what it changed before it failed stays in the diagram.`,
        ],
        [
            "a command that threw on no known element",
            { edit: "command", reason: "commandFailed" },
            `An edit in order.bpmn failed and was stopped: what it changed before it failed stays in the diagram.`,
        ],
        [
            "an edit the read-only canvas refused",
            { edit: "refusedEdit", reason: "documentUnreadable" },
            `An edit in order.bpmn was not applied: ${UNREADABLE}.`,
        ],
        [
            "an edit of a named element the read-only canvas refused",
            {
                edit: "refusedEdit",
                reason: "documentUnreadable",
                elementId: "Task_1",
                elementName: "A",
            },
            `An edit of "A" in order.bpmn was not applied: ${UNREADABLE}.`,
        ],
        [
            "a label of no known element",
            { edit: "labelEdit", reason: "outsideChange", text: "Ship it" },
            `Your label "Ship it" in order.bpmn was discarded: ${STALE}.`,
        ],
        [
            "panel input of no known element",
            { edit: "panelInput", reason: "outsideChange", text: "Approve" },
            `Your input "Approve" in order.bpmn was discarded: ${STALE}.`,
        ],
        [
            "a name with spaces around it, trimmed, and one of 40 characters, kept whole",
            {
                edit: "labelEdit",
                reason: "outsideChange",
                elementName: "  Check order  ",
                text: "y".repeat(40),
            },
            `Your label "${"y".repeat(40)}" for "Check order" in order.bpmn was discarded: ${STALE}.`,
        ],
        [
            "a long text and name on one line, clipped",
            {
                edit: "labelEdit",
                reason: "outsideChange",
                elementName: `Check   the ${"o".repeat(40)}`,
                text: `Ship\n  it ${"x".repeat(40)}`,
            },
            `Your label "Ship it ${"x".repeat(31)}…" for "Check the ${"o".repeat(29)}…" in order.bpmn was discarded: ${STALE}.`,
        ],
    ])("names %s", (_case, loss, message) => {
        expect(droppedEditNotice("order.bpmn", [pageDrop(loss)]).message).toBe(message);
    });

    it("names the elements of several drops, at most three", () => {
        const renamed = (elementName: string): DroppedEdit =>
            pageDrop({ edit: "labelEdit", reason: "outsideChange", elementName, text: "x" });

        expect(droppedEditNotice("order.bpmn", [renamed("A"), renamed("A")]).message).toBe(
            `Some of your recent edits in order.bpmn (on "A") were discarded: ${STALE}.`,
        );
        expect(droppedEditNotice("order.bpmn", [renamed("A"), renamed("B")]).message).toBe(
            `Some of your recent edits in order.bpmn (on "A" and "B") were discarded: ${STALE}.`,
        );
        expect(
            droppedEditNotice("order.bpmn", [renamed("A"), renamed("B"), renamed("C")]).message,
        ).toBe(
            `Some of your recent edits in order.bpmn (on "A", "B" and "C") were discarded: ${STALE}.`,
        );
        expect(
            droppedEditNotice(
                "order.bpmn",
                ["A", "B", "C", "D", "E"].map((name) => renamed(name)) as [DroppedEdit],
            ).message,
        ).toBe(
            `Some of your recent edits in order.bpmn (on "A", "B", "C" and 2 more) were discarded: ${STALE}.`,
        );
    });

    it("reads a page's loss and the host's stale drop in one window as one cause, naming the element", () => {
        expect(
            droppedEditNotice("order.bpmn", [
                drop("staleRevision"),
                pageDrop({
                    edit: "panelInput",
                    reason: "outsideChange",
                    elementId: "Task_1",
                    elementName: "Check order",
                    text: "Approve",
                }),
            ]).message,
        ).toBe(
            `Some of your recent edits in order.bpmn (on "Check order") were discarded: ${STALE}.`,
        );
    });

    it("points to the log for a label the read-only lock ended beside an edit it refused", () => {
        expect(
            droppedEditNotice("order.bpmn", [
                pageDrop({ edit: "labelEdit", reason: "importFailed", text: "Ship it" }),
                pageDrop({ edit: "refusedEdit", reason: "documentUnreadable" }),
            ]).message,
        ).toBe(
            "Some of your recent edits in order.bpmn did not reach the file. The log lists them.",
        );
    });

    it("points to the log for a command that threw beside a refused write", () => {
        expect(
            droppedEditNotice("order.bpmn", [
                pageDrop({ edit: "command", reason: "commandFailed" }),
                drop("writeRefused"),
            ]).message,
        ).toBe(
            "Some of your recent edits in order.bpmn did not reach the file. The log lists them.",
        );
    });

    it.each<[string, DroppedEdit, string]>([
        [
            "a named element",
            {
                cause: "staleRevision",
                elements: [{ elementId: "Task_Ship", elementName: "Ship order" }],
            },
            `Your last edit of "Ship order" in order.bpmn was discarded: ${STALE}.`,
        ],
        [
            "an element without a name by its id",
            { cause: "staleRevision", elements: [{ elementId: "Flow_1" }] },
            `Your last edit of Flow_1 in order.bpmn was discarded: ${STALE}.`,
        ],
        [
            "two elements",
            {
                cause: "staleRevision",
                elements: [
                    { elementId: "Task_Ship", elementName: "Ship order" },
                    { elementId: "Flow_1" },
                ],
            },
            `Your last edit of "Ship order" and Flow_1 in order.bpmn was discarded: ${STALE}.`,
        ],
        [
            "no element where the merge names none",
            { cause: "staleRevision", elements: [] },
            `Your last edit in order.bpmn was discarded: ${STALE}.`,
        ],
    ])("names %s of a sync the merge refused", (_case, dropped, message) => {
        expect(droppedEditNotice("order.bpmn", [dropped]).message).toBe(message);
    });

    it("names the elements of syncs the merge refused beside a page's loss", () => {
        expect(
            droppedEditNotice("order.bpmn", [
                { cause: "staleRevision", elements: [{ elementId: "T1", elementName: "A" }] },
                pageDrop({
                    edit: "labelEdit",
                    reason: "outsideChange",
                    elementId: "T2",
                    elementName: "B",
                }),
                { cause: "staleRevision", elements: [{ elementId: "T1", elementName: "A" }] },
            ]).message,
        ).toBe(
            `Some of your recent edits in order.bpmn (on "A" and "B") were discarded: ${STALE}.`,
        );
    });

    it.each<[string, DroppedEdit[], string]>([
        [
            "names the script and says the tab shows the file's script",
            [
                {
                    cause: "scriptRefused",
                    elements: [{ elementId: "Task_Ship", elementName: "Ship" }],
                },
            ],
            `Your edit of the script of "Ship" in order.bpmn was not written: the file's script changed at the same time, and the script tab now shows the file's script.`,
        ],
        [
            "names the script of an element without a name by its id",
            [{ cause: "scriptRefused", elements: [{ elementId: "Task_Ship" }] }],
            "Your edit of the script of Task_Ship in order.bpmn was not written: the file's script changed at the same time, and the script tab now shows the file's script.",
        ],
        [
            "speaks of a script where it knows no element",
            [{ cause: "scriptRefused" }],
            "Your edit of a script in order.bpmn was not written: the file's script changed at the same time, and the script tab now shows the file's script.",
        ],
        [
            "names the scripts of several refused edits",
            [
                {
                    cause: "scriptRefused",
                    elements: [{ elementId: "Task_Ship", elementName: "Ship" }],
                },
                { cause: "scriptRefused", elements: [{ elementId: "Task_Pack" }] },
            ],
            `Some of your recent edits in order.bpmn (on "Ship" and Task_Pack) were not written: the file's scripts changed at the same time, and their tabs now show the file's scripts.`,
        ],
        [
            "names the script of an edit the core could not write and says the tab still shows it",
            [
                {
                    cause: "scriptUnwritten",
                    elements: [{ elementId: "Task_Ship", elementName: "Ship" }],
                },
            ],
            `Your edit of the script of "Ship" in order.bpmn could not be written to the file: the script tab still shows it.`,
        ],
        [
            "names the scripts of several edits the core could not write",
            [
                {
                    cause: "scriptUnwritten",
                    elements: [{ elementId: "Task_Ship", elementName: "Ship" }],
                },
                { cause: "scriptUnwritten", elements: [{ elementId: "Task_Pack" }] },
            ],
            `Some of your recent edits in order.bpmn (on "Ship" and Task_Pack) could not be written to the file: their script tabs still show them.`,
        ],
        [
            "points to the log beside a stale sync",
            [
                { cause: "scriptRefused", elements: [{ elementId: "Task_Ship" }] },
                { cause: "staleRevision" },
            ],
            "Some of your recent edits in order.bpmn did not reach the file. The log lists them.",
        ],
    ])("%s for a script tab's edit", (_case, drops, message) => {
        expect(
            droppedEditNotice("order.bpmn", drops as [DroppedEdit, ...DroppedEdit[]]).message,
        ).toBe(message);
    });

    it("is a warning with one Show Log action", () => {
        const notice = droppedEditNotice("order.bpmn", [drop("writeRefused")]);

        expect(notice).toMatchObject({ id: DROPPED_EDIT_NOTICE_ID, tone: "warning" });
        expect(notice.actions).toEqual([{ label: SHOW_LOG_LABEL, value: "showLog" }]);
    });
});

describe("droppedEditLogLine", () => {
    it("gives both revisions of a stale sync", () => {
        expect(
            droppedEditLogLine("order.bpmn", "staleRevision", {
                via: "sync",
                documentRevision: 2,
                hostRevision: 3,
            }),
        ).toBe(
            "order.bpmn: an edit from the editor's sync was not written: it was made against revision 2, and the document is at revision 3.",
        );
    });

    it("names a refused write of the save flush", () => {
        expect(droppedEditLogLine("order.bpmn", "writeRefused", { via: "save" })).toBe(
            "order.bpmn: an edit from the save flush was not written: the editor refused the write.",
        );
    });

    it("names no newer revision when the host refused a change the core has not heard of", () => {
        expect(
            droppedEditLogLine("order.bpmn", "staleRevision", {
                via: "sync",
                documentRevision: 2,
                hostRevision: 2,
            }),
        ).toBe(
            "order.bpmn: an edit from the editor's sync was not written: it was made against revision 2, and the document changed since.",
        );
    });

    it("names no newer revision when the host's revision is not known", () => {
        expect(
            droppedEditLogLine("order.bpmn", "staleRevision", { via: "sync", documentRevision: 2 }),
        ).toBe(
            "order.bpmn: an edit from the editor's sync was not written: it was made against revision 2, and the document changed since.",
        );
    });

    it.each<[MergeRefusal, string]>([
        ["noBase", "the text it was made on is not known"],
        [
            "sameLines",
            "it and the document's change touch the same lines, and the document's change was kept",
        ],
        ["lineBound", "one of the changes takes more than 1000 line edits"],
        [
            "invalidMerge",
            "merged, it would not be a valid BPMN diagram, would change its engine, would draw a connection off its shapes or would move a change into another element",
        ],
        [
            "sameProperty",
            "it and the document's change both changed the same property of one element, and the document's change was kept",
        ],
        ["unreadableDocument", "the document's current content is not a valid BPMN diagram"],
        ["keptChanging", "the document kept changing while it was merged"],
    ])("says why the merge refused a stale sync (%s)", (refusedMerge, why) => {
        expect(
            droppedEditLogLine("order.bpmn", "staleRevision", {
                via: "sync",
                documentRevision: 2,
                hostRevision: 3,
                refusedMerge,
                editedElements: [
                    { elementId: "Task_1", elementName: "Ship order" },
                    { elementId: "Flow_1" },
                ],
            }),
        ).toBe(
            `order.bpmn: an edit from the editor's sync was not written: it was made against revision 2, and the document is at revision 3; it was not merged: ${why}. It changed Task_1, Flow_1.`,
        );
    });

    it("says that the rest of an edit was merged", () => {
        expect(
            droppedEditLogLine("order.bpmn", "staleRevision", {
                via: "sync",
                documentRevision: 2,
                hostRevision: 4,
                refusedMerge: "sameLines",
                inPart: true,
                editedElements: [{ elementId: "Task_1" }],
            }),
        ).toBe(
            "order.bpmn: part of an edit from the editor's sync was not written: it was made against revision 2, and the document is at revision 4; it was not merged: it and the document's change touch the same lines, and the document's change was kept. It changed Task_1. The rest of the edit was merged.",
        );
    });

    it("reads a sync without a revision as made against the first one", () => {
        expect(
            droppedEditLogLine("order.bpmn", "staleRevision", { via: "save", hostRevision: 1 }),
        ).toBe(
            "order.bpmn: an edit from the save flush was not written: it was made against revision 0, and the document is at revision 1.",
        );
    });
});

describe("scriptEditLogLine", () => {
    it.each<[UnwrittenScriptEdit, string]>([
        [
            "refused",
            "order.bpmn: an edit from a script tab was not written: the document's script of Task_Ship changed since the tab last matched it; the tab now shows the document's script.",
        ],
        [
            "gone",
            "order.bpmn: an edit from a script tab was not written: the document has no script of Task_Ship any more; its tab was closed.",
        ],
        [
            "writeRefused",
            "order.bpmn: an edit from a script tab was not written: the document did not take the write; it is tried again when the page loads and before a save or deploy.",
        ],
        [
            "failed",
            "order.bpmn: an edit from a script tab was not written: the write failed; it is tried again when the page loads and before a save or deploy.",
        ],
        [
            "unserved",
            "order.bpmn: an edit from a script tab was not written: no editor page took it, and the core writes no script into this document; it is tried again when the page loads and before a save or deploy.",
        ],
    ])("says why a %s script edit was not written", (reason, line) => {
        expect(scriptEditLogLine("order.bpmn", "Task_Ship", reason)).toBe(line);
    });
});

describe("droppedEditNotice for a label the read-only canvas refused", () => {
    it.each<[string, PageEditLoss, string]>([
        [
            "names the typed text and the element",
            {
                edit: "refusedEdit",
                reason: "documentUnreadable",
                elementId: "Task_1",
                elementName: "A",
                text: "Review order",
            },
            `Your label "Review order" for "A" in order.bpmn was not applied: ${UNREADABLE}.`,
        ],
        [
            "names the typed text of no known element",
            { edit: "refusedEdit", reason: "documentUnreadable", text: "Review order" },
            `Your label "Review order" in order.bpmn was not applied: ${UNREADABLE}.`,
        ],
    ])("%s", (_name, loss, message) => {
        expect(droppedEditNotice("order.bpmn", [pageDrop(loss)]).message).toBe(message);
    });
});

describe("refusedForOutsideChangeLogLine", () => {
    it("names the file, the write's revision and the one the file changed to", () => {
        expect(refusedForOutsideChangeLogLine("order.bpmn", 3, 4)).toBe(
            "order.bpmn: the editor refused a write made against revision 3: the file changed to revision 4 while it was written.",
        );
    });
});
