import { describe, expect, it } from "vitest";

import { ClosedHistories, historiesToEvict, ParkedHistorySize } from "./closedHistories";
import { OwnEditHistory } from "./ownEditHistory";

const ORDER = "file:///work/order.bpmn";
const SHIPPING = "file:///work/shipping.bpmn";

/** A history opened on `T0` with one own edit to `T1`: four characters. */
function edited(): OwnEditHistory {
    const history = OwnEditHistory.startedAt("T0");
    history.pageSynced("T1", ["execute"]);
    return history;
}

function closedHistories(parkedCharacters = 100, tombstones = 10): ClosedHistories {
    return new ClosedHistories({ parkedCharacters, tombstones });
}

describe("ClosedHistories", () => {
    it("parks a kept history and hands it to the next editor on the same text", () => {
        const closed = closedHistories();
        closed.close(ORDER, edited(), true);

        expect(closed.reopen(ORDER, "T1").requestStep("undo", "T1")).toMatchObject({
            kind: "write",
            text: "T0",
        });
        expect(closed.reopen(ORDER, "T1").requestStep("undo", "T1")).toEqual({ kind: "nothing" });
    });

    it("lets a history go that loses nothing, and leaves no cause", () => {
        const closed = closedHistories();
        closed.close(ORDER, OwnEditHistory.startedAt("T0"), false);

        expect(closed.reopen(ORDER, "T0").requestStep("undo", "T0")).toEqual({ kind: "nothing" });
    });

    it("leaves the cause of a history it does not keep, which the next editor tells once", () => {
        const closed = closedHistories();
        closed.close(ORDER, edited(), false);

        const next = closed.reopen(ORDER, "T1");

        expect(next.requestStep("undo", "T1")).toEqual({ kind: "nothing", tells: "editorClosed" });
        expect(next.requestStep("undo", "T1")).toEqual({ kind: "nothing" });
    });

    it("evicts the earliest closed history past its budget, and leaves its cause", () => {
        const closed = closedHistories(5);
        closed.close(ORDER, edited(), true);
        closed.close(SHIPPING, edited(), true);

        expect(closed.reopen(ORDER, "T1").requestStep("undo", "T1")).toEqual({
            kind: "nothing",
            tells: "editorClosed",
        });
        expect(closed.reopen(SHIPPING, "T1").requestStep("undo", "T1").kind).toBe("write");
    });

    it("forgets the oldest cause past its cap", () => {
        const closed = closedHistories(100, 1);
        closed.close(ORDER, edited(), false);
        closed.close(SHIPPING, edited(), false);

        expect(closed.reopen(ORDER, "T1").requestStep("undo", "T1")).toEqual({ kind: "nothing" });
        expect(closed.reopen(SHIPPING, "T1").requestStep("undo", "T1")).toEqual({
            kind: "nothing",
            tells: "editorClosed",
        });
    });

    it("changes a parked history for a write its editor closed during, and checks the budget again", () => {
        const closed = closedHistories(5);
        closed.close(ORDER, edited(), true);

        closed.update(ORDER, (history) => history.pageSynced("T2", ["execute"]));

        expect(closed.reopen(ORDER, "T2").requestStep("undo", "T2")).toEqual({
            kind: "nothing",
            tells: "editorClosed",
        });
    });

    it("changes nothing for a document it holds no history of", () => {
        const closed = closedHistories();
        let changed = false;

        closed.update(ORDER, () => {
            changed = true;
        });

        expect(changed).toBe(false);
    });
});

describe("historiesToEvict", () => {
    const parked = (editorId: string, closeOrder: number, size: number): ParkedHistorySize => ({
        editorId,
        closeOrder,
        size,
    });

    it.each<{ case: string; budget: number; evicted: string[] }>([
        { case: "none while all fit", budget: 60, evicted: [] },
        { case: "the earliest closed first", budget: 50, evicted: ["b"] },
        { case: "until the rest fits", budget: 25, evicted: ["b", "a"] },
        { case: "all when nothing fits", budget: 0, evicted: ["b", "a", "c"] },
    ])("evicts $case", ({ budget, evicted }) => {
        expect(
            historiesToEvict([parked("a", 2, 20), parked("b", 1, 30), parked("c", 3, 10)], budget),
        ).toEqual(evicted);
    });
});
