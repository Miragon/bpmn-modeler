import {
    type DocumentFlushedCommand,
    type HostDocumentReceipt,
    HostDocumentRevisions,
    LogErrorCommand,
    SyncDocumentCommand,
} from "@miragon/bpmn-modeler-shared";
import { asyncDebounce, serializeAsync } from "@miragon/bpmn-modeler-types";

import type { DocumentSyncSurface } from "../port/documentSyncSurface";
import { createFlushResponder, type FlushSource } from "./flushResponder";
import type { InertLock } from "./inertLock";

export interface WebviewDocumentSyncOptions {
    readonly surface: DocumentSyncSurface;
    /** Held while a destructive host flush (close, revert) inspects pending work. */
    readonly flushLock: InertLock;
    /** Whether the modeler finished bootstrapping, for the flush protocol. */
    readonly isReady: () => boolean;
}

type DocumentSyncMessage = SyncDocumentCommand | DocumentFlushedCommand | LogErrorCommand;

type DocumentSyncChannel = { postMessage: (message: DocumentSyncMessage) => void };

export const HOST_UPDATE_DEBOUNCE_MS = 100;
// The host recovers the sub-300ms tail through the flush protocol.
export const SYNC_DEBOUNCE_MS = 300;

/**
 * SPIKE #2983 MEASUREMENT PATCH, not a fix. A spec selects the outbound sync
 * before it boots the webview by setting `globalThis.__peerSimSyncVariant`:
 * - unset: today's 300 ms sync debounce and 100 ms import debounce;
 * - "A": #2984 as planned, the export runs at the end of the task in which the
 *   change fired (one microtask), several changes of one task coalesce, at
 *   most one export in flight and the next one queued;
 * - "B": "A" plus the import debounce at 0 ms.
 */
type MeasurementSyncVariant = "debounce" | "A" | "B";

function measurementSyncVariant(): MeasurementSyncVariant {
    const selected = (globalThis as { __peerSimSyncVariant?: unknown }).__peerSimSyncVariant;
    return selected === "A" || selected === "B" ? selected : "debounce";
}

/** Counts of the variant-A sync, read by the spike's burst measurement through `globalThis`. */
interface TaskSyncProbe {
    scheduled: number;
    exports: number;
    coalesced: number;
    queuedBehindInFlight: number;
}

/**
 * A modeler webview's document synchronisation with its host, shared by the
 * BPMN and DMN webviews: host revisions, the serialized modeler-operation
 * queue, the debounced host import, the debounced outbound sync and the flush
 * protocol. Each webview keeps only its own boot sequence on top.
 */
export class WebviewDocumentSync implements FlushSource {
    private readonly revisions = new HostDocumentRevisions();
    private readonly surface: DocumentSyncSurface;
    private readonly flushLock: InertLock;
    private disposed = false;
    private latestDocument: { readonly content: string | undefined } | undefined;

    private readonly variant = measurementSyncVariant();
    private taskSyncScheduled = false;
    private taskSyncGeneration = 0;
    private taskSyncInFlight: Promise<void> | undefined;
    private taskSyncAgain = false;
    private readonly taskSyncProbe: TaskSyncProbe = {
        scheduled: 0,
        exports: 0,
        coalesced: 0,
        queuedBehindInFlight: 0,
    };

    private readonly serializedOperation = serializeAsync(
        async (operation: () => Promise<void>): Promise<void> => operation(),
    );
    private readonly debouncedHostUpdate = asyncDebounce(
        (content: string | undefined, documentRevision: number) =>
            this.importNow(content, documentRevision),
        this.variant === "B" ? 0 : HOST_UPDATE_DEBOUNCE_MS,
    );
    private readonly debouncedSync = asyncDebounce(() => this.sendChanges(), SYNC_DEBOUNCE_MS, {
        maxWait: 1000,
    });

    readonly respondToFlush = createFlushResponder(this, (reply) => this.post(reply));

    readonly isReady: () => boolean;

    constructor(
        private readonly host: DocumentSyncChannel,
        { surface, flushLock, isReady }: WebviewDocumentSyncOptions,
    ) {
        this.surface = surface;
        this.flushLock = flushLock;
        this.isReady = isReady;
        (globalThis as { __peerSimTaskSyncProbe?: TaskSyncProbe }).__peerSimTaskSyncProbe =
            this.taskSyncProbe;
    }

    /**
     * Records a host push. An update drops any pending outbound sync: the
     * host's copy is authoritative, so a stale export must not clobber it.
     */
    receive(documentRevision: number): HostDocumentReceipt {
        const receipt = this.revisions.receive(documentRevision);
        if (receipt === "update") {
            // Variant A/B: a task sync is never pending across the task boundary a push arrives on.
            this.debouncedSync.cancel();
        }
        return receipt;
    }

    /** Queues `operation` behind every import and operation ahead of it. */
    runExclusive(operation: () => Promise<void>): Promise<void> {
        return this.serializedOperation(operation);
    }

    importNow(content: string | undefined, documentRevision: number): Promise<void> {
        return this.serializedOperation(async () => {
            await this.surface.importDocument(content);
            this.latestDocument = { content };
            this.revisions.markImported(documentRevision);
        });
    }

    importDebounced(content: string | undefined, documentRevision: number): Promise<void> {
        return this.debouncedHostUpdate(content, documentRevision);
    }

    /** Drains debounced host imports; a failed one is reported and the drain goes on. */
    async flushPendingImports(onError: (error: unknown) => void): Promise<void> {
        while (this.debouncedHostUpdate.pending()) {
            try {
                await this.debouncedHostUpdate.flush();
            } catch (error) {
                onError(error);
            }
        }
    }

    cancelPendingImports(): void {
        this.debouncedHostUpdate.cancel();
    }

    scheduleSync(): void {
        this.revisions.markEdited();
        if (this.variant === "debounce") {
            void this.debouncedSync();
            return;
        }
        this.taskSyncProbe.scheduled++;
        if (this.taskSyncScheduled) {
            this.taskSyncProbe.coalesced++;
            return;
        }
        this.taskSyncScheduled = true;
        const generation = this.taskSyncGeneration;
        // The microtask runs once the task that fired the change has unwound, before any other task.
        queueMicrotask(() => {
            if (generation !== this.taskSyncGeneration || !this.taskSyncScheduled) return;
            this.taskSyncScheduled = false;
            this.startTaskSync();
        });
    }

    /** Fires the pending sync once, without waiting for one it schedules. */
    flushSyncOnce(): Promise<void> {
        if (this.variant === "debounce") return this.debouncedSync.flush();
        if (this.taskSyncScheduled) {
            this.taskSyncScheduled = false;
            this.taskSyncGeneration++;
            this.startTaskSync();
        }
        return this.taskSyncInFlight ?? Promise.resolve();
    }

    async flushPendingSync(): Promise<void> {
        this.surface.flushPendingInput?.();
        await this.flushScheduledSync();
    }

    /** Drains the scheduled sync and leaves input the surface still holds unapplied. */
    async flushScheduledSync(): Promise<void> {
        if (this.variant === "debounce") {
            while (this.debouncedSync.pending()) {
                await this.debouncedSync.flush();
            }
            return;
        }
        while (this.hasPendingTaskSync()) {
            await this.flushSyncOnce();
        }
    }

    cancelPendingSync(): void {
        this.debouncedSync.cancel();
        this.taskSyncScheduled = false;
        this.taskSyncAgain = false;
        this.taskSyncGeneration++;
    }

    hasPendingSync(): boolean {
        const scheduled =
            this.variant === "debounce" ? this.debouncedSync.pending() : this.hasPendingTaskSync();
        return scheduled || (this.surface.hasPendingInput?.() ?? false);
    }

    hasPendingHostUpdate(): boolean {
        return this.debouncedHostUpdate.pending();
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
        this.cancelPendingSync();
        this.debouncedHostUpdate.cancel();
        this.flushLock.release();
    }

    private hasPendingTaskSync(): boolean {
        return this.taskSyncScheduled || this.taskSyncInFlight !== undefined || this.taskSyncAgain;
    }

    private startTaskSync(): void {
        if (this.taskSyncInFlight) {
            this.taskSyncProbe.queuedBehindInFlight++;
            this.taskSyncAgain = true;
            return;
        }
        this.taskSyncProbe.exports++;
        this.taskSyncInFlight = this.sendChanges().finally(() => {
            this.taskSyncInFlight = undefined;
            if (this.taskSyncAgain && !this.disposed) {
                this.taskSyncAgain = false;
                this.startTaskSync();
            }
        });
    }

    private async sendChanges(): Promise<void> {
        // The modeler's event bus discards the returned promise, so an uncaught
        // rejection would only reach the global hook as a context-free line.
        try {
            const versionAtExport = this.revisions.version;
            const content = await this.surface.exportDocument();
            if (!this.revisions.isCurrent(versionAtExport) || this.debouncedHostUpdate.pending()) {
                return;
            }
            this.post(new SyncDocumentCommand(content, this.revisions.representedRevision));
            this.latestDocument = { content };
            this.surface.afterSync?.();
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
