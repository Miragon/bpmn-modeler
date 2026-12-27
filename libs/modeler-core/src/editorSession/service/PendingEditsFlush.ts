import { decideFlushWrite, drainedEveryEdit } from "@miragon/bpmn-modeler-shared";

import { documentHoldsMergedEdit } from "../domain/documentWrite";

import type { ModelerFileExtension } from "../../kernel/domain/modelerFileExtension";
import { LoggerPort } from "../../kernel/port/hostPorts";
import { HeldEdits } from "../port/CurrentTextWriter";
import { ModelerDocumentService } from "./EditorDocumentSync";
import { EditorSessionStore } from "./EditorSessionStore";
import { DocumentFlushService } from "./DocumentFlushService";
import { DroppedEditNotices } from "./DroppedEditNotices";

export type PendingEditsFlushResult =
    { status: "safe"; session: object } | { status: "unavailable" } | { status: "closed" };

export interface PendingEditsFlushOptions {
    destructive?: boolean;
    /** How long the page may take to answer; the flush's default otherwise. */
    timeoutMs?: number;
    /**
     * Only a reply that drained every edit of the page is safe, as for a page
     * about to go blank; one that kept the host's text is unavailable then.
     */
    drainsEveryEdit?: boolean;
}

type DocumentSyncer = Pick<ModelerDocumentService, "sync">;

interface ServedModeler {
    readonly modeler: DocumentSyncer;
    readonly heldEdits?: HeldEdits;
}

/** A destructive flush keeps the page locked until it is released. */
export type DocumentFlusher = Pick<PendingEditsFlush, "flushIntoDocument" | "release">;

/**
 * Brings the host document up to date with the webview before it is persisted
 * or reloaded: panel input in its debounce or a sync still on its way leaves
 * the document behind the live model. Never rejects; anything short of a confirmed flush is
 * `unavailable`, and a save proceeds best-effort.
 *
 * A reply that writes nothing still drains the editor queue, because a sync
 * posted just before it may still be applying to the host document, or merging
 * into the host text a page waits to import. Syncing runs through the modeler
 * served for the file's extension, inside the editor queue, so the echo of the
 * write is suppressed like any webview sync. Edits a feature holds back from the
 * page, such as a script tab's in its debounce, are drained first, so the page's
 * flush already carries what was posted.
 */
export class PendingEditsFlush {
    private readonly modelers = new Map<ModelerFileExtension, ServedModeler>();

    constructor(
        private readonly editorStore: EditorSessionStore,
        private readonly flushes: DocumentFlushService,
        private readonly logger: LoggerPort,
        private readonly droppedEdits: Pick<DroppedEditNotices, "watchWrite">,
    ) {}

    serve(extension: ModelerFileExtension, modeler: DocumentSyncer, heldEdits?: HeldEdits): void {
        this.modelers.set(extension, { modeler, heldEdits });
    }

    /** Never crosses into a replacement editor session for the same document. */
    async flushIntoDocument(
        editorId: string,
        { destructive = false, timeoutMs, drainsEveryEdit = false }: PendingEditsFlushOptions = {},
    ): Promise<PendingEditsFlushResult> {
        const session = this.editorStore.captureEditorSession(editorId);
        if (!session) return { status: "closed" };

        const served = this.servedFor(editorId);
        if (!served) return { status: "unavailable" };
        const { modeler, heldEdits } = served;

        try {
            if (heldEdits) {
                await heldEdits.drain(editorId);
                if (!this.editorStore.isCurrentEditorSession(editorId, session)) {
                    return { status: "closed" };
                }
            }
            const result = await this.flushes.requestFlush(editorId, { destructive, timeoutMs });
            if (!this.editorStore.isCurrentEditorSession(editorId, session)) {
                if (destructive) this.flushes.releaseFlush(editorId, session);
                return { status: "closed" };
            }
            // Every sync the page sends reaches the document through the core's own sync path.
            const decision = decideFlushWrite(result, undefined, destructive);
            if (!("content" in decision)) {
                await this.editorStore.waitForEditorQueue(editorId);
                if (
                    decision.kind === "unavailable" ||
                    decision.kind === "syncFailed" ||
                    (drainsEveryEdit && !drainedEveryEdit(result))
                ) {
                    if (destructive) this.flushes.releaseFlush(editorId, session);
                    return { status: "unavailable" };
                }
                if (!this.editorStore.isCurrentEditorSession(editorId, session)) {
                    if (destructive) this.flushes.releaseFlush(editorId, session);
                    return { status: "closed" };
                }
                // A sync the host's text won over is dropped with a notice, so it holds nothing up.
                if (
                    decision.kind === "awaitSentSyncs" &&
                    !this.editorStore.isLatestDocumentSyncApplied(editorId, session)
                ) {
                    if (destructive) this.flushes.releaseFlush(editorId, session);
                    return { status: "unavailable" };
                }
                return { status: "safe", session };
            }

            const report = this.droppedEdits.watchWrite(editorId, {
                content: decision.content,
                documentRevision: decision.documentRevision,
                via: "save",
            });
            const outcome = await this.editorStore.runInEditorQueue(editorId, async () => {
                const synced = await modeler.sync(
                    editorId,
                    decision.content,
                    decision.documentRevision,
                    result.baseContent,
                );
                report(synced);
                return synced;
            });
            if (!this.editorStore.isCurrentEditorSession(editorId, session)) {
                if (destructive) this.flushes.releaseFlush(editorId, session);
                return { status: "closed" };
            }
            // The document holds the edit, merged into the change that crossed it, not its text.
            if (outcome !== undefined && documentHoldsMergedEdit(outcome)) {
                return { status: "safe", session };
            }
            if (!this.editorStore.documentMatches(editorId, session, decision.content)) {
                if (destructive) this.flushes.releaseFlush(editorId, session);
                return { status: "unavailable" };
            }
            this.editorStore.recordDocumentSync(editorId, session, decision.content);
            return { status: "safe", session };
        } catch (error) {
            if (destructive) this.flushes.releaseFlush(editorId, session);
            this.logger.logError(error instanceof Error ? error : new Error(String(error)));
            return { status: "unavailable" };
        }
    }

    release(editorId: string, session: object): void {
        this.flushes.releaseFlush(editorId, session);
    }

    private servedFor(editorId: string): ServedModeler | undefined {
        const lowerCaseEditorId = editorId.toLowerCase();
        for (const [extension, served] of this.modelers) {
            if (lowerCaseEditorId.endsWith(extension)) return served;
        }
        return undefined;
    }
}
