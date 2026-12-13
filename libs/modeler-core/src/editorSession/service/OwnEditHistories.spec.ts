import { describe, expect, it } from "vitest";

import { OwnEditHistories } from "./OwnEditHistories";

const ORDER = "file:///work/order.bpmn";
const SHIPPING = "file:///work/shipping.bpmn";

/** Opens `editorId` on `T0` and syncs one own edit to `T1`. */
function edited(histories: OwnEditHistories, editorId = ORDER): void {
    histories.open(editorId, "T0");
    histories.pageSynced(editorId, "T1", ["execute"]);
}

describe("OwnEditHistories", () => {
    it("resumes a closed document's history when it reopens on the same text", () => {
        const histories = new OwnEditHistories();
        edited(histories);
        histories.close(ORDER);

        histories.open(ORDER, "T1");

        expect(histories.requestStep(ORDER, "undo", "T1")).toEqual({
            kind: "write",
            text: "T0",
            toIndex: 0,
        });
    });

    it("drops it when the document reopens on another text, and tells the outside change", () => {
        const histories = new OwnEditHistories();
        edited(histories);
        histories.close(ORDER);

        histories.open(ORDER, "P");

        expect(histories.requestStep(ORDER, "undo", "P")).toEqual({
            kind: "nothing",
            tells: "outsideChange",
        });
    });

    it.each([
        ["the user turned the restore off", ORDER, false],
        ["the document cannot come back with the same text", "untitled:Untitled-1", true],
    ])("keeps no history when %s, and tells the closed editor", (_, editorId, restores) => {
        const histories = new OwnEditHistories({ restoresClosedUndoHistory: () => restores });
        edited(histories, editorId);
        histories.close(editorId);

        histories.open(editorId, "T1");

        expect(histories.requestStep(editorId, "undo", "T1")).toEqual({
            kind: "nothing",
            tells: "editorClosed",
        });
        expect(histories.requestStep(editorId, "undo", "T1")).toEqual({ kind: "nothing" });
    });

    it("reads the restore setting when an editor closes", () => {
        let restores = false;
        const histories = new OwnEditHistories({ restoresClosedUndoHistory: () => restores });
        edited(histories);
        restores = true;
        histories.close(ORDER);

        histories.open(ORDER, "T1");

        expect(histories.requestStep(ORDER, "undo", "T1").kind).toBe("write");
    });

    it("tells nothing for a closed document that held no own edit", () => {
        const histories = new OwnEditHistories({ restoresClosedUndoHistory: () => false });
        histories.open(ORDER, "T0");
        histories.close(ORDER);

        histories.open(ORDER, "T0");

        expect(histories.requestStep(ORDER, "undo", "T0")).toEqual({ kind: "nothing" });
    });

    it("evicts the earliest closed history past the budget, and tells its next editor", () => {
        const histories = new OwnEditHistories(undefined, {
            perHistoryCharacters: 100,
            parkedCharacters: 5,
            tombstones: 10,
        });
        edited(histories, ORDER);
        edited(histories, SHIPPING);
        histories.close(ORDER);
        histories.close(SHIPPING);

        histories.open(ORDER, "T1");
        histories.open(SHIPPING, "T1");

        expect(histories.requestStep(ORDER, "undo", "T1")).toEqual({
            kind: "nothing",
            tells: "editorClosed",
        });
        expect(histories.requestStep(SHIPPING, "undo", "T1").kind).toBe("write");
    });

    it("no longer counts a reopened history towards the closed budget", () => {
        const histories = new OwnEditHistories(undefined, {
            perHistoryCharacters: 100,
            parkedCharacters: 5,
            tombstones: 10,
        });
        edited(histories, ORDER);
        histories.close(ORDER);
        histories.open(ORDER, "T1");
        edited(histories, SHIPPING);
        histories.close(SHIPPING);

        expect(histories.requestStep(ORDER, "undo", "T1").kind).toBe("write");
    });

    it("forgets the oldest lost history past its cap", () => {
        const histories = new OwnEditHistories(
            { restoresClosedUndoHistory: () => false },
            { perHistoryCharacters: 100, parkedCharacters: 100, tombstones: 1 },
        );
        edited(histories, ORDER);
        histories.close(ORDER);
        edited(histories, SHIPPING);
        histories.close(SHIPPING);

        histories.open(ORDER, "T1");
        histories.open(SHIPPING, "T1");

        expect(histories.requestStep(ORDER, "undo", "T1")).toEqual({ kind: "nothing" });
        expect(histories.requestStep(SHIPPING, "undo", "T1")).toEqual({
            kind: "nothing",
            tells: "editorClosed",
        });
    });

    it("trims an open history to its budget at each sync", () => {
        const histories = new OwnEditHistories(undefined, {
            perHistoryCharacters: 2 + 2 * 2,
            parkedCharacters: 100,
            tombstones: 10,
        });
        histories.open(ORDER, "T0");
        for (const text of ["T1", "T2", "T3"]) histories.pageSynced(ORDER, text, ["execute"]);

        const first = histories.requestStep(ORDER, "undo", "T3");
        if (first.kind === "write") histories.stepWritten(ORDER, first.toIndex);

        expect(first).toMatchObject({ text: "T2" });
        expect(histories.requestStep(ORDER, "undo", "T2")).toMatchObject({ text: "T1" });
    });

    it("hands an open history over to the editor that replaces it", () => {
        const histories = new OwnEditHistories();
        edited(histories);

        histories.open(ORDER, "T1");

        expect(histories.requestStep(ORDER, "undo", "T1").kind).toBe("write");
    });

    it("clears at an outside change and a checkpoint, and keeps what it owes", () => {
        const histories = new OwnEditHistories();
        edited(histories);

        histories.outsideChange(ORDER, "P");
        histories.pageSynced(ORDER, "P1", ["execute"]);
        histories.checkpoint(ORDER, "M");

        expect(histories.requestStep(ORDER, "undo", "M")).toEqual({
            kind: "nothing",
            tells: "outsideChange",
        });
    });

    it("tells what it owes once, after a step it could not write", () => {
        const histories = new OwnEditHistories();
        edited(histories);
        histories.outsideChange(ORDER, "P");

        expect(histories.tellOwed(ORDER)).toBe("outsideChange");
        expect(histories.tellOwed(ORDER)).toBeUndefined();
    });

    it("holds nothing for a document it never opened", () => {
        const histories = new OwnEditHistories();
        histories.pageSynced(ORDER, "T1", ["execute"]);
        histories.outsideChange(ORDER, "P");
        histories.checkpoint(ORDER, "M");
        histories.stepWritten(ORDER, 0);
        histories.close(ORDER);

        expect(histories.requestStep(ORDER, "undo", "M")).toEqual({ kind: "nothing" });
        expect(histories.tellOwed(ORDER)).toBeUndefined();
    });
});
