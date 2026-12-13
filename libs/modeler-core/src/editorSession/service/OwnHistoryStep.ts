import type { EditorHistoryStep, HostUndoHistoryResetCause } from "@miragon/bpmn-modeler-shared";

import { documentHoldsWrite, sameDocumentText } from "../domain/documentWrite";
import { GuardedWrite } from "./CrossingEditMerge";
import { EditorSessionDocuments } from "./EditorSessionDocuments";
import { EditorSessionStore } from "./EditorSessionStore";
import { OwnEditHistories } from "./OwnEditHistories";

export type OwnHistoryStepOutcome =
    | { readonly kind: "taken" }
    | { readonly kind: "unavailable"; readonly tells?: HostUndoHistoryResetCause };

/**
 * Takes one undo or redo of the own-edit history as a forward write of an
 * earlier own text, at the revision the document holds: a change that lands
 * first makes the host refuse it, so a peer's change is never written over.
 */
export class OwnHistoryStep {
    constructor(
        private readonly store: EditorSessionStore,
        private readonly documents: EditorSessionDocuments,
        private readonly histories: OwnEditHistories,
        private readonly write: GuardedWrite,
    ) {}

    /** Runs in the editor queue, after the page's syncs before it. */
    async take(editorId: string, step: EditorHistoryStep): Promise<OwnHistoryStepOutcome> {
        const revision = this.store.currentHostDocumentRevision(editorId);
        const target = this.histories.requestStep(
            editorId,
            step,
            this.documents.getContent(editorId),
        );
        if (target.kind === "nothing") return unavailable(target.tells);
        const outcome = await this.write(editorId, target.text, revision);
        if (
            documentHoldsWrite(outcome) &&
            this.store.isHostDocumentRevisionCurrent(editorId, revision) &&
            sameDocumentText(this.documents.getContent(editorId), target.text)
        ) {
            this.store.markHostDocumentUpdated(editorId);
            this.histories.stepWritten(editorId, target.toIndex);
            return { kind: "taken" };
        }
        // A change read during the write already reset the history.
        return unavailable(this.histories.tellOwed(editorId));
    }
}

function unavailable(tells: HostUndoHistoryResetCause | undefined): OwnHistoryStepOutcome {
    return tells ? { kind: "unavailable", tells } : { kind: "unavailable" };
}
