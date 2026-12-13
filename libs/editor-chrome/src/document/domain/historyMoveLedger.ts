import type { HistoryMove } from "@miragon/bpmn-modeler-shared";

/** Moves taken for one export, which go back if that export sends nothing. */
export interface TakenHistoryMoves {
    readonly moves: readonly HistoryMove[];
    /** Puts them ahead of the moves noted since, unless a host import made them void meanwhile. */
    putBack(): void;
}

/**
 * The page's command-stack moves since its last sync, which travel to the host
 * with the text they made so its own-edit history places that text.
 */
export class HistoryMoveLedger {
    private moves: HistoryMove[] = [];
    private discards = 0;

    note(move: HistoryMove): void {
        this.moves.push(move);
    }

    /** The moves since the last take, oldest first; empties the ledger. */
    takeAll(): readonly HistoryMove[] {
        return this.take().moves;
    }

    take(): TakenHistoryMoves {
        const moves = this.moves;
        const discardsAtTake = this.discards;
        this.moves = [];
        return {
            moves,
            putBack: () => {
                if (this.discards === discardsAtTake) this.moves = [...moves, ...this.moves];
            },
        };
    }

    /** A host import replaces the text the noted moves made. */
    discardAll(): void {
        this.moves = [];
        this.discards++;
    }
}
