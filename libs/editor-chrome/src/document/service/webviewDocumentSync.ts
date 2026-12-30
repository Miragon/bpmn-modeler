import {
    type DocumentFlushedCommand,
    type HostDocumentReceipt,
    HostDocumentRevisions,
    LogErrorCommand,
    SyncDocumentCommand,
} from "@miragon/bpmn-modeler-shared";
import { serializeAsync } from "@miragon/bpmn-modeler-types";
import type { ImportCadence, OwnEditTexts } from "@miragon/bpmn-modeler-types/domain";

import {
    HostDocumentReadability,
    type ReadabilityChange,
    unreadableCauseOf,
} from "../domain/documentReadability";
import type { DocumentSyncSurface } from "../port/documentSyncSurface";
import { importsOnShow, repeatsText } from "../domain/importThrottle";
import { type OwnEditsEffect, OwnSyncs } from "../domain/ownSyncs";
import { OwnTexts } from "../domain/ownTexts";
import { createFlushResponder, type FlushSource } from "./flushResponder";
import { HostImportScheduler } from "./hostImportScheduler";
import type { InertLock } from "./inertLock";
import { OutboundSync } from "./outboundSync";

export interface WebviewDocumentSyncOptions {
    readonly surface: DocumentSyncSurface;
    /** Held while a destructive host flush (close, revert) inspects pending work. */
    readonly flushLock: InertLock;
    /** Whether the modeler finished bootstrapping, for the flush protocol. */
    readonly isReady: () => boolean;
    /**
     * Hears when the document becomes unreadable or readable again, before the
     * import's caller does. Without it, no readability is tracked.
     */
    readonly onReadabilityChanged?: (change: ReadabilityChange) => void;
    /**
     * Whether the first edit after an import tells the host the imported text,
     * and each sync names itself, for a host that merges an edit made against a
     * replaced revision and says which sync it settled.
     */
    readonly sendsEditBase?: boolean;
    /**
     * Hears the revision and length of each import that succeeded, the first
     * document's too, and whether the surface patched its canvas instead.
     */
    readonly onTextImported?: (
        documentRevision: number,
        importMs: number,
        patched: boolean,
    ) => void;
}

type DocumentSyncMessage = SyncDocumentCommand | DocumentFlushedCommand | LogErrorCommand;

type DocumentSyncChannel = { postMessage: (message: DocumentSyncMessage) => void };

/**
 * A modeler webview's document synchronisation with its host, shared by the
 * BPMN and DMN webviews and the element-template editor: host revisions, the
 * serialized modeler-operation queue, the throttled host import, the outbound
 * sync sent with each change and the flush protocol. Each webview keeps only
 * its own boot sequence on top.
 */
export class WebviewDocumentSync implements FlushSource {
    private readonly revisions = new HostDocumentRevisions();
    private readonly surface: DocumentSyncSurface;
    private readonly flushLock: InertLock;
    private disposed = false;
    private latestDocument: { readonly content: string | undefined } | undefined;
    /** The text last imported, until a sync carried it to the host as the base of its edit. */
    private unsentBase: string | undefined;
    private readonly sendsEditBase: boolean;
    private readonly ownSyncs = new OwnSyncs(Math.random().toString(36).slice(2));
    private readonly ownTexts = new OwnTexts();
    /** Whether the host merges an edit that crossed its change, as one that names settled syncs does. */
    private hostMergesCrossings = false;
    private runningImport: Promise<void> | undefined;
    private readonly readability: HostDocumentReadability | undefined;
    private readonly onReadabilityChanged: ((change: ReadabilityChange) => void) | undefined;
    private readonly onTextImported: WebviewDocumentSyncOptions["onTextImported"];

    private readonly serializedOperation = serializeAsync(
        async (operation: () => Promise<void>): Promise<void> => operation(),
    );
    private readonly hostImports = new HostImportScheduler({
        runExclusive: (operation) => this.serializedOperation(operation),
        importText: (content, documentRevision, settledSync) =>
            this.importText(content, documentRevision, settledSync),
        effectOnOwnEdits: (settledSync) => this.effectOnOwnEdits(settledSync),
        imported: (documentRevision, importMs, patched) => {
            if (!this.disposed) this.onTextImported?.(documentRevision, importMs, patched);
        },
    });
    private readonly outbound = new OutboundSync({
        send: () => this.sendChanges(),
        isImportRunning: () => this.runningImport !== undefined,
        importEnded: () => this.runningImport ?? Promise.resolve(),
    });

    readonly respondToFlush = createFlushResponder(this, (reply) => this.post(reply));

    readonly isReady: () => boolean;

    constructor(
        private readonly host: DocumentSyncChannel,
        {
            surface,
            flushLock,
            isReady,
            onReadabilityChanged,
            sendsEditBase = false,
            onTextImported,
        }: WebviewDocumentSyncOptions,
    ) {
        this.onTextImported = onTextImported;
        this.surface = surface;
        this.sendsEditBase = sendsEditBase;
        this.flushLock = flushLock;
        this.isReady = isReady;
        this.onReadabilityChanged = onReadabilityChanged;
        this.readability = onReadabilityChanged ? new HostDocumentReadability() : undefined;
    }

    /** Records a host push; an edit already sent stays sent, and the host decides on its revision. */
    receive(documentRevision: number, settledSync?: string | null): HostDocumentReceipt {
        this.hostMergesCrossings = settledSync !== undefined;
        return this.revisions.receive(documentRevision, {
            repeated: this.repeatsText(documentRevision, settledSync),
        });
    }

    private repeatsText(revision: number, settledSync: string | null | undefined): boolean {
        return repeatsText(
            { settledSync, revision },
            this.hostImports.waitingRevision() ?? this.revisions.attemptedRevision,
        );
    }

    /** Queues `operation` behind every import and operation ahead of it. */
    runExclusive(operation: () => Promise<void>): Promise<void> {
        return this.serializedOperation(operation);
    }

    /** Imports `content` behind the queue, whatever the throttle says, as the first document must be. */
    importNow(content: string | undefined, documentRevision: number): Promise<void> {
        return this.hostImports.importForced(content, documentRevision);
    }

    /**
     * Imports a pushed host text in the task it arrives in, or, while pushes
     * keep coming, once the throttle's window for `cadence` ends, folded to
     * the newest text. A text that crossed an edit waits for the host's answer
     * to that edit. The post that shows a hidden page again imports only what
     * the page does not hold yet, and a post that repeats the newest text
     * ({@link repeatsText}) only says which syncs that text accounts for.
     */
    importOnArrival(
        content: string | undefined,
        documentRevision: number,
        cadence: ImportCadence = "shown",
        settledSync?: string | null,
    ): Promise<void> {
        if (!this.hostImports.shows(cadence)) {
            if (this.repeatsText(documentRevision, settledSync)) {
                this.settleWithoutText(settledSync);
                return Promise.resolve();
            }
        } else if (
            !importsOnShow({
                revision: documentRevision,
                representedRevision: this.revisions.representedRevision,
                pending: this.hostImports.isPending(),
            })
        ) {
            this.hostImports.skipped(cadence);
            this.settleWithoutText(settledSync);
            return Promise.resolve();
        }
        return this.hostImports.offer(content, documentRevision, cadence, settledSync);
    }

    private settleWithoutText(settledSync: string | null | undefined): void {
        if (settledSync === undefined) return;
        // A text that waits may still bring an edit back, so its import settles the syncs.
        if (this.hostImports.settled(settledSync)) return;
        this.ownSyncs.answered(settledSync);
        this.ownTexts.answered(this.ownSyncs.numberOf(settledSync));
    }

    /** Imports every waiting host text now; a failed one is reported and the drain goes on. */
    flushPendingImports(onError: (error: unknown) => void): Promise<void> {
        return this.hostImports.drain(onError);
    }

    cancelPendingImports(): void {
        this.hostImports.cancel();
    }

    scheduleSync(): void {
        this.revisions.markEdited();
        this.hostImports.pageEdited();
        this.outbound.schedule();
    }

    /** Sends the scheduled sync now, without waiting for one it schedules. */
    flushSyncOnce(): Promise<void> {
        return this.outbound.sendNow();
    }

    async flushPendingSync(): Promise<void> {
        this.surface.flushPendingInput?.();
        await this.flushScheduledSync();
    }

    /** Sends every edit still owed and leaves input the surface still holds unapplied. */
    flushScheduledSync(): Promise<void> {
        return this.outbound.drain();
    }

    /**
     * Sends every edit still owed, typed input with it, though a host text
     * waits: a host that merges the crossing then holds it. Another host would
     * drop it, so there it stays owed, as it does while an import runs, which
     * puts typed input back, or while the page cannot read the document.
     */
    async sendOverHostUpdate(): Promise<void> {
        if (!this.hostMergesCrossings || this.readability?.isUnreadable) return;
        if (!this.runningImport) this.surface.flushPendingInput?.();
        await this.outbound.drain();
    }

    cancelPendingSync(): void {
        this.outbound.cancel();
    }

    hasPendingSync(): boolean {
        return this.outbound.isPending() || (this.surface.hasPendingInput?.() ?? false);
    }

    /** Also while the document cannot be read: the host's text wins until the page reads one. */
    hasPendingHostUpdate(): boolean {
        return this.hostImports.isPending() || (this.readability?.isUnreadable ?? false);
    }

    isEditedSinceHostImport(): boolean {
        return this.revisions.isEditedSinceImport;
    }

    hostUpdateVersion(): number {
        return this.revisions.version;
    }

    documentRevision(): number {
        return this.revisions.representedRevision;
    }

    /** The revision the modeler's model stands on, the one it imports while an import runs. */
    modelRevision(): number {
        return this.revisions.modelRevision;
    }

    beginDestructiveFlush(): void {
        this.flushLock.acquire();
    }

    endDestructiveFlush(): void {
        this.flushLock.release();
    }

    /** What the surface last imported or sent to the host; `undefined` before the first import. */
    lastDocument(): { readonly content: string | undefined } | undefined {
        return this.latestDocument;
    }

    editBase(): string | undefined {
        return this.unsentBase;
    }

    async exportContent(): Promise<string> {
        const syncExportedBefore = this.outbound.posted();
        this.surface.flushPendingInput?.();
        const content = await this.surface.exportDocument();
        await syncExportedBefore;
        return content;
    }

    /** Stops posting to the host and drops every pending import and sync. */
    dispose(): void {
        this.disposed = true;
        this.outbound.cancel();
        this.hostImports.cancel();
        this.flushLock.release();
    }

    private async importText(
        content: string | undefined,
        documentRevision: number,
        settledSync?: string | null,
    ): Promise<boolean> {
        let ended = (): void => {};
        this.runningImport = new Promise<void>((resolve) => {
            ended = resolve;
        });
        this.revisions.startImport(documentRevision);
        this.ownSyncs.importStarted();
        try {
            const ownEdits = this.ownEditsAround(settledSync);
            const drawn = await (ownEdits.length > 0
                ? this.surface.importDocument(content, ownEdits)
                : this.surface.importDocument(content));
            this.latestDocument = { content };
            this.unsentBase = this.sendsEditBase ? content : undefined;
            this.revisions.markImported(documentRevision);
            this.ownSyncs.imported(settledSync);
            this.keepAsBase(content, settledSync);
            this.followReadability(this.readability?.textImported());
            return drawn?.patched === true;
        } catch (error) {
            this.revisions.importFailed();
            const cause = unreadableCauseOf(error);
            if (cause) this.followReadability(this.readability?.textRejected(cause));
            throw error;
        } finally {
            this.runningImport = undefined;
            ended();
            // An edit the import itself made, such as cell input a cleared table
            // applied, goes out now, at the revision just imported.
            this.outbound.resumeAfterImport();
        }
    }

    private ownEditsAround(settledSync: string | null | undefined): readonly OwnEditTexts[] {
        return settledSync === undefined
            ? []
            : this.ownTexts.around(this.ownSyncs.numberOf(settledSync));
    }

    private keepAsBase(content: string | undefined, settledSync: string | null | undefined): void {
        if (settledSync === undefined) this.ownTexts.forget();
        if (!this.hostMergesCrossings || content === undefined) return;
        this.ownTexts.imported(content, this.ownSyncs.numberOf(settledSync ?? null));
    }

    private effectOnOwnEdits(settledSync: string | null | undefined): OwnEditsEffect {
        if (settledSync === undefined) return "unknown";
        if (this.outbound.isPending() || this.ownSyncs.areTakenOffBy(settledSync)) {
            return "takesOff";
        }
        return this.ownSyncs.areBroughtBackBy(settledSync) ? "bringsBack" : "none";
    }

    private followReadability(change: ReadabilityChange | undefined): void {
        if (change) this.onReadabilityChanged?.(change);
    }

    private async sendChanges(): Promise<void> {
        // The modeler's event bus discards the returned promise, so an uncaught
        // rejection would only reach the global hook as a context-free line.
        try {
            const revisionAtExport = this.revisions.representedRevision;
            const importsAtExport = this.revisions.importCount;
            const baseAtExport = this.unsentBase;
            const content = await this.surface.exportDocument();
            const overtaken = this.revisions.importedSince(importsAtExport);
            const syncId = this.sendsEditBase ? this.ownSyncs.sent({ overtaken }) : undefined;
            // Sent even when a host import finished meanwhile: the content was made
            // against `revisionAtExport`, and the host decides on that revision.
            this.post(new SyncDocumentCommand(content, revisionAtExport, baseAtExport, syncId));
            if (!overtaken) {
                if (syncId) this.ownTexts.sent(this.ownSyncs.numberOf(syncId), content);
                this.latestDocument = { content };
                this.unsentBase = undefined;
                this.surface.afterSync?.();
            }
        } catch (error) {
            const e = error instanceof Error ? error : new Error(String(error));
            this.post(
                new LogErrorCommand(`Failed to sync diagram changes: ${e.message}`, e.stack, {
                    documentSyncFailed: true,
                }),
            );
        }
    }

    private post(message: DocumentSyncMessage): void {
        if (!this.disposed) {
            this.host.postMessage(message);
        }
    }
}
