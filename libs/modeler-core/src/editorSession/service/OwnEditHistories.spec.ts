import { describe, expect, it } from "vitest";

import { OwnEditHistories } from "./OwnEditHistories";

const ORDER = "file:///work/order.bpmn";
const SHIPPING = "file:///work/shipping.bpmn";

/** Opens `editorId` on `T0` and syncs one own edit to `T1`. */
function edited(histories: OwnEditHistories, editorId = ORDER, scheme = "file"): void {
    histories.open(editorId, "T0", scheme);
    histories.pageSynced(editorId, "T1", ["execute"]);
}

/** A host that keeps the closed histories of the schemes it lists. */
function keeping(...schemes: string[]) {
    return { keepsClosedHistory: (scheme: string) => schemes.includes(scheme) };
}

describe("OwnEditHistories", () => {
    it("resumes a closed document's history when it reopens on the same text", () => {
        const histories = new OwnEditHistories();
        edited(histories);
        histories.close(ORDER);

        histories.open(ORDER, "T1", "file");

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

        histories.open(ORDER, "P", "file");

        expect(histories.requestStep(ORDER, "undo", "P")).toEqual({
            kind: "nothing",
            tells: "outsideChange",
        });
    });

    it("keeps no history for a document whose scheme the host keeps none of, and tells the closed editor", () => {
        const editorId = "untitled:Untitled-1";
        const histories = new OwnEditHistories(keeping("file"));
        edited(histories, editorId, "untitled");
        histories.close(editorId);

        histories.open(editorId, "T1", "untitled");

        expect(histories.requestStep(editorId, "undo", "T1")).toEqual({
            kind: "nothing",
            tells: "editorClosed",
        });
        expect(histories.requestStep(editorId, "undo", "T1")).toEqual({ kind: "nothing" });
    });

    it("asks the host when an editor closes, for the scheme its document opened with", () => {
        let keeps = false;
        const asked: string[] = [];
        const histories = new OwnEditHistories({
            keepsClosedHistory: (scheme) => {
                asked.push(scheme);
                return keeps;
            },
        });
        edited(histories, ORDER, "vscode-remote");
        keeps = true;
        histories.close(ORDER);

        expect(asked).toEqual(["vscode-remote"]);

        histories.open(ORDER, "T1", "file");

        expect(histories.requestStep(ORDER, "undo", "T1").kind).toBe("write");
    });

    it("tells nothing for a closed document that held no own edit", () => {
        const histories = new OwnEditHistories(keeping());
        histories.open(ORDER, "T0", "file");
        histories.close(ORDER);

        histories.open(ORDER, "T0", "file");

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

        histories.open(ORDER, "T1", "file");
        histories.open(SHIPPING, "T1", "file");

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
        histories.open(ORDER, "T1", "file");
        edited(histories, SHIPPING);
        histories.close(SHIPPING);

        expect(histories.requestStep(ORDER, "undo", "T1").kind).toBe("write");
    });

    it("forgets the oldest lost history past its cap", () => {
        const histories = new OwnEditHistories(keeping(), {
            perHistoryCharacters: 100,
            parkedCharacters: 100,
            tombstones: 1,
        });
        edited(histories, ORDER);
        histories.close(ORDER);
        edited(histories, SHIPPING);
        histories.close(SHIPPING);

        histories.open(ORDER, "T1", "file");
        histories.open(SHIPPING, "T1", "file");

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
        histories.open(ORDER, "T0", "file");
        for (const text of ["T1", "T2", "T3"]) histories.pageSynced(ORDER, text, ["execute"]);

        const first = histories.requestStep(ORDER, "undo", "T3");
        if (first.kind === "write") histories.stepWritten(ORDER, first.toIndex);

        expect(first).toMatchObject({ text: "T2" });
        expect(histories.requestStep(ORDER, "undo", "T2")).toMatchObject({ text: "T1" });
    });

    it("hands an open history over to the editor that replaces it", () => {
        const histories = new OwnEditHistories();
        edited(histories);

        histories.open(ORDER, "T1", "file");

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

    it("takes a text into a closed history, as a write its editor closed during landed", () => {
        const histories = new OwnEditHistories();
        edited(histories);
        histories.close(ORDER);

        histories.pageSynced(ORDER, "T2", ["execute"]);
        histories.open(ORDER, "T2", "file");

        expect(histories.requestStep(ORDER, "undo", "T2")).toMatchObject({ text: "T1" });
    });

    it("sets a checkpoint in a closed history, as a core write its editor closed during landed", () => {
        const histories = new OwnEditHistories();
        edited(histories);
        histories.close(ORDER);

        histories.checkpoint(ORDER, "M");
        histories.open(ORDER, "M", "file");

        expect(histories.requestStep(ORDER, "undo", "M")).toEqual({ kind: "nothing" });
    });

    it("evicts a closed history that a late text grew past the budget", () => {
        const histories = new OwnEditHistories(undefined, {
            perHistoryCharacters: 100,
            parkedCharacters: 5,
            tombstones: 10,
        });
        edited(histories);
        histories.close(ORDER);

        histories.pageSynced(ORDER, "T2", ["execute"]);
        histories.open(ORDER, "T2", "file");

        expect(histories.requestStep(ORDER, "undo", "T2")).toEqual({
            kind: "nothing",
            tells: "editorClosed",
        });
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
