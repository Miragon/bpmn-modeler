import {
    type EditorHistoryStep,
    type HostUndoHistoryResetCause,
    OwnHistoryStepUnavailableQuery,
} from "@miragon/bpmn-modeler-shared";

import { CoreWriter } from "./CrossingEditMerge";
import { EditorSessionDocuments } from "./EditorSessionDocuments";
import { EditorSessionStore } from "./EditorSessionStore";
import { OwnEditHistories } from "./OwnEditHistories";

export type OwnHistoryStepOutcome =
    | { readonly kind: "taken" }
    | { readonly kind: "unavailable"; readonly tells?: HostUndoHistoryResetCause }
    | { readonly kind: "editorClosed" };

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
        private readonly writeAsCore: CoreWriter,
    ) {}

    /**
     * Takes the step in the editor queue, behind the page's syncs before it,
     * and renders its text or tells the page there was none; a closed editor
     * gets neither.
     */
    async run(
        editorId: string,
        step: EditorHistoryStep,
        render: () => Promise<unknown>,
    ): Promise<void> {
        await this.store.runInEditorQueue(editorId, async () => {
            const outcome = await this.take(editorId, step);
            if (outcome.kind === "editorClosed") return;
            if (outcome.kind === "taken") {
                await render();
                return;
            }
            await this.store.postUnlessUnloaded(
                editorId,
                new OwnHistoryStepUnavailableQuery(step, outcome.tells),
            );
        });
    }

    /** Runs in the editor queue, after the page's syncs before it. */
    async take(editorId: string, step: EditorHistoryStep): Promise<OwnHistoryStepOutcome> {
        const session = this.store.captureEditorSession(editorId);
        const revision = this.store.currentHostDocumentRevision(editorId);
        const target = this.histories.requestStep(
            editorId,
            step,
            this.documents.getContent(editorId),
        );
        if (target.kind === "nothing") return unavailable(target.tells);
        const { settled } = await this.writeAsCore(editorId, target.text, revision, {
            kind: "ownStep",
            toIndex: target.toIndex,
        });
        if (settled) return { kind: "taken" };
        if (!session || !this.store.isCurrentEditorSession(editorId, session)) {
            return { kind: "editorClosed" };
        }
        // A change read during the write already reset the history.
        return unavailable(this.histories.tellOwed(editorId));
    }
}

function unavailable(tells: HostUndoHistoryResetCause | undefined): OwnHistoryStepOutcome {
    return tells ? { kind: "unavailable", tells } : { kind: "unavailable" };
}
