/** A page whose recent imports take longer than this, by their median, is heavy. */
export const PARK_ABOVE_MS = 1_000;
/** A heavy page is light again once that median falls below this. */
export const LIGHT_BELOW_MS = 750;
/** How many of a page's latest imports the median reads. */
export const IMPORT_SAMPLES = 5;

export class PageImports {
    static none(): PageImports {
        return new PageImports();
    }

    posted(_revision: number): PageImports {
        return this;
    }

    imported(_revision: number, _importMs: number): PageImports {
        return this;
    }

    booted(): PageImports {
        return this;
    }

    get heavy(): boolean {
        return false;
    }

    get caughtUp(): boolean {
        return false;
    }
}
