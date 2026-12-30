import type { ImportCadence } from "@miragon/bpmn-modeler-types/domain";

import type { OwnEditsEffect } from "./ownSyncs";

/**
 * The least time between the end of one host import and the start of the
 * next while pushes keep coming. A typing peer pushes about every 200 ms, so a
 * longer floor folds its keystrokes into one import.
 */
export const IMPORT_THROTTLE_MIN_MS = 300;

/**
 * A page kept hidden imports a stream at most this often, or six times its
 * last import's length when that is longer: every page of a view type shares
 * one renderer, so a hidden page's import freezes the shown ones for as long.
 */
export const HIDDEN_IMPORT_FLOOR_MS = 4_000;
const HIDDEN_IMPORT_FACTOR = 6;

/**
 * How long a text that would take one of the page's edits off the canvas may
 * wait for the merge that holds the edit; a slower merge brings it back.
 */
export const CROSSING_HOLD_MS = 1_000;

/** How long after an import of `lastImportMs` the next one of a stream may start. */
export function importWindowMs(cadence: ImportCadence, lastImportMs: number): number {
    return cadence === "hidden"
        ? Math.max(HIDDEN_IMPORT_FLOOR_MS, HIDDEN_IMPORT_FACTOR * lastImportMs)
        : Math.max(IMPORT_THROTTLE_MIN_MS, lastImportMs);
}

/**
 * The cadence a push is imported at: the one its post marks, but the shown one
 * for a page whose edit may still come back merged, such as by a script tab
 * typed into over the hidden diagram. An import of a text that crossed the
 * edit drops it from the page, so each next edit clashes with it until the
 * page imports the merge.
 */
export function importCadence(marked: ImportCadence, mergeMayCome: boolean): ImportCadence {
    return mergeMayCome ? "shown" : marked;
}

/** Whether a push at `next` shows a page that the push before kept hidden. */
export function showsAgain(previous: ImportCadence, next: ImportCadence): boolean {
    return previous === "hidden" && next === "shown";
}

/**
 * Whether the post that shows a hidden page again imports its text: not when
 * the page already holds that revision and nothing waits, since a re-import
 * would clear its undo history for nothing.
 */
export function importsOnShow(page: {
    readonly revision: number;
    readonly representedRevision: number;
    readonly pending: boolean;
}): boolean {
    return page.pending || page.revision !== page.representedRevision;
}

/**
 * Whether a post repeats the newest text the page took in, which waits, runs
 * or was tried. A host that carries `settledSync` answers a sync that crossed a
 * change with the document also where it wrote nothing, so the revision tells.
 */
export function repeatsText(
    post: { readonly settledSync: string | null | undefined; readonly revision: number },
    newestTextRevision: number | undefined,
): boolean {
    return post.settledSync !== undefined && post.revision === newestTextRevision;
}

export type ImportThrottleDecision =
    | { readonly kind: "importNow" }
    /** `postpones` moves a deadline already set for the text; any other only brings it forward. */
    | { readonly kind: "waitUntil"; readonly at: number; readonly postpones?: boolean }
    | { readonly kind: "held" };

/**
 * When a pushed host text may be imported: the first push of a quiet period
 * at once, later ones no sooner than a window after the last import ended,
 * folded to the newest text. The window ({@link importWindowMs}) follows the
 * cadence of the newest push and of the page's edits ({@link importCadence}),
 * so a stream leaves the page at least as long between imports as an import
 * takes. An edit's merge may come until an import that started after the edit
 * ended and one more import ran: the first may have crossed the edit's sync.
 * A push marked shown after one marked hidden shows the page again and imports
 * at once, or right after the running import.
 *
 * On a shown page a text that would take one of the page's edits off the
 * canvas waits for the host's answer to that edit, which takes its place, at
 * most {@link CROSSING_HOLD_MS}; one that brings an edit back imports at once.
 */
export class HostImportThrottle<T> {
    private waiting: { readonly item: T } | undefined;
    private queued = false;
    private running = false;
    private runningForced = false;
    private startedAt = 0;
    private lastEndedAt = Number.NEGATIVE_INFINITY;
    private lastImportLength = 0;
    private cadence: ImportCadence = "shown";
    private shownAgain = false;
    private editedSinceStart = false;
    private startedAfterEdit = false;
    /** When a text was first held for the page's edits since the last import began. */
    private heldSince: number | undefined;

    constructor(private readonly effectOnOwnEdits: (item: T) => OwnEditsEffect = () => "unknown") {}

    /** Whether a push marked `cadence` shows the page again. */
    shows(cadence: ImportCadence): boolean {
        return showsAgain(this.cadence, cadence);
    }

    /** A post marked `cadence` imports nothing: the page holds its text and nothing waits. */
    skipped(cadence: ImportCadence): void {
        this.cadence = cadence;
    }

    /** A push marked `cadence` arrived; it replaces any older text still waiting. */
    offer(item: T, now: number, cadence: ImportCadence = "shown"): ImportThrottleDecision {
        if (showsAgain(this.cadence, cadence)) this.shownAgain = true;
        this.cadence = cadence;
        this.waiting = { item };
        if (this.isBusy) return { kind: "held" };
        return this.decide(now);
    }

    /** The host settled a sync without a new text: `item` is the waiting text with that sync. */
    settled(item: T, now: number): ImportThrottleDecision | undefined {
        this.waiting = { item };
        if (this.isBusy || this.cadence === "hidden") return undefined;
        return this.decide(now);
    }

    /**
     * The page was edited: a text that waits crosses the edit's sync, and a
     * host that merges the two pushes the merge, which then imports in place
     * of the text. On a shown page the first edit puts the text off for that;
     * otherwise it imports no later than a shown window after the edit.
     */
    pageEdited(now: number): ImportThrottleDecision | undefined {
        this.editedSinceStart = true;
        if (this.isBusy || !this.waiting) return undefined;
        if (this.cadence === "shown" && this.effectOnOwnEdits(this.waiting.item) !== "unknown") {
            return { kind: "waitUntil", at: this.holdEndsAt(now), postpones: true };
        }
        // Never in the edit's own task: its sync goes out in a microtask of that task, and an
        // import queued there would run first and replace the edit before it was sent.
        return { kind: "waitUntil", at: now + importWindowMs("shown", this.lastImportLength) };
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
        if (taken) {
            this.running = true;
            this.startedAt = now;
            this.shownAgain = false;
            this.heldSince = undefined;
            this.startedAfterEdit = this.editedSinceStart;
            this.editedSinceStart = false;
        }
        return taken;
    }

    /**
     * An import that no push offered, such as the first document, starts. It
     * opens no window: a push right after the first document is the first of
     * a quiet period. Its length still counts as the last import's.
     */
    startForced(now: number): void {
        this.running = true;
        this.runningForced = true;
        this.startedAt = now;
    }

    /** The running import ended; what becomes of a text that waits, if one waits and none is queued. */
    ended(now: number): ImportThrottleDecision | undefined {
        if (!this.runningForced) this.lastEndedAt = now;
        this.lastImportLength = now - this.startedAt;
        this.running = false;
        this.runningForced = false;
        if (!this.waiting || this.queued) return undefined;
        return this.decide(now);
    }

    clear(): void {
        this.waiting = undefined;
        this.heldSince = undefined;
    }

    /** How long the last import took, a forced one too. */
    get lastImportMs(): number {
        return this.lastImportLength;
    }

    /** Whether a text waits for its import or is being imported. */
    get isPending(): boolean {
        return this.running || this.waiting !== undefined;
    }

    /** The text that waits for its import to start. */
    get waitingItem(): T | undefined {
        return this.waiting?.item;
    }

    private decide(now: number): ImportThrottleDecision {
        const at = this.importsFrom(now);
        if (now >= at) {
            this.queued = true;
            return { kind: "importNow" };
        }
        return { kind: "waitUntil", at };
    }

    private importsFrom(now: number): number {
        if (this.shownAgain) return Number.NEGATIVE_INFINITY;
        const effect =
            this.cadence === "shown" && this.waiting
                ? this.effectOnOwnEdits(this.waiting.item)
                : "none";
        if (effect === "takesOff") return this.holdEndsAt(now);
        // The host answered what the text was held for, so a later edit gets a limit of its own.
        this.heldSince = undefined;
        if (effect === "bringsBack") return Number.NEGATIVE_INFINITY;
        const mergeMayCome = this.editedSinceStart || this.startedAfterEdit;
        const cadence = importCadence(this.cadence, mergeMayCome);
        return this.lastEndedAt + importWindowMs(cadence, this.lastImportLength);
    }

    private holdEndsAt(now: number): number {
        this.heldSince ??= now;
        return this.heldSince + Math.max(CROSSING_HOLD_MS, this.lastImportLength);
    }

    private get isBusy(): boolean {
        return this.queued || this.running;
    }
}
