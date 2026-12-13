import type { HostUndoHistoryResetCause } from "@miragon/bpmn-modeler-shared";

import { OwnEditHistory } from "./ownEditHistory";

export interface ParkedHistorySize {
    readonly editorId: string;
    /** Counts up with each close: the order replaces a clock. */
    readonly closeOrder: number;
    readonly size: number;
}

/** The parked histories to drop, the earliest closed first, until the rest fits `budget`. */
export function historiesToEvict(parked: readonly ParkedHistorySize[], budget: number): string[] {
    let total = parked.reduce((sum, history) => sum + history.size, 0);
    const evicted: string[] = [];
    for (const history of [...parked].sort((a, b) => a.closeOrder - b.closeOrder)) {
        if (total <= budget) break;
        evicted.push(history.editorId);
        total -= history.size;
    }
    return evicted;
}

/**
 * In characters, near VS Code's 20 MB for every closed file's stack: one
 * history's open budget, the closed histories' shared one, and the documents
 * whose lost history the next editor still tells.
 */
export const OWN_HISTORY_LIMITS = {
    perHistoryCharacters: 8 * 2 ** 20,
    parkedCharacters: 16 * 2 ** 20,
    tombstones: 256,
} as const;

export type OwnHistoryLimits = { readonly [Limit in keyof typeof OWN_HISTORY_LIMITS]: number };

interface ParkedHistory {
    readonly history: OwnEditHistory;
    readonly closeOrder: number;
}

/**
 * The own-edit histories of closed editors, by `editorId`: parked while the
 * host keeps them and they fit the budget, else the cause the document's next
 * editor tells at its first undo that finds nothing, so no loss is silent.
 */
export class ClosedHistories {
    private readonly parked = new Map<string, ParkedHistory>();
    private readonly lost = new Map<string, HostUndoHistoryResetCause>();
    private closeCount = 0;

    constructor(
        private readonly limits: Pick<OwnHistoryLimits, "parkedCharacters" | "tombstones">,
    ) {}

    /** `kept`: whether the host keeps a closed history of this document. */
    close(editorId: string, history: OwnEditHistory, kept: boolean): void {
        const lost = history.causeLostOnClose();
        // A new history on the same text holds as much.
        if (lost === undefined) return;
        if (!kept) {
            this.remember(editorId, lost);
            return;
        }
        this.parked.set(editorId, { history, closeOrder: this.closeCount++ });
        this.evictPastBudget();
    }

    /** The history the document's next editor takes: the parked one, resumed on `currentText`, or a new one. */
    reopen(editorId: string, currentText: string): OwnEditHistory {
        const parked = this.parked.get(editorId)?.history;
        this.parked.delete(editorId);
        if (parked) {
            parked.resumeWith(currentText);
            return parked;
        }
        const owes = this.lost.get(editorId);
        this.lost.delete(editorId);
        return OwnEditHistory.startedAt(currentText, owes);
    }

    /** A write whose editor closed while it ran landed: the parked history takes it, within the budget. */
    update(editorId: string, change: (history: OwnEditHistory) => void): void {
        const parked = this.parked.get(editorId);
        if (!parked) return;
        change(parked.history);
        this.evictPastBudget();
    }

    private evictPastBudget(): void {
        const sizes = [...this.parked].map(([editorId, { history, closeOrder }]) => ({
            editorId,
            closeOrder,
            size: history.sizeInCharacters(),
        }));
        for (const editorId of historiesToEvict(sizes, this.limits.parkedCharacters)) {
            const lost = this.parked.get(editorId)?.history.causeLostOnClose();
            this.parked.delete(editorId);
            if (lost !== undefined) this.remember(editorId, lost);
        }
    }

    private remember(editorId: string, cause: HostUndoHistoryResetCause): void {
        this.lost.delete(editorId);
        this.lost.set(editorId, cause);
        for (const oldest of this.lost.keys()) {
            if (this.lost.size <= this.limits.tombstones) break;
            this.lost.delete(oldest);
        }
    }
}
