import type {
    EditorHistoryStep,
    HostUndoHistoryResetCause,
    ReportedHistoryMoves,
} from "@miragon/bpmn-modeler-shared";

import { ClosedHistories, OWN_HISTORY_LIMITS, OwnHistoryLimits } from "../domain/closedHistories";
import { OwnEditHistory, OwnHistoryStepTarget } from "../domain/ownEditHistory";
import { UndoHistoryRetentionPort } from "../port/UndoHistoryRetentionPort";

interface OpenHistory {
    readonly history: OwnEditHistory;
    readonly documentScheme: string;
}

/**
 * Every document's own-edit history for the window's lifetime, by `editorId`:
 * open while an editor shows the document, then the {@link ClosedHistories}'.
 * A change for a closed document reaches its parked history: a write its
 * editor closed during landed all the same.
 */
export class OwnEditHistories {
    private readonly openHistories = new Map<string, OpenHistory>();
    private readonly closed: ClosedHistories;

    /** @param retention Absent: the host keeps every closed history, as on a host with no such setting. */
    constructor(
        private readonly retention?: UndoHistoryRetentionPort,
        private readonly limits: OwnHistoryLimits = OWN_HISTORY_LIMITS,
    ) {
        this.closed = new ClosedHistories(limits);
    }

    open(editorId: string, currentText: string, documentScheme: string): void {
        const replaced = this.openHistories.get(editorId)?.history;
        replaced?.resumeWith(currentText);
        const history = replaced ?? this.closed.reopen(editorId, currentText);
        this.openHistories.set(editorId, { history, documentScheme });
    }

    close(editorId: string): void {
        const open = this.openHistories.get(editorId);
        if (!open) return;
        this.openHistories.delete(editorId);
        const kept = this.retention?.keepsClosedHistory(open.documentScheme) ?? true;
        this.closed.close(editorId, open.history, kept);
    }

    pageSynced(editorId: string, text: string, moves: ReportedHistoryMoves): void {
        this.change(editorId, (history) => {
            history.pageSynced(text, moves);
            history.trimTo(this.limits.perHistoryCharacters);
        });
    }

    checkpoint(editorId: string, text: string): void {
        this.change(editorId, (history) => history.checkpoint(text));
    }

    stepWritten(editorId: string, toIndex: number): void {
        this.change(editorId, (history) => history.stepWritten(toIndex));
    }

    outsideChange(editorId: string, text: string): void {
        this.openHistories.get(editorId)?.history.outsideChange(text);
    }

    requestStep(
        editorId: string,
        step: EditorHistoryStep,
        currentText: string,
    ): OwnHistoryStepTarget {
        return (
            this.openHistories.get(editorId)?.history.requestStep(step, currentText) ?? {
                kind: "nothing",
            }
        );
    }

    tellOwed(editorId: string): HostUndoHistoryResetCause | undefined {
        return this.openHistories.get(editorId)?.history.tellOwed();
    }

    private change(editorId: string, change: (history: OwnEditHistory) => void): void {
        const open = this.openHistories.get(editorId);
        if (open) change(open.history);
        else this.closed.update(editorId, change);
    }
}
