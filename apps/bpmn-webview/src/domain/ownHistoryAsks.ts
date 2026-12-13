/**
 * The steps the page asked of the host's own-edit history that wait for an
 * answer. The host answers each ask once and in order, with the step's text or
 * with none, so an answer belongs to the oldest ask, also one that timed out:
 * its late answer must not end the hold of a newer ask still in flight.
 */
export class OwnHistoryAsks {
    private lastAsk = 0;
    private readonly waiting: { readonly ask: number; timedOut: boolean }[] = [];

    asked(): number {
        const ask = ++this.lastAsk;
        this.waiting.push({ ask, timedOut: false });
        return ask;
    }

    /** The ask an answer belongs to, now answered; `undefined` when none waits. */
    answered(): number | undefined {
        return this.waiting.shift()?.ask;
    }

    /** The ask's answer is still owed, but the page no longer waits for it. */
    timedOut(ask: number): void {
        const entry = this.waiting.find((waiting) => waiting.ask === ask);
        if (entry) entry.timedOut = true;
    }

    /** Whether an ask the page still waits for keeps the page's edits back. */
    holds(): boolean {
        return this.waiting.some((waiting) => !waiting.timedOut);
    }
}
