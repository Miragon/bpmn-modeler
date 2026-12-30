import type { ImportCadence } from "@miragon/bpmn-modeler-types/domain";

import { HostImportThrottle, type ImportThrottleDecision } from "../domain/importThrottle";
import type { OwnEditsEffect } from "../domain/ownSyncs";

interface HostText {
    readonly content: string | undefined;
    readonly documentRevision: number;
    /** The last sync the host was done with when it read the text; absent from a host that names none. */
    readonly settledSync: string | null | undefined;
    /** Counts offers, so a drain can tell a text that waited when it began from a later push. */
    readonly offer: number;
}

interface ImportCaller {
    readonly resolve: () => void;
    readonly reject: (error: unknown) => void;
}

export interface HostImportSchedulerPorts {
    /** Queues an operation behind every import and operation ahead of it. */
    readonly runExclusive: (operation: () => Promise<void>) => Promise<void>;
    /** Imports a host text into the modeler; resolves to whether the modeler patched its canvas instead. */
    readonly importText: (
        content: string | undefined,
        documentRevision: number,
        settledSync?: string | null,
    ) => Promise<boolean>;
    /** What importing a text that names `settledSync` would do to the page's own edits now. */
    readonly effectOnOwnEdits: (settledSync: string | null | undefined) => OwnEditsEffect;
    /** Hears each import that succeeded, with the revision imported, how long it took and whether it patched. */
    readonly imported?: (documentRevision: number, importMs: number, patched: boolean) => void;
}

/**
 * Imports host texts as the {@link HostImportThrottle} allows: a push of a
 * quiet period in the task it arrives in, a stream of pushes at most once a
 * window of its cadence, always the newest text. A caller whose text a newer one replaced
 * settles with the import that carries the newer text.
 */
export class HostImportScheduler {
    private readonly throttle = new HostImportThrottle<HostText>(({ settledSync }) =>
        this.ports.effectOnOwnEdits(settledSync),
    );
    private waitingCallers: ImportCaller[] = [];
    private windowTimer: ReturnType<typeof setTimeout> | undefined;
    private windowTimerAt = Number.POSITIVE_INFINITY;
    private throttledRun: Promise<void> | undefined;
    private forcedRun: Promise<void> | undefined;
    private offers = 0;
    private importedThroughOffer = 0;

    constructor(private readonly ports: HostImportSchedulerPorts) {}

    offer(
        content: string | undefined,
        documentRevision: number,
        cadence: ImportCadence,
        settledSync?: string | null,
    ): Promise<void> {
        const settled = new Promise<void>((resolve, reject) => {
            this.waitingCallers.push({ resolve, reject });
        });
        const decision = this.throttle.offer(
            { content, documentRevision, settledSync, offer: ++this.offers },
            Date.now(),
            cadence,
        );
        this.follow(decision);
        return settled;
    }

    /** Whether a push marked `cadence` shows the page again. */
    shows(cadence: ImportCadence): boolean {
        return this.throttle.shows(cadence);
    }

    /** A post marked `cadence` imports nothing: the page holds its text and nothing waits. */
    skipped(cadence: ImportCadence): void {
        this.throttle.skipped(cadence);
    }

    /**
     * The host was done with `settledSync` without a new text, so the text that
     * waits accounts for it too; `false` when none waits.
     */
    settled(settledSync: string | null): boolean {
        const waiting = this.throttle.waitingItem;
        if (!waiting) return false;
        this.follow(this.throttle.settled({ ...waiting, settledSync }, Date.now()));
        return true;
    }

    /** The page was edited; a text that waits may import sooner, or later for the edit's merge. */
    pageEdited(): void {
        this.follow(this.throttle.pageEdited(Date.now()));
    }

    /** Imports `content` now, behind the queue, as the first document must be. */
    importForced(content: string | undefined, documentRevision: number): Promise<void> {
        const run = this.ports.runExclusive(async () => {
            this.throttle.startForced(Date.now());
            let patched: boolean;
            try {
                patched = await this.ports.importText(content, documentRevision);
            } finally {
                this.importEnded();
            }
            this.ports.imported?.(documentRevision, this.throttle.lastImportMs, patched);
        });
        const tracked = run.then(
            () => undefined,
            () => undefined,
        );
        this.forcedRun = tracked;
        void tracked.then(() => {
            if (this.forcedRun === tracked) this.forcedRun = undefined;
        });
        return run;
    }

    /**
     * Imports the text that waits when the drain begins now, ignoring the
     * window; a failed import is reported and the drain goes on. Pushes after
     * that go back to the throttle, so a stream cannot keep a drain going.
     */
    async drain(onError: (error: unknown) => void): Promise<void> {
        const lastOfferToImport = this.offers;
        for (;;) {
            const owed = this.importedThroughOffer < lastOfferToImport;
            if (owed && this.throttle.release()) this.queueThrottledImport();
            const run = owed ? (this.throttledRun ?? this.forcedRun) : this.forcedRun;
            if (!run) return;
            try {
                await run;
            } catch (error) {
                onError(error);
            }
        }
    }

    /** Drops the waiting text; its callers settle without an import. An import already queued imports nothing. */
    cancel(): void {
        this.clearWindowTimer();
        this.throttle.clear();
        for (const caller of this.waitingCallers.splice(0)) caller.resolve();
    }

    /** Whether a host text waits for its import or is being imported. */
    isPending(): boolean {
        return this.throttle.isPending;
    }

    /** The revision of the host text that waits for its import to start. */
    waitingRevision(): number | undefined {
        return this.throttle.waitingItem?.documentRevision;
    }

    private queueThrottledImport(): void {
        this.clearWindowTimer();
        const run = this.ports.runExclusive(async () => {
            const taken = this.throttle.start(Date.now());
            const callers = this.waitingCallers.splice(0);
            if (!taken) return;
            let patched: boolean;
            try {
                patched = await this.ports.importText(
                    taken.item.content,
                    taken.item.documentRevision,
                    taken.item.settledSync,
                );
                for (const caller of callers) caller.resolve();
            } catch (error) {
                for (const caller of callers) caller.reject(error);
                throw error;
            } finally {
                this.importedThroughOffer = taken.item.offer;
                this.importEnded();
            }
            this.ports.imported?.(taken.item.documentRevision, this.throttle.lastImportMs, patched);
        });
        this.throttledRun = run;
        run.then(
            () => this.forgetThrottledRun(run),
            () => this.forgetThrottledRun(run),
        );
    }

    private forgetThrottledRun(run: Promise<void>): void {
        if (this.throttledRun === run) this.throttledRun = undefined;
    }

    private importEnded(): void {
        this.follow(this.throttle.ended(Date.now()));
    }

    private follow(decision: ImportThrottleDecision | undefined): void {
        if (decision?.kind === "importNow") {
            this.queueThrottledImport();
        } else if (decision?.kind === "waitUntil") {
            this.armWindowTimer(decision.at, decision.postpones);
        }
    }

    /** Keeps the earliest deadline unless the throttle postpones, so a stream never puts the import off. */
    private armWindowTimer(at: number, postpones = false): void {
        if (!postpones && at >= this.windowTimerAt) return;
        this.clearWindowTimer();
        this.windowTimerAt = at;
        this.windowTimer = setTimeout(
            () => {
                this.clearWindowTimer();
                if (this.throttle.release()) this.queueThrottledImport();
            },
            Math.max(0, at - Date.now()),
        );
    }

    private clearWindowTimer(): void {
        clearTimeout(this.windowTimer);
        this.windowTimer = undefined;
        this.windowTimerAt = Number.POSITIVE_INFINITY;
    }
}
