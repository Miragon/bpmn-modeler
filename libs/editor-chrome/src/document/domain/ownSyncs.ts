/** What importing a text does to the page's own edits; `unknown` where the host names no settled sync. */
export type OwnEditsEffect = "takesOff" | "bringsBack" | "none" | "unknown";

interface UnsettledSync {
    readonly n: number;
    /** Whether the canvas still shows its edit: no import came since the export. */
    readonly shown: boolean;
}

/**
 * Which of the page's syncs the canvas shows and which a host text accounts
 * for. Each post names the last sync the host was done with when it read the
 * text, whatever became of it.
 */
export class OwnSyncs {
    private newest = 0;
    /** The syncs no text the page took accounts for. */
    private unsettled: readonly UnsettledSync[] = [];
    private returnAwaited = false;

    /** @param pageLoad Tells this page load's syncs from those an earlier one left in the host's queue. */
    constructor(private readonly pageLoad: string) {}

    /** The id of the sync posted now; `overtaken` when an import ended since its export began. */
    sent({ overtaken = false } = {}): string {
        this.unsettled = [...this.unsettled, { n: ++this.newest, shown: !overtaken }];
        if (overtaken) this.returnAwaited = true;
        return `${this.pageLoad}:${this.newest}`;
    }

    /** One text may bring an edit back per loss, so a stream of unreadable texts does not import each at once. */
    importStarted(): void {
        this.returnAwaited = false;
    }

    imported(settledSync: string | null | undefined): void {
        this.unsettled =
            settledSync === undefined
                ? []
                : this.after(settledSync).map((sync) => ({ ...sync, shown: false }));
        this.returnAwaited = this.unsettled.length > 0;
    }

    /** The host is done with a sync and no text waits, so its edit does not come back. */
    answered(settledSync: string | null): void {
        this.unsettled = this.after(settledSync);
        this.returnAwaited &&= this.unsettled.length > 0;
    }

    areTakenOffBy(settledSync: string | null): boolean {
        return this.after(settledSync).some(({ shown }) => shown);
    }

    /** Needs a text that accounts for every sync: an earlier one takes a later edit off again. */
    areBroughtBackBy(settledSync: string | null): boolean {
        return this.returnAwaited && this.after(settledSync).length === 0;
    }

    /** The number of the last sync `settledSync` covers; 0 for none of this page load's. */
    numberOf(settledSync: string | null): number {
        const [pageLoad, n] = settledSync?.split(":") ?? [];
        return pageLoad === this.pageLoad ? Number(n) : 0;
    }

    private after(settledSync: string | null): readonly UnsettledSync[] {
        const settled = this.numberOf(settledSync);
        return this.unsettled.filter((sync) => sync.n > settled);
    }
}
