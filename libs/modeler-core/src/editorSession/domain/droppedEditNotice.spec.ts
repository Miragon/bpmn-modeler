import { describe, expect, it } from "vitest";

import { DroppedEdit, DroppedEditCause } from "./droppedEdit";
import {
    DROPPED_EDIT_NOTICE_ID,
    droppedEditLogLine,
    droppedEditNotice,
    SHOW_LOG_LABEL,
} from "./droppedEditNotice";

const drop = (cause: DroppedEditCause): DroppedEdit => ({ cause });

describe("droppedEditNotice", () => {
    it.each<[DroppedEditCause, string]>([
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

    it.each<[DroppedEditCause, string]>([
        [
            "staleRevision",
            "Some of your recent edits in order.bpmn were discarded: the file changed at the same time, and the editor now shows the file's content.",
        ],
        [
            "writeRefused",
            "Some of your recent edits in order.bpmn could not be written to the file.",
        ],
        [
            "exportFailed",
            "Some of your recent edits in order.bpmn could not be written to the file: the editor could not export it.",
        ],
    ])("speaks of edits, without a count, for several %s drops", (cause, message) => {
        expect(droppedEditNotice("order.bpmn", [drop(cause), drop(cause)]).message).toBe(message);
    });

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

    it("reads a sync without a revision as made against the first one", () => {
        expect(
            droppedEditLogLine("order.bpmn", "staleRevision", { via: "save", hostRevision: 1 }),
        ).toBe(
            "order.bpmn: an edit from the save flush was not written: it was made against revision 0, and the document is at revision 1.",
        );
    });
});
