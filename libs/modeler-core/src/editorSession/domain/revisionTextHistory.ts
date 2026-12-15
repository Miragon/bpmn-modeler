import { CROSSING_EDIT_BASE_LIMITS } from "@miragon/bpmn-modeler-shared";

export interface RevisionTextLimits {
    readonly maxRevisions: number;
    readonly maxCharacters: number;
}

const DEFAULT_LIMITS: RevisionTextLimits = CROSSING_EDIT_BASE_LIMITS;

const CLOSED = Symbol("closed");
type RevisionEntry = string | typeof CLOSED;

function sizeOf(entry: RevisionEntry | undefined): number {
    return typeof entry === "string" ? entry.length : 0;
}

/**
 * The last text a document held at each recent revision, or the last page edit
 * merged against it, so a page edit made against an older revision can find
 * the text it was made on. Revisions only
 * grow, so one never held below the newest was forgotten or never current, and
 * is not taken back. The newest revision and the one the page syncs at are
 * always kept, however long their texts: a page sent a newer text may still
 * sync at the older one until it imported it.
 * Texts are kept as given, line endings included: a merge normalizes both of
 * its sides anyway.
 */
export class RevisionTextHistory {
    // Insertion order is revision order, so the first entry is the oldest.
    private readonly entries = new Map<number, RevisionEntry>();
    private characters = 0;
    private newestRevision: number | undefined;
    private pinned: number | undefined;

    constructor(private readonly limits: RevisionTextLimits = DEFAULT_LIMITS) {}

    record(revision: number, text: string): void {
        this.put(revision, text);
    }

    /**
     * A write the page did not produce changed the document at `revision`, so
     * no text there is the base of a page edit made at it.
     */
    close(revision: number): void {
        this.put(revision, CLOSED);
    }

    /** The page was sent the text at `revision`; before its first sync, it syncs there. */
    sentToPage(revision: number): void {
        if (this.pinned === undefined) this.keepFrom(revision);
    }

    importedByPage(_revision: number): void {}

    /**
     * The page synced at `revision`, so it imported that text, and it syncs
     * there until it imports a newer one, however many revisions follow.
     */
    syncedByPage(revision: number): void {
        if (this.pinned === undefined || revision > this.pinned) this.keepFrom(revision);
    }

    private keepFrom(revision: number): void {
        this.pinned = revision;
        this.forgetOldest();
    }

    textAt(revision: number): string | undefined {
        const entry = this.entries.get(revision);
        return typeof entry === "string" ? entry : undefined;
    }

    private put(revision: number, entry: RevisionEntry): void {
        const held = this.entries.get(revision);
        if (held === CLOSED) return;
        if (held === undefined && !this.isNewerThanHeld(revision)) return;
        this.characters += sizeOf(entry) - sizeOf(held);
        this.entries.set(revision, entry);
        if (held === undefined) this.newestRevision = revision;
        this.forgetOldest();
    }

    private isNewerThanHeld(revision: number): boolean {
        return this.newestRevision === undefined || revision > this.newestRevision;
    }

    private forgetOldest(): void {
        for (const [revision, entry] of this.entries) {
            if (this.withinLimits()) return;
            if (revision === this.newestRevision || revision === this.pinned) continue;
            this.entries.delete(revision);
            this.characters -= sizeOf(entry);
        }
    }

    private withinLimits(): boolean {
        return (
            this.entries.size <= this.limits.maxRevisions &&
            this.characters <= this.limits.maxCharacters
        );
    }
}
