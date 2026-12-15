/**
 * The least time between the end of one host import and the start of the
 * next while pushes keep coming. A typing peer pushes about every 200 ms, so a
 * longer floor folds its keystrokes into one import.
 */
export const IMPORT_THROTTLE_MIN_MS = 300;

/**
 * SPIKE #3144: how a push wants its window. `hidden`: the page is kept hidden, so it waits
 * max(floorMs, factor x last import) after its last import. `urgent`: the page was just shown and imports at once.
 */
export interface SpikeImportWindow {
    readonly hidden?: { readonly floorMs: number; readonly factor: number };
    readonly urgent?: boolean;
}

export type ImportThrottleDecision =
    | { readonly kind: "importNow" }
    | { readonly kind: "waitUntil"; readonly at: number }
    | { readonly kind: "held" };

/**
 * When a pushed host text may be imported: the first push of a quiet period
 * at once, later ones no sooner than a window after the last import ended,
 * folded to the newest text. The window is the floor, or the last import's
 * duration when that took longer, so a stream leaves the page at least as
 * long between imports as an import takes.
 */
export class HostImportThrottle<T> {
    private waiting: { readonly item: T } | undefined;
    private queued = false;
    private running = false;
    private runningForced = false;
    private startedAt = 0;
    // SPIKE #3144: the window is computed from the last import and the waiting push's mark.
    private lastEndedAt = Number.NEGATIVE_INFINITY;
    private lastDuration = 0;
    private waitingWindow: SpikeImportWindow | undefined;
    private urgent = false;

    private get nextImportAt(): number {
        if (this.urgent) return Number.NEGATIVE_INFINITY;
        const hidden = this.waitingWindow?.hidden;
        const window = hidden
            ? Math.max(hidden.floorMs, hidden.factor * this.lastDuration)
            : Math.max(IMPORT_THROTTLE_MIN_MS, this.lastDuration);
        return this.lastEndedAt + window;
    }

    /** A push arrived; it replaces any older text still waiting. */
    offer(item: T, now: number, spikeWindow?: SpikeImportWindow): ImportThrottleDecision {
        this.waiting = { item };
        this.waitingWindow = spikeWindow;
        if (spikeWindow?.urgent) this.urgent = true;
        if (this.isBusy) return { kind: "held" };
        if (now >= this.nextImportAt) {
            this.queued = true;
            return { kind: "importNow" };
        }
        return { kind: "waitUntil", at: this.nextImportAt };
    }

    /** Whether the waiting text should be queued for import now, at the window's end or on a drain. */
    release(): boolean {
        if (this.isBusy || !this.waiting) return false;
        this.queued = true;
        return true;
    }

    /** The queued import starts and takes the newest text, which may have replaced the one queued. */
    start(now: number): { readonly item: T } | undefined {
        this.queued = false;
        const taken = this.waiting;
        this.waiting = undefined;
        this.urgent = false;
        if (taken) {
            this.running = true;
            this.startedAt = now;
        }
        return taken;
    }

    /**
     * An import that no push offered, such as the first document, starts. It
     * opens no window: a push right after the first document is the first of
     * a quiet period.
     */
    startForced(): void {
        this.running = true;
        this.runningForced = true;
    }

    /** The running import ended; what becomes of a text that waits, if one waits and none is queued. */
    ended(now: number): ImportThrottleDecision | undefined {
        if (!this.runningForced) {
            this.lastEndedAt = now;
            this.lastDuration = now - this.startedAt;
        }
        this.running = false;
        this.runningForced = false;
        if (!this.waiting || this.queued) return undefined;
        if (now >= this.nextImportAt) {
            this.queued = true;
            return { kind: "importNow" };
        }
        return { kind: "waitUntil", at: this.nextImportAt };
    }

    clear(): void {
        this.waiting = undefined;
    }

    /** Whether a text waits for its import or is being imported. */
    get isPending(): boolean {
        return this.running || this.waiting !== undefined;
    }

    private get isBusy(): boolean {
        return this.queued || this.running;
    }
}
