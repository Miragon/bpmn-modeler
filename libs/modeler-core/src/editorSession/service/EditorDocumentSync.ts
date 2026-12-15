import { ClosedEditorHistories } from "../domain/closedEditorHistories";
import { DocumentReadHistory } from "../domain/documentReadHistory";
import {
    DocumentSyncOutcome,
    DocumentWriteOutcome,
    documentHoldsMergedEdit,
    documentHoldsWrite,
    writeBaseRevision,
    writeChangedDocument,
} from "../domain/documentWrite";
import { PageEdit } from "../domain/pageSyncBase";
import { ModelerSession } from "../domain/session";
import { CrossingEditDocumentRules } from "../port/CrossingEditDocumentRules";
import { CrossingEditMerge } from "./CrossingEditMerge";
import { EditorSessionDocuments } from "./EditorSessionDocuments";
import { EditorSessionStore } from "./EditorSessionStore";

/** The document as one display call found it; async work re-checks it before acting. */
export interface DocumentSnapshot {
    readonly content: string;
    readonly revision: number;
    /** `false` once the editor closed, was replaced, or the host changed the document. */
    isCurrent(): boolean;
}

/** What rendering a document takes; a read-only editor's service stops here. */
export interface RenderedDocumentService {
    registerSession(editorId: string): void;
    disposeSession(editorId: string): void;
    display(editorId: string, hostUpdated?: boolean): Promise<boolean>;
}

/** How a page edit reached the core, and the text it says it was made on. */
export type PageEditOrigin = Pick<PageEdit, "via" | "baseContent">;

const PAGE_SYNC: PageEditOrigin = { via: "sync" };

/** What the shared document handlers and render participant need from a modeler service. */
export interface ModelerDocumentService extends RenderedDocumentService {
    sync(
        editorId: string,
        content: string,
        documentRevision?: number,
        origin?: PageEditOrigin,
    ): Promise<DocumentSyncOutcome>;
}

/**
 * The document synchronisation every modeler editor (BPMN, DMN, Form) shares:
 * echo suppression for the core's own writes, revision-checked syncs, and the
 * initialisation of a file that is empty when its editor opens. Each modeler
 * service adds only what its document type needs (the empty content, the query
 * it posts).
 */
export class EditorDocumentSync {
    private readonly guards = new Map<string, ModelerSession>();
    private readonly initializations = new Map<string, DocumentSnapshot>();
    private readonly histories = new Map<string, DocumentReadHistory>();
    private readonly crossingEdits?: CrossingEditMerge;

    /**
     * @param crossingEditRules Merge a page edit made against a replaced
     *   revision instead of answering it `stale`. Only where the core counts the
     *   revisions, so the revision a page edit names is exact.
     * @param closedHistories Remembers which documents an editor closed with
     *   page edits, for the page of the editor that reopens one.
     */
    constructor(
        private readonly store: EditorSessionStore,
        private readonly document: EditorSessionDocuments,
        crossingEditRules?: CrossingEditDocumentRules,
        private readonly closedHistories?: ClosedEditorHistories,
    ) {
        this.crossingEdits =
            crossingEditRules &&
            new CrossingEditMerge(store, document, crossingEditRules, (id, content, revision) =>
                this.write(id, content, revision),
            );
    }

    register(editorId: string): void {
        this.guards.set(editorId, new ModelerSession(editorId));
        this.histories.set(editorId, new DocumentReadHistory());
        this.initializations.delete(editorId);
        this.closedHistories?.opened(editorId);
    }

    dispose(editorId: string): void {
        this.guards.delete(editorId);
        this.histories.delete(editorId);
        this.initializations.delete(editorId);
        this.closedHistories?.closed(editorId);
    }

    /** Whether the editor started after one of its document closed holding page edits. */
    reopenedWithoutHistory(editorId: string): boolean {
        return this.closedHistories?.reopenedWithoutHistory(editorId) ?? false;
    }

    /**
     * Reads the document for display; `undefined` when the content is the echo
     * of the core's own in-flight write and must not re-render.
     */
    read(editorId: string, hostUpdated: boolean): DocumentSnapshot | undefined {
        const content = this.document.getContent(editorId);
        this.histories.get(editorId)?.recordContent(content);
        if (this.guards.get(editorId)?.isGuarded(content)) return undefined;
        if (hostUpdated) this.store.markHostDocumentUpdated(editorId);
        return this.snapshot(editorId);
    }

    snapshot(editorId: string): DocumentSnapshot {
        const revision = this.store.currentHostDocumentRevision(editorId);
        const editorSession = this.store.captureEditorSession(editorId);
        return {
            content: this.document.getContent(editorId),
            revision,
            isCurrent: () =>
                editorSession !== undefined &&
                this.store.isCurrentEditorSession(editorId, editorSession) &&
                this.store.isHostDocumentRevisionCurrent(editorId, revision),
        };
    }

    isNewFile(editorId: string, content: string): boolean {
        return (this.histories.get(editorId) ?? new DocumentReadHistory()).isNewFile(content);
    }

    /**
     * Writes and saves the content `create` returns into an empty document,
     * unless the session already saw a model in it other than its own
     * initialisation: then someone emptied it, and `create` is not called.
     * An initialisation in flight blocks another only while its snapshot is
     * current: a webview reload re-requesting the file must not race the first
     * write, but a host change at a newer revision supersedes it. `undefined`
     * when the document was emptied, the snapshot went stale (even if `create`
     * failed: the change that superseded it is what the page shows) or a
     * current initialisation is in flight.
     */
    async initializeEmpty(
        editorId: string,
        snapshot: DocumentSnapshot,
        create: () => string | Promise<string>,
    ): Promise<string | undefined> {
        if (!this.isNewFile(editorId, snapshot.content)) return undefined;
        if (this.initializations.get(editorId)?.isCurrent()) return undefined;
        this.initializations.set(editorId, snapshot);
        try {
            let content: string;
            try {
                const created = create();
                // A synchronous create must start its write in the same tick, so a
                // display racing it finds the initialisation already in flight.
                content = typeof created === "string" ? created : await created;
            } catch (error) {
                if (!snapshot.isCurrent()) return undefined;
                throw error;
            }
            if (!snapshot.isCurrent()) return undefined;
            const written = documentHoldsWrite(
                await this.write(editorId, content, snapshot.revision),
            );
            if (written) this.histories.get(editorId)?.recordInitialization(content);
            if (!snapshot.isCurrent()) return undefined;
            if (!written) {
                throw new Error("The empty document could not be initialized.");
            }
            await this.document.save(editorId);
            if (!snapshot.isCurrent()) return undefined;
            return content;
        } finally {
            if (this.initializations.get(editorId) === snapshot) {
                this.initializations.delete(editorId);
            }
        }
    }

    /**
     * Applies a webview edit made against `documentRevision`. When the host
     * changed the document since, also while the edit was written, it merges
     * the edit, or answers `stale` without merge rules. A write failure
     * propagates.
     */
    async sync(
        editorId: string,
        content: string,
        documentRevision?: number,
        origin: PageEditOrigin = PAGE_SYNC,
    ): Promise<DocumentSyncOutcome> {
        const session = this.store.captureEditorSession(editorId);
        const edit: PageEdit = {
            ...origin,
            revision: writeBaseRevision(documentRevision),
            content,
        };
        const base = session && this.store.pageEditBase(editorId, session, edit);
        try {
            return await this.writeOrMerge(editorId, edit, base, documentRevision);
        } finally {
            // The page's next edit at this revision is made on this text, whatever became of it.
            if (session && this.crossingEdits) this.store.recordPageEdit(editorId, session, edit);
        }
    }

    private async writeOrMerge(
        editorId: string,
        { content }: PageEdit,
        base: string | undefined,
        documentRevision?: number,
    ): Promise<DocumentSyncOutcome> {
        if (!this.store.isHostDocumentRevisionCurrent(editorId, documentRevision)) {
            return this.mergeOrStale(editorId, content, base);
        }
        const outcome = await this.write(editorId, content, documentRevision);
        if (documentHoldsWrite(outcome)) this.closedHistories?.edited(editorId);
        if (outcome === "stale") return this.mergeOrStale(editorId, content, base);
        return outcome;
    }

    private async mergeOrStale(
        editorId: string,
        content: string,
        base: string | undefined,
    ): Promise<DocumentSyncOutcome> {
        const outcome = (await this.crossingEdits?.merge(editorId, content, base)) ?? "stale";
        if (documentHoldsMergedEdit(outcome)) this.closedHistories?.edited(editorId);
        return outcome;
    }

    /**
     * Guards the write so the document-change event it causes is recognised as
     * the core's own echo and not re-rendered.
     */
    async write(
        editorId: string,
        content: string,
        documentRevision?: number,
    ): Promise<DocumentWriteOutcome> {
        const guard = this.guards.get(editorId);
        guard?.acquireGuard(content);
        try {
            const outcome = await this.document.write(editorId, content, documentRevision);
            // A host that reports no change for the core's own write never reads it back.
            if (writeChangedDocument(outcome)) this.histories.get(editorId)?.recordContent(content);
            return outcome;
        } finally {
            guard?.releaseGuard(content);
        }
    }

    /**
     * Writes content, like {@link write}, while the page may still show the text
     * before it at `documentRevision`, and resolves whether the document holds it
     * afterwards: a write the host skipped because the content was already there
     * counts as written, a refused one does not.
     */
    async writeBehindPage(
        editorId: string,
        content: string,
        documentRevision?: number,
    ): Promise<boolean> {
        return documentHoldsWrite(await this.write(editorId, content, documentRevision));
    }
}
