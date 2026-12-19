export interface OutboundSyncPorts {
    /** Exports the document and posts it; settles once the post went out or failed. */
    readonly send: () => Promise<void>;
    /** Whether a host import is between its start and its end right now. */
    readonly isImportRunning: () => boolean;
    /** Settles once the running host import ended. */
    readonly importEnded: () => Promise<void>;
}

/**
 * Sends each edit with the change that made it: the export runs in a
 * microtask of the change's task, so a host push, which arrives in a task of
 * its own, never finds an edit that waits to be sent. Changes of one task
 * share one export, an edit made during an export is sent after it, and one
 * made during a host import is sent after the import, at its revision.
 */
export class OutboundSync {
    private scheduled = false;
    private generation = 0;
    private inFlight: Promise<void> | undefined;
    private again = false;
    private deferredBehindImport = false;

    constructor(private readonly ports: OutboundSyncPorts) {}

    schedule(): void {
        if (this.scheduled) return;
        this.scheduled = true;
        const generation = this.generation;
        // A microtask, not the change's own listener: the export must not run inside
        // the event bus's dispatch, where a follow-up command such as the align to
        // origin would nest in the change that triggered it.
        queueMicrotask(() => {
            if (generation !== this.generation) return;
            this.scheduled = false;
            this.start();
        });
    }

    /** Sends a scheduled edit now and settles with the send in flight, without waiting for a later one. */
    sendNow(): Promise<void> {
        if (this.scheduled) {
            this.scheduled = false;
            this.generation++;
            this.start();
        }
        return this.inFlight ?? Promise.resolve();
    }

    /** Settles once the sync exported now, if any, was posted, without waiting for a later one. */
    posted(): Promise<void> {
        return this.inFlight ?? Promise.resolve();
    }

    /**
     * Sends everything still owed, waiting for a running import that holds an
     * edit back. A queued import is never waited for: the caller may be the
     * operation it queues behind.
     */
    async drain(): Promise<void> {
        while (this.isPending()) {
            if (this.deferredBehindImport) {
                await this.ports.importEnded();
                this.resumeAfterImport();
                continue;
            }
            await this.sendNow();
        }
    }

    /** Sends the edit a host import held back, now that the import has ended. */
    resumeAfterImport(): void {
        if (!this.deferredBehindImport) return;
        this.deferredBehindImport = false;
        this.start();
    }

    /** Drops every edit not yet sent; an export already running still posts. */
    cancel(): void {
        this.scheduled = false;
        this.again = false;
        this.deferredBehindImport = false;
        this.generation++;
    }

    isPending(): boolean {
        return (
            this.scheduled || this.inFlight !== undefined || this.again || this.deferredBehindImport
        );
    }

    private start(): void {
        if (this.inFlight) {
            this.again = true;
            return;
        }
        if (this.ports.isImportRunning()) {
            this.deferredBehindImport = true;
            return;
        }
        this.inFlight = this.ports.send().finally(() => {
            this.inFlight = undefined;
            if (this.again) {
                this.again = false;
                this.start();
            }
        });
    }
}
