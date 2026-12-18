import { DocumentSyncOutcome, mergedIntoDocument } from "./documentWrite";

/** A page whose recent imports take longer than this, by their median, is heavy. */
export const PARK_ABOVE_MS = 1_000;
/** A heavy page is light again once that median falls below this, so a page near the threshold does not flap. */
export const LIGHT_BELOW_MS = 750;
/** How many of a page's latest imports the median reads. */
export const IMPORT_SAMPLES = 5;

function median(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * What a session knows of its page's imports, from the page's reports: how
 * long they take, whether the page imported the last text it was sent, and
 * whether it holds every revision the core wrote with an edit of it the page
 * does not hold as its text.
 * Every BPMN page shares one renderer, so a heavy page's import freezes the
 * shown ones; a page that imported all it was sent holds no text or edit that
 * waits for an import.
 */
export class PageImports {
    private constructor(
        private readonly samples: readonly number[],
        readonly heavy: boolean,
        private readonly postedRevision: number | undefined,
        private readonly importedRevision: number | undefined,
        private readonly unheldEditRevision: number | undefined,
    ) {}

    static none(): PageImports {
        return new PageImports([], false, undefined, undefined, undefined);
    }

    /** A render at `revision` reached the page. */
    posted(revision: number): PageImports {
        return new PageImports(
            this.samples,
            this.heavy,
            revision,
            this.importedRevision,
            this.unheldEditRevision,
        );
    }

    /**
     * The page reported importing `revision` in `importMs`. A patch of the
     * canvas is left out of the median: the next change may need the full
     * import again, and a hidden page would not be parked for it.
     */
    imported(revision: number, importMs: number, patched = false): PageImports {
        const samples = patched ? this.samples : [...this.samples, importMs].slice(-IMPORT_SAMPLES);
        const typical = samples.length > 0 ? median(samples) : 0;
        const heavy = this.heavy ? typical >= LIGHT_BELOW_MS : typical > PARK_ABOVE_MS;
        const importedRevision = Math.max(this.importedRevision ?? revision, revision);
        return new PageImports(
            samples,
            heavy,
            this.postedRevision,
            importedRevision,
            this.unheldEditRevision,
        );
    }

    /** The core handled an edit the page did not take, and left the document at `revision`. */
    coreHandled(revision: number): PageImports {
        return this.withUnheldEdit(revision);
    }

    /**
     * The core processed the page's sync, which left the document at
     * `revision`: a sync it merged into a change that crossed it is an edit
     * the page holds on another text than the merge.
     */
    synced(outcome: DocumentSyncOutcome, revision: number): PageImports {
        return mergedIntoDocument(outcome) ? this.withUnheldEdit(revision) : this;
    }

    /**
     * A new page asked for its document: it holds nothing yet, imports as
     * slowly as the last, and is rendered the current text, what the core
     * left in it included.
     */
    booted(): PageImports {
        return new PageImports(this.samples, this.heavy, undefined, undefined, undefined);
    }

    /**
     * Whether an edit may go to the page: it would apply the edit to the text
     * it holds and sync it at that text's revision, so a page that has not
     * imported every revision the core wrote with an edit of it, handled for
     * it or merged from its sync, would sync over that edit or set the tab
     * back, and the core keeps handling its edits.
     */
    get takesEdits(): boolean {
        return (
            this.unheldEditRevision === undefined ||
            (this.importedRevision ?? -Infinity) >= this.unheldEditRevision
        );
    }

    get caughtUp(): boolean {
        return (this.importedRevision ?? -Infinity) >= (this.postedRevision ?? Infinity);
    }

    private withUnheldEdit(revision: number): PageImports {
        return new PageImports(
            this.samples,
            this.heavy,
            this.postedRevision,
            this.importedRevision,
            Math.max(this.unheldEditRevision ?? revision, revision),
        );
    }
}
