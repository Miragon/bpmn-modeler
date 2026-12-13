import type {
    EditorHistoryStep,
    HistoryMove,
    HostUndoHistoryResetCause,
} from "@miragon/bpmn-modeler-shared";

import {
    historiesToEvict,
    OWN_HISTORY_LIMITS,
    OwnHistoryLimits,
    retainsClosedHistory,
} from "../domain/closedHistories";
import { OwnEditHistory, OwnHistoryStepTarget } from "../domain/ownEditHistory";
import { UndoHistoryRetentionPort } from "../port/UndoHistoryRetentionPort";

interface ParkedHistory {
    readonly history: OwnEditHistory;
    readonly closeOrder: number;
}

/**
 * Every document's own-edit history for the window's lifetime, by `editorId`:
 * open while an editor shows the document, parked once it closes, resumed
 * when it reopens. A history that is not kept leaves the cause its next
 * editor tells at the first undo that finds nothing, so no loss is silent.
 */
export class OwnEditHistories {
    private readonly openHistories = new Map<string, OwnEditHistory>();
    private readonly parked = new Map<string, ParkedHistory>();
    private readonly lost = new Map<string, HostUndoHistoryResetCause>();
    private closeCount = 0;

    /** @param retention Absent: the host keeps every closed history, as Theia, which has no such setting. */
    constructor(
        private readonly retention?: UndoHistoryRetentionPort,
        private readonly limits: OwnHistoryLimits = OWN_HISTORY_LIMITS,
    ) {}

    open(editorId: string, currentText: string): void {
        const history = this.openHistories.get(editorId) ?? this.parked.get(editorId)?.history;
        this.parked.delete(editorId);
        if (history) {
            history.resumeWith(currentText);
            this.openHistories.set(editorId, history);
            return;
        }
        const owes = this.lost.get(editorId);
        this.lost.delete(editorId);
        this.openHistories.set(editorId, OwnEditHistory.startedAt(currentText, owes));
    }

    close(editorId: string): void {
        const history = this.openHistories.get(editorId);
        this.openHistories.delete(editorId);
        const lost = history?.causeLostOnClose();
        if (!history || lost === undefined) return;
        const restores = this.retention?.restoresClosedUndoHistory() ?? true;
        if (!retainsClosedHistory(editorId, restores)) {
            this.remember(editorId, lost);
            return;
        }
        this.parked.set(editorId, { history, closeOrder: this.closeCount++ });
        this.evictPastBudget();
    }

    pageSynced(editorId: string, text: string, moves: readonly HistoryMove[]): void {
        const history = this.openHistories.get(editorId);
        history?.pageSynced(text, moves);
        history?.trimTo(this.limits.perHistoryCharacters);
    }

    checkpoint(editorId: string, text: string): void {
        this.openHistories.get(editorId)?.checkpoint(text);
    }

    outsideChange(editorId: string, text: string): void {
        this.openHistories.get(editorId)?.outsideChange(text);
    }

    requestStep(
        editorId: string,
        step: EditorHistoryStep,
        currentText: string,
    ): OwnHistoryStepTarget {
        return (
            this.openHistories.get(editorId)?.requestStep(step, currentText) ?? { kind: "nothing" }
        );
    }

    stepWritten(editorId: string, toIndex: number): void {
        this.openHistories.get(editorId)?.stepWritten(toIndex);
    }

    tellOwed(editorId: string): HostUndoHistoryResetCause | undefined {
        return this.openHistories.get(editorId)?.tellOwed();
    }

    private evictPastBudget(): void {
        const sizes = [...this.parked].map(([editorId, { history, closeOrder }]) => ({
            editorId,
            closeOrder,
            size: history.sizeInCharacters(),
        }));
        for (const editorId of historiesToEvict(sizes, this.limits.parkedCharacters)) {
            const evicted = this.parked.get(editorId)?.history.causeLostOnClose();
            this.parked.delete(editorId);
            this.remember(editorId, evicted ?? "editorClosed");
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
