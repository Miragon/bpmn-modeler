import { describe, expect, it } from "vitest";

import type { HistoryMove } from "@miragon/bpmn-modeler-shared";

import { HistoryMoveLedger } from "./historyMoveLedger";

function ledgerWith(moves: readonly HistoryMove[]): HistoryMoveLedger {
    const ledger = new HistoryMoveLedger();
    for (const move of moves) ledger.note(move);
    return ledger;
}

describe("HistoryMoveLedger", () => {
    it.each<{ case: string; moves: HistoryMove[] }>([
        { case: "nothing noted", moves: [] },
        { case: "one execute", moves: ["execute"] },
        { case: "an undo after two executes", moves: ["execute", "execute", "undo"] },
        { case: "a redo after an undo", moves: ["undo", "redo"] },
    ])("hands out the moves in the order they were noted: $case", ({ moves }) => {
        expect(ledgerWith(moves).takeAll()).toEqual(moves);
    });

    it("is empty after a take, so a move goes out with one text only", () => {
        const ledger = ledgerWith(["execute"]);

        ledger.takeAll();
        ledger.note("undo");

        expect(ledger.takeAll()).toEqual(["undo"]);
    });

    it("hands out a list a later note does not change", () => {
        const ledger = ledgerWith(["execute"]);

        const taken = ledger.takeAll();
        ledger.note("redo");

        expect(taken).toEqual(["execute"]);
    });

    it("drops the moves a host import made void, and keeps the ones noted after it", () => {
        const ledger = ledgerWith(["execute", "undo"]);

        ledger.discardAll();
        ledger.note("execute");

        expect(ledger.takeAll()).toEqual(["execute"]);
    });

    it("puts moves an export could not send back ahead of the ones noted since", () => {
        const ledger = ledgerWith(["execute"]);

        const unsent = ledger.take();
        ledger.note("undo");
        unsent.putBack();

        expect(ledger.takeAll()).toEqual(["execute", "undo"]);
    });

    it("does not put back moves a host import made void after they were taken", () => {
        const ledger = ledgerWith(["execute"]);

        const unsent = ledger.take();
        ledger.discardAll();
        ledger.note("undo");
        unsent.putBack();

        expect(ledger.takeAll()).toEqual(["undo"]);
    });
});
