import type { HistoryMove } from "@miragon/bpmn-modeler-shared";

/**
 * The page's command-stack moves since its last sync, which travel to the host
 * with the text they made so its own-edit history places that text.
 */
export class HistoryMoveLedger {
    private moves: HistoryMove[] = [];

    note(move: HistoryMove): void {
        this.moves.push(move);
    }

    /** The moves since the last take, oldest first; empties the ledger. */
    takeAll(): readonly HistoryMove[] {
        const taken = this.moves;
        this.moves = [];
        return taken;
    }

    /** A host import replaces the text the noted moves made. */
    discardAll(): void {
        this.moves = [];
    }
}
