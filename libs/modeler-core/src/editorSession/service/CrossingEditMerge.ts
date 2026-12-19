import {
    baseUnderOwnEdits,
    type CrossingEditSides,
    mergeCrossingEdit,
} from "@miragon/bpmn-modeler-shared";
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

/** A merged text the gate admitted, the document already holding the edit, or why there is none. */
type AdmittedMerge =
    | { readonly kind: "merged"; readonly text: string }
    | { readonly kind: "alreadyMerged" }
    | { readonly kind: "refused"; readonly refusal: MergeRefusal };

/**
 * Merges a page edit made against a replaced revision into the document's
 * current text: the base is the text the page made the edit on, the
 * document's change wins a clash, and the merged text is written at the
 * current revision, which then advances, so a page edit made on the text
 * before the merged one is merged too, not written over it. With a route
 * layout, the route of each flow both sides re-drew after a move is derived.
 * Where that refuses an edit made on a text the document moved on from by
 * merges of the page's own earlier edits first, the edit merges over them
 * (`baseUnderOwnEdits`), then into the changes since with the same rule.
 */
export class CrossingEditMerge {
    constructor(
        private readonly store: EditorSessionStore,
        private readonly documents: EditorSessionDocuments,
        private readonly ports: CrossingEditPorts,
        private readonly write: GuardedWrite,
    ) {}

    /**
     * @param base The text the page made the edit on; `undefined` when it is not known.
     * @param revision The revision the page made the edit at.
     */
    async merge(
        editorId: string,
        ours: string,
        base: string | undefined,
        revision: number,
    ): Promise<DocumentSyncOutcome> {
        const session = this.store.captureEditorSession(editorId);
        if (!session) return "stale";
        if (base === undefined) return { refusedMerge: "noBase", editedElements: [] };
        const own = this.store.ownMergedText(editorId, session, revision, base);
        return this.mergeInto(editorId, session, { base, ours, own });
    }

    private async mergeInto(
        editorId: string,
        session: object,
        { base, ours, own }: { base: string; ours: string; own: string | undefined },
    ): Promise<DocumentSyncOutcome> {
        const refused = (refusedMerge: MergeRefusal): RefusedMerge => ({
            refusedMerge,
            editedElements: this.ports.rules.elementsEditedBetween(base, ours),
        });
        for (let attempt = 0; attempt < MAX_MERGE_ATTEMPTS; attempt++) {
            const revision = this.store.currentHostDocumentRevision(editorId);
            const theirs = this.documents.getContent(editorId);
            const merge = await this.admittedMerge({ base, ours, theirs }, own);
            if (!this.store.isCurrentEditorSession(editorId, session)) return "stale";
            if (!this.holdsAt(editorId, revision, theirs)) continue;
            if (merge.kind === "alreadyMerged") return "alreadyMerged";
            if (merge.kind === "refused") return refused(merge.refusal);
            const written = await this.writeMerged(editorId, session, merge.text, {
                revision,
                theirs,
            });
            if (written) return written;
        }
        return refused("keptChanging");
    }

    private async admittedMerge(
        sides: CrossingEditSides,
        own: string | undefined,
    ): Promise<AdmittedMerge> {
        const merge = await this.admitted(sides);
        if (merge.kind !== "refused" || own === undefined) return merge;
        const overOwn = await this.mergedOverOwnEdits(sides, own);
        return overOwn.kind === "refused" ? merge : overOwn;
    }

    private async mergedOverOwnEdits(
        { base, ours, theirs }: CrossingEditSides,
        own: string,
    ): Promise<AdmittedMerge> {
        const underOwn = baseUnderOwnEdits({ base, ours, own });
        if (underOwn === undefined) return { kind: "refused", refusal: "lineBound" };
        // Only baseUnderOwnEdits keeps an own change from being dropped: a dropped value is the edit's
        // own base value, which the gate takes for one side's. The gate judges what the merge holds.
        const onOwn = await this.admitted(
            { base: underOwn, ours, theirs: own },
            { base, ours, theirs: own },
        );
        if (onOwn.kind !== "merged" || sameDocumentText(theirs, own)) return onOwn;
        return this.admitted({ base: own, ours: onOwn.text, theirs });
    }

    private async admitted(
        sides: CrossingEditSides,
        judged: CrossingEditSides = sides,
    ): Promise<AdmittedMerge> {
        const merge = this.mergeOf(sides);
        if (merge.kind === "alreadyMerged") return merge;
        if (merge.kind !== "merged") return { kind: "refused", refusal: merge.kind };
        const verdict = await this.ports.rules.admitMerged(merge, judged);
        if (verdict !== "admitted") return { kind: "refused", refusal: verdict };
        return { kind: "merged", text: merge.text };
    }

    private mergeOf(sides: CrossingEditSides) {
        const { routes } = this.ports;
        return routes ? mergeCrossingEditDerivingRoutes(sides, routes) : mergeCrossingEdit(sides);
    }

    /** `undefined` when the revision moved before the write: merge again. */
    private async writeMerged(
        editorId: string,
        session: object,
        merged: string,
        { revision, theirs }: { revision: number; theirs: string },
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
            this.store.recordOwnMerge(editorId, session, { revision, theirs, written: merged });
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
