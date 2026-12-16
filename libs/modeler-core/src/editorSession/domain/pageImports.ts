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
 * whether it holds the text the core left when it handled an edit for it.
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
        private readonly coreHandledRevision: number | undefined,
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
            this.coreHandledRevision,
        );
    }

    /** The page reported importing `revision` in `importMs`. */
    imported(revision: number, importMs: number): PageImports {
        const samples = [...this.samples, importMs].slice(-IMPORT_SAMPLES);
        const typical = median(samples);
        const heavy = this.heavy ? typical >= LIGHT_BELOW_MS : typical > PARK_ABOVE_MS;
        const importedRevision = Math.max(this.importedRevision ?? revision, revision);
        return new PageImports(
            samples,
            heavy,
            this.postedRevision,
            importedRevision,
            this.coreHandledRevision,
        );
    }

    /** The core handled an edit the page did not take, and left the document at `revision`. */
    coreHandled(revision: number): PageImports {
        return new PageImports(
            this.samples,
            this.heavy,
            this.postedRevision,
            this.importedRevision,
            Math.max(this.coreHandledRevision ?? revision, revision),
        );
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
     * imported the text the core left would sync over the edit the core
     * wrote or set the tab to, and the core keeps handling them.
     */
    get takesEdits(): boolean {
        return (
            this.coreHandledRevision === undefined ||
            (this.importedRevision ?? -Infinity) >= this.coreHandledRevision
        );
    }

    get caughtUp(): boolean {
        return (this.importedRevision ?? -Infinity) >= (this.postedRevision ?? Infinity);
    }
}
