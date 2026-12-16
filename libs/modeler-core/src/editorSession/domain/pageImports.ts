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
 * long they take, and whether the page imported the last text it was sent.
 * Every BPMN page shares one renderer, so a heavy page's import freezes the
 * shown ones; a page that imported all it was sent holds no text or edit
 * that waits for an import.
 */
export class PageImports {
    private constructor(
        private readonly samples: readonly number[],
        readonly heavy: boolean,
        private readonly postedRevision: number | undefined,
        private readonly importedRevision: number | undefined,
    ) {}

    static none(): PageImports {
        return new PageImports([], false, undefined, undefined);
    }

    /** A render at `revision` reached the page. */
    posted(revision: number): PageImports {
        return new PageImports(this.samples, this.heavy, revision, this.importedRevision);
    }

    /** The page reported importing `revision` in `importMs`. */
    imported(revision: number, importMs: number): PageImports {
        const samples = [...this.samples, importMs].slice(-IMPORT_SAMPLES);
        const typical = median(samples);
        const heavy = this.heavy ? typical >= LIGHT_BELOW_MS : typical > PARK_ABOVE_MS;
        const importedRevision = Math.max(this.importedRevision ?? revision, revision);
        return new PageImports(samples, heavy, this.postedRevision, importedRevision);
    }

    /** A new page asked for its document: it holds nothing yet, and imports as slowly as the last. */
    booted(): PageImports {
        return new PageImports(this.samples, this.heavy, undefined, undefined);
    }

    get caughtUp(): boolean {
        return (
            this.postedRevision !== undefined &&
            this.importedRevision !== undefined &&
            this.importedRevision >= this.postedRevision
        );
    }
}
