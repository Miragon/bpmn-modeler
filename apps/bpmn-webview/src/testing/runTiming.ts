/** What a timed run measured, and when its latencies say something about the product. */

export interface Spread {
    readonly count: number;
    readonly mean: number;
    readonly p50: number;
    readonly p90: number;
    readonly min: number;
    readonly max: number;
}

/** `undefined` for no values. */
export function spreadOf(values: readonly number[]): Spread | undefined {
    if (values.length === 0) return undefined;
    const sorted = [...values].sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
    const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
    return {
        count: sorted.length,
        mean: Math.round(mean),
        p50: Math.round(at(0.5)),
        p90: Math.round(at(0.9)),
        min: Math.round(sorted[0]),
        max: Math.round(sorted[sorted.length - 1]),
    };
}

/** How late a run may play one edit in ten before its latencies are its own lag. */
export const LOOP_DELAY_LIMIT_MS = 500;

export type Measured = Spread | "not measurable";

/**
 * A latency of a run whose edits were played `loopDelay` later than planned.
 * The page, the emulated host and the peers share one thread, so where that
 * thread cannot keep the schedule a latency measures the simulation.
 */
export function measuredUnder(
    loopDelay: Spread | undefined,
    latency: Spread | undefined,
): Measured | undefined {
    if (latency === undefined) return undefined;
    return (loopDelay?.p90 ?? 0) > LOOP_DELAY_LIMIT_MS ? "not measurable" : latency;
}

/** The peers' writes that reached the document between the text a page write was made on and the write itself. */
export function crossedBy<Peer extends { readonly revision: number; readonly at: number }>(
    write: { readonly documentRevision: number | undefined; readonly at: number },
    peers: readonly Peer[],
): Peer[] {
    return peers.filter(
        (peer) => peer.revision > (write.documentRevision ?? 0) && peer.at <= write.at,
    );
}
