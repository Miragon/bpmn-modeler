import {
    type DocumentFlushedCommand,
    type HostDocumentReceipt,
    HostDocumentRevisions,
    LogErrorCommand,
    SyncDocumentCommand,
} from "@miragon/bpmn-modeler-shared";
import { serializeAsync } from "@miragon/bpmn-modeler-types";

import {
    HostDocumentReadability,
    type ReadabilityChange,
    unreadableCauseOf,
} from "../domain/documentReadability";
import type { SpikeImportWindow } from "../domain/importThrottle";
import type { DocumentSyncSurface } from "../port/documentSyncSurface";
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
    private runningImport: Promise<void> | undefined;
    private readonly readability: HostDocumentReadability | undefined;
    private readonly onReadabilityChanged: ((change: ReadabilityChange) => void) | undefined;

    private readonly serializedOperation = serializeAsync(
        async (operation: () => Promise<void>): Promise<void> => operation(),
    );
    private readonly hostImports = new HostImportScheduler({
        runExclusive: (operation) => this.serializedOperation(operation),
        importText: (content, documentRevision) => this.importText(content, documentRevision),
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
        { surface, flushLock, isReady, onReadabilityChanged }: WebviewDocumentSyncOptions,
    ) {
        this.surface = surface;
        this.flushLock = flushLock;
        this.isReady = isReady;
        this.onReadabilityChanged = onReadabilityChanged;
        this.readability = onReadabilityChanged ? new HostDocumentReadability() : undefined;
    }

    /** Records a host push; an edit already sent stays sent, and the host decides on its revision. */
    receive(documentRevision: number): HostDocumentReceipt {
        return this.revisions.receive(documentRevision);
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
     * keep coming, once the throttle's window ends, folded to the newest text.
     */
    importOnArrival(
        content: string | undefined,
        documentRevision: number,
        spikeWindow?: SpikeImportWindow,
    ): Promise<void> {
        return this.hostImports.offer(content, documentRevision, spikeWindow);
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

    async exportContent(): Promise<string> {
        this.surface.flushPendingInput?.();
        return this.surface.exportDocument();
    }

    /** Stops posting to the host and drops every pending import and sync. */
    dispose(): void {
        this.disposed = true;
        this.outbound.cancel();
        this.hostImports.cancel();
        this.flushLock.release();
    }

    private async importText(content: string | undefined, documentRevision: number): Promise<void> {
        let ended = (): void => {};
        this.runningImport = new Promise<void>((resolve) => {
            ended = resolve;
        });
        // SPIKE #3144: records each host import for the hidden-page measurement.
        const spikeEntry = spikeImportStarted(content, documentRevision);
        try {
            await this.surface.importDocument(content);
            spikeEntry.end = Date.now();
            spikeEntry.ok = true;
            this.latestDocument = { content };
            this.revisions.markImported(documentRevision);
            this.followReadability(this.readability?.textImported());
        } catch (error) {
            spikeEntry.end = Date.now();
            spikeEntry.ok = false;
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

    private followReadability(change: ReadabilityChange | undefined): void {
        if (change) this.onReadabilityChanged?.(change);
    }

    private async sendChanges(): Promise<void> {
        // The modeler's event bus discards the returned promise, so an uncaught
        // rejection would only reach the global hook as a context-free line.
        try {
            const revisionAtExport = this.revisions.representedRevision;
            const importsAtExport = this.revisions.importCount;
            const content = await this.surface.exportDocument();
            // Sent even when a host import finished meanwhile: the content was made
            // against `revisionAtExport`, and the host decides on that revision.
            this.post(new SyncDocumentCommand(content, revisionAtExport));
            if (!this.revisions.importedSince(importsAtExport)) {
                this.latestDocument = { content };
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

// SPIKE #3144: import log on the page's global, read by the VS Code smoke spike through the frame.
interface SpikeImport {
    revision: number;
    start: number;
    end?: number;
    ok?: boolean;
    length: number;
    token: number | undefined;
    visibility: string;
}

function spikeImportStarted(content: string | undefined, documentRevision: number): SpikeImport {
    const spike = ((globalThis as { __spike3144?: { imports: SpikeImport[]; lastContent?: string } })
        .__spike3144 ??= { imports: [] });
    const match = content ? /"PEER-(\d+)"/.exec(content) : null;
    const entry: SpikeImport = {
        revision: documentRevision,
        start: Date.now(),
        length: content?.length ?? 0,
        token: match ? Number(match[1]) : undefined,
        visibility: typeof document === "undefined" ? "none" : document.visibilityState,
    };
    spike.imports.push(entry);
    spike.lastContent = content;
    return entry;
}
