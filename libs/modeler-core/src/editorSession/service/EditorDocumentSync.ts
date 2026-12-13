import type { EditorHistoryStep, ReportedHistoryMoves } from "@miragon/bpmn-modeler-shared";

import { DocumentReadHistory } from "../domain/documentReadHistory";
import {
    CHECKPOINT,
    CoreTextPlace,
    CoreWrite,
    DocumentSyncOutcome,
    DocumentWriteOutcome,
    documentHoldsWrite,
    sameDocumentText,
    writeBaseRevision,
    writeChangedDocument,
} from "../domain/documentWrite";
import { ModelerSession } from "../domain/session";
import { CrossingEditDocumentRules } from "../port/CrossingEditDocumentRules";
import { CrossingEditMerge } from "./CrossingEditMerge";
import { EditorSessionDocuments } from "./EditorSessionDocuments";
import { EditorSessionStore } from "./EditorSessionStore";
import { OwnEditHistories } from "./OwnEditHistories";
import { OwnHistoryStep, OwnHistoryStepOutcome } from "./OwnHistoryStep";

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

/** What the shared document handlers and render participant need from a modeler service. */
export interface ModelerDocumentService extends RenderedDocumentService {
    sync(
        editorId: string,
        content: string,
        documentRevision?: number,
        historyMoves?: ReportedHistoryMoves,
    ): Promise<DocumentSyncOutcome>;
}

/** Where the core keeps the page's own edits: an undo or redo the page's stack cannot take goes here. */
export interface OwnHistoryStepService {
    takeOwnHistoryStep(editorId: string, step: EditorHistoryStep): Promise<void>;
}

export interface CoreWriteOptions {
    readonly place?: CoreTextPlace;
    readonly behindPage?: boolean;
}

/** What a file query offers the page of the own-edit history. */
export interface OwnHistoryOffer {
    /** The host keeps the document's own edits: an undo or redo the page's stack cannot take asks it. */
    readonly ownHistory?: true;
    /** The text is a step of that history, which the page must not read as an outside change. */
    readonly ownHistoryStep?: true;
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
    private readonly ownHistoryStep?: OwnHistoryStep;

    /**
     * @param crossingEditRules Merge a page edit made against a replaced
     *   revision instead of answering it `stale`. Only where the core counts the
     *   revisions, so its revision texts are exact.
     * @param ownEditHistories Keep each document's own edits for undo and redo
     *   past its page and its editor. Only where the core counts the
     *   revisions, so it reads every outside change.
     */
    constructor(
        private readonly store: EditorSessionStore,
        private readonly document: EditorSessionDocuments,
        crossingEditRules?: CrossingEditDocumentRules,
        private readonly ownEditHistories?: OwnEditHistories,
    ) {
        const writeAsCore = (id: string, text: string, revision: number, place: CoreTextPlace) =>
            this.writeAsCore(id, text, revision, { place });
        this.crossingEdits =
            crossingEditRules &&
            new CrossingEditMerge(store, document, crossingEditRules, writeAsCore);
        this.ownHistoryStep =
            ownEditHistories && new OwnHistoryStep(store, document, ownEditHistories, writeAsCore);
    }

    register(editorId: string): void {
        this.guards.set(editorId, new ModelerSession(editorId));
        this.histories.set(editorId, new DocumentReadHistory());
        this.initializations.delete(editorId);
        if (this.store.hasEditor(editorId)) {
            this.ownEditHistories?.open(
                editorId,
                this.document.getContent(editorId),
                this.store.documentScheme(editorId),
            );
        }
    }

    dispose(editorId: string): void {
        this.guards.delete(editorId);
        this.histories.delete(editorId);
        this.initializations.delete(editorId);
        this.ownEditHistories?.close(editorId);
    }

    keepsOwnHistory(): boolean {
        return this.ownEditHistories !== undefined;
    }

    /** The offer of a file query whose text is a step of the own-edit history when `ownHistoryStep`. */
    ownHistoryOffer(ownHistoryStep = false): OwnHistoryOffer {
        if (!this.ownEditHistories) return {};
        return ownHistoryStep ? { ownHistory: true, ownHistoryStep: true } : { ownHistory: true };
    }

    /** Runs in the editor queue. */
    takeOwnHistoryStep(editorId: string, step: EditorHistoryStep): Promise<OwnHistoryStepOutcome> {
        return (
            this.ownHistoryStep?.take(editorId, step) ?? Promise.resolve({ kind: "unavailable" })
        );
    }

    /**
     * Takes an undo or redo the page's own stack could not take, behind the
     * syncs the page sent before asking, and calls `render` for the text it
     * wrote or tells the page there was none.
     */
    async runOwnHistoryStep(
        editorId: string,
        step: EditorHistoryStep,
        render: () => Promise<unknown>,
    ): Promise<void> {
        await this.ownHistoryStep?.run(editorId, step, render);
    }

    /**
     * Reads the document for display; `undefined` when the content is the echo
     * of the core's own in-flight write and must not re-render.
     */
    read(editorId: string, hostUpdated: boolean): DocumentSnapshot | undefined {
        const content = this.document.getContent(editorId);
        this.histories.get(editorId)?.recordContent(content);
        if (this.guards.get(editorId)?.isGuarded(content)) return undefined;
        if (hostUpdated) {
            this.store.markHostDocumentUpdated(editorId);
            this.ownEditHistories?.outsideChange(editorId, content);
        }
        const snapshot = this.snapshot(editorId);
        this.rememberText(editorId, this.store.captureEditorSession(editorId), snapshot);
        return snapshot;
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
            const session = this.store.captureEditorSession(editorId);
            const written = documentHoldsWrite(
                await this.write(editorId, content, snapshot.revision),
            );
            if (written) {
                this.histories.get(editorId)?.recordInitialization(content);
                this.rememberText(editorId, session, { content, revision: snapshot.revision });
                this.placeCoreText(editorId, content, CHECKPOINT);
            }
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
     * propagates. `historyMoves` place the text in the own-edit history.
     */
    async sync(
        editorId: string,
        content: string,
        documentRevision?: number,
        historyMoves: ReportedHistoryMoves = [],
    ): Promise<DocumentSyncOutcome> {
        if (!this.store.isHostDocumentRevisionCurrent(editorId, documentRevision)) {
            return this.mergeOrStale(editorId, content, documentRevision);
        }
        const session = this.store.captureEditorSession(editorId);
        const revision = this.store.currentHostDocumentRevision(editorId);
        const outcome = await this.write(editorId, content, documentRevision);
        if (documentHoldsWrite(outcome)) {
            this.rememberText(editorId, session, {
                content,
                revision: writeBaseRevision(documentRevision),
            });
            this.placePageText(editorId, session, revision, content, historyMoves);
        }
        if (outcome === "stale") return this.mergeOrStale(editorId, content, documentRevision);
        return outcome;
    }

    private async mergeOrStale(
        editorId: string,
        content: string,
        documentRevision?: number,
    ): Promise<DocumentSyncOutcome> {
        return (await this.crossingEdits?.merge(editorId, content, documentRevision)) ?? "stale";
    }

    /**
     * Writes a text of the core's own at `revision` and settles it, the rule
     * every guarded core write shares: when the editor's document holds it at
     * that revision afterwards, the revision advances, so a page edit made on
     * the text before is merged or refused rather than written over it, and the
     * own-edit history places the text. A change that crossed the write was
     * read, which advanced the revision and reset the history. When the editor
     * closed during the write, its parked history places the text it landed.
     * `behindPage`: the page may still show the text before it, so a written
     * text leaves no base at `revision`, as {@link writeBehindPage}.
     */
    async writeAsCore(
        editorId: string,
        text: string,
        revision: number,
        { place = CHECKPOINT, behindPage = false }: CoreWriteOptions = {},
    ): Promise<CoreWrite> {
        const session = this.store.captureEditorSession(editorId);
        const outcome = await this.write(editorId, text, revision);
        if (!documentHoldsWrite(outcome)) return { outcome, settled: false };
        if (behindPage && session) this.store.closeRevisionText(editorId, session, revision);
        if (!session || !this.store.isCurrentEditorSession(editorId, session)) {
            if (!this.store.hasEditor(editorId)) this.placeCoreText(editorId, text, place);
            return { outcome, settled: false };
        }
        const settled =
            this.store.isHostDocumentRevisionCurrent(editorId, revision) &&
            sameDocumentText(this.document.getContent(editorId), text);
        if (settled) {
            this.store.markHostDocumentUpdated(editorId);
            this.placeCoreText(editorId, text, place);
        }
        return { outcome, settled };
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
     * counts as written, a refused one does not. A held write leaves no base at
     * its revision, because a page edit made there may be made on the older text.
     */
    async writeBehindPage(
        editorId: string,
        content: string,
        documentRevision?: number,
    ): Promise<boolean> {
        const session = this.store.captureEditorSession(editorId);
        const written = documentHoldsWrite(await this.write(editorId, content, documentRevision));
        if (written && session) {
            this.store.closeRevisionText(editorId, session, writeBaseRevision(documentRevision));
            this.placeCoreText(editorId, content, CHECKPOINT);
        }
        return written;
    }

    /**
     * A change read during the write reset the history, and stacking this text
     * on it would let an undo revert that change. When the editor closed
     * meanwhile, its parked history takes the text the document now holds; a
     * reopen on another text drops it.
     */
    private placePageText(
        editorId: string,
        session: object | undefined,
        revision: number,
        content: string,
        historyMoves: ReportedHistoryMoves,
    ): void {
        if (!this.ownEditHistories) return;
        const open = session !== undefined && this.store.isCurrentEditorSession(editorId, session);
        const places = open
            ? this.store.isHostDocumentRevisionCurrent(editorId, revision)
            : !this.store.hasEditor(editorId);
        if (places) this.ownEditHistories.pageSynced(editorId, content, historyMoves);
    }

    private placeCoreText(editorId: string, text: string, place: CoreTextPlace): void {
        if (place.kind === "checkpoint") this.ownEditHistories?.checkpoint(editorId, text);
        else this.ownEditHistories?.stepWritten(editorId, place.toIndex);
    }

    private rememberText(
        editorId: string,
        session: object | undefined,
        { content, revision }: Pick<DocumentSnapshot, "content" | "revision">,
    ): void {
        if (session) this.store.recordRevisionText(editorId, session, revision, content);
    }
}
