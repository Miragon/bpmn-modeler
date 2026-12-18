import { type CrossingEditSides, mergeCrossingEdit } from "@miragon/bpmn-modeler-shared";
import { mergeCrossingEditDerivingRoutes } from "@miragon/bpmn-modeler-shared/crossingEdit";

import {
    CrossingEditOutcome,
    DocumentSyncOutcome,
    DocumentWriteOutcome,
    documentHoldsWrite,
    MergeRefusal,
    RefusedMerge,
    sameDocumentText,
} from "../domain/documentWrite";
import { CrossingEditPorts } from "../port/CrossingEditDocumentRules";
import { EditorSessionDocuments } from "./EditorSessionDocuments";
import { EditorSessionStore } from "./EditorSessionStore";

// A document that changes under every gate run is a stream the merge cannot catch.
export const MAX_MERGE_ATTEMPTS = 3;

/** The core's write that the document's change event reads as its own echo. */
export type GuardedWrite = (
    editorId: string,
    content: string,
    documentRevision: number,
) => Promise<DocumentWriteOutcome>;

/**
 * Merges a page edit made against a replaced revision into the document's
 * current text: the base is the text the page made the edit on, the
 * document's change wins a clash, and the merged text is written at the
 * current revision, which then advances, so a page edit made on the text
 * before the merged one is merged too, not written over it. With a route
 * layout, the route of each flow both sides re-drew after a move is derived.
 */
export class CrossingEditMerge {
    constructor(
        private readonly store: EditorSessionStore,
        private readonly documents: EditorSessionDocuments,
        private readonly ports: CrossingEditPorts,
        private readonly write: GuardedWrite,
    ) {}

    /** @param base The text the page made the edit on; `undefined` when it is not known. */
    async merge(
        editorId: string,
        ours: string,
        base: string | undefined,
    ): Promise<DocumentSyncOutcome> {
        const session = this.store.captureEditorSession(editorId);
        if (!session) return "stale";
        if (base === undefined) return { refusedMerge: "noBase", editedElements: [] };
        return this.mergeInto(editorId, session, base, ours);
    }

    private async mergeInto(
        editorId: string,
        session: object,
        base: string,
        ours: string,
    ): Promise<DocumentSyncOutcome> {
        const refused = (refusedMerge: MergeRefusal): RefusedMerge => ({
            refusedMerge,
            editedElements: this.ports.rules.elementsEditedBetween(base, ours),
        });
        for (let attempt = 0; attempt < MAX_MERGE_ATTEMPTS; attempt++) {
            const revision = this.store.currentHostDocumentRevision(editorId);
            const theirs = this.documents.getContent(editorId);
            const merge = this.mergeOf({ base, ours, theirs });
            if (merge.kind === "alreadyMerged") return "alreadyMerged";
            if (merge.kind !== "merged") return refused(merge.kind);
            const verdict = await this.ports.rules.admitMerged(merge, { base, ours, theirs });
            if (!this.store.isCurrentEditorSession(editorId, session)) return "stale";
            if (!this.holdsAt(editorId, revision, theirs)) continue;
            if (verdict !== "admitted") return refused(verdict);
            const written = await this.writeMerged(editorId, merge.text, revision);
            if (written) return written;
        }
        return refused("keptChanging");
    }

    private mergeOf(sides: CrossingEditSides) {
        const { routes } = this.ports;
        return routes ? mergeCrossingEditDerivingRoutes(sides, routes) : mergeCrossingEdit(sides);
    }

    /** `undefined` when the revision moved before the write: merge again. */
    private async writeMerged(
        editorId: string,
        merged: string,
        revision: number,
    ): Promise<CrossingEditOutcome | DocumentWriteOutcome | undefined> {
        const outcome = await this.write(editorId, merged, revision);
        if (outcome === "stale") return undefined;
        if (!documentHoldsWrite(outcome)) return outcome;
        // An outside change that landed during the write already advanced the revision and re-rendered.
        if (
            this.store.isHostDocumentRevisionCurrent(editorId, revision) &&
            sameDocumentText(this.documents.getContent(editorId), merged)
        ) {
            this.store.markHostDocumentUpdated(editorId);
        }
        return "merged";
    }

    private holdsAt(editorId: string, revision: number, text: string): boolean {
        return (
            this.store.isHostDocumentRevisionCurrent(editorId, revision) &&
            this.documents.getContent(editorId) === text
        );
    }
}
