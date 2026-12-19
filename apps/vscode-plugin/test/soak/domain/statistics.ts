/** The upper median; `null` of no values. */
export function median(values: readonly number[]): number | null {
    if (values.length === 0) return null;
    const sorted = [...values].sort((left, right) => left - right);
    return sorted[Math.floor(sorted.length / 2)];
}

/** The nearest-rank percentile: the smallest value at or above `fraction` of the values. */
export function nearestRankPercentile(values: readonly number[], fraction: number): number | null {
    if (values.length === 0) return null;
    const sorted = [...values].sort((left, right) => left - right);
    return sorted[Math.max(0, Math.ceil(fraction * sorted.length) - 1)];
}

/** A rank that falls on a try never shown within the wait: its time is above the timeout. */
type ShownRank = number | "aboveTimeout" | null;

export interface ShownTimeSummary {
    readonly shown: number;
    readonly notShown: number;
    readonly medianMs: ShownRank;
    readonly p95Ms: ShownRank;
}

/** `null` samples are tries whose change was never shown; they rank above every shown one, so none is dropped. */
export function shownTimeSummary(samples: readonly (number | null)[]): ShownTimeSummary {
    const ranked = samples.map((sample) => sample ?? Number.POSITIVE_INFINITY);
    const rank = (value: number | null): ShownRank =>
        value === null ? null : Number.isFinite(value) ? value : "aboveTimeout";
    const shown = samples.filter((sample) => sample !== null).length;
    return {
        shown,
        notShown: samples.length - shown,
        medianMs: rank(median(ranked)),
        p95Ms: rank(nearestRankPercentile(ranked, 0.95)),
    };
}
