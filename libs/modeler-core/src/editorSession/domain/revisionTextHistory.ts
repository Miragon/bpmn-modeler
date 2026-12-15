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
 * is not taken back. The newest revision and the newest one the page imported
 * are always kept, however long their texts. A revision sent to the page since
 * is kept before any other until the page imports it or a newer one, but only
 * within the limits: a page that never reports an import holds no more.
 * Texts are kept as given, line endings included: a merge normalizes both of
 * its sides anyway.
 */
export class RevisionTextHistory {
    // Insertion order is revision order, so the first entry is the oldest.
    private readonly entries = new Map<number, RevisionEntry>();
    private characters = 0;
    private newestRevision: number | undefined;
    private importedRevision: number | undefined;
    private readonly sentRevisions = new Set<number>();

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

    /** The page was sent the text at `revision`: it may import it and sync there. */
    sentToPage(revision: number): void {
        if (!this.entries.has(revision) || !this.isAfterImported(revision)) return;
        this.sentRevisions.add(revision);
        this.forgetOldest();
    }

    /**
     * The page imported the text at `revision`, so it syncs there or at a newer
     * one from now on, however many revisions follow.
     */
    importedByPage(revision: number): void {
        if (!this.isAfterImported(revision)) return;
        this.importedRevision = revision;
        for (const sent of this.sentRevisions) {
            if (sent <= revision) this.sentRevisions.delete(sent);
        }
        this.forgetOldest();
    }

    textAt(revision: number): string | undefined {
        const entry = this.entries.get(revision);
        return typeof entry === "string" ? entry : undefined;
    }

    private isAfterImported(revision: number): boolean {
        return this.importedRevision === undefined || revision > this.importedRevision;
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
        for (const revision of this.entries.keys()) {
            if (this.withinLimits()) return;
            if (!this.isKept(revision) && !this.sentRevisions.has(revision)) this.forget(revision);
        }
        for (const revision of this.entries.keys()) {
            if (this.withinLimits()) return;
            if (!this.isKept(revision)) this.forget(revision);
        }
    }

    private isKept(revision: number): boolean {
        return revision === this.newestRevision || revision === this.importedRevision;
    }

    private forget(revision: number): void {
        this.characters -= sizeOf(this.entries.get(revision));
        this.entries.delete(revision);
        this.sentRevisions.delete(revision);
    }

    private withinLimits(): boolean {
        return (
            this.entries.size <= this.limits.maxRevisions &&
            this.characters <= this.limits.maxCharacters
        );
    }
}
