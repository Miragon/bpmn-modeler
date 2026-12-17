import type { LabelsOffPlay } from "./labelBounds";

/**
 * Clean merges, those judged against the play, and how many of them had a
 * label off in each way. The nightly summary reads it from the result files
 * (`.github/scripts/crossing-sim-summary.d.mts`).
 */
export interface LabelTally {
    cleanMerges: number;
    judged: number;
    displaced: number;
    resized: number;
    unmatched: number;
    missing: number;
    far: number;
}

const OFF_KINDS = ["displaced", "resized", "unmatched", "missing"] as const;

export function emptyLabelTally(): LabelTally {
    return {
        cleanMerges: 0,
        judged: 0,
        displaced: 0,
        resized: 0,
        unmatched: 0,
        missing: 0,
        far: 0,
    };
}

/** `off` is `undefined` where the play failed; far labels need no play. */
export function tallyLabels(
    tally: LabelTally,
    off: LabelsOffPlay | undefined,
    far: readonly string[],
): void {
    tally.cleanMerges++;
    if (far.length > 0) tally.far++;
    if (!off) return;
    tally.judged++;
    for (const kind of OFF_KINDS) if (off[kind].length > 0) tally[kind]++;
}

/** A merge's labels as outcome words: `labels=ok`, `labels=off` or `labels=notJudged`, then the ids. */
export function labelWords(off: LabelsOffPlay | undefined, far: readonly string[]): string[] {
    const offWords = off
        ? OFF_KINDS.filter((kind) => off[kind].length > 0).map(
              (kind) => `${kind}=${off[kind].join(",")}`,
          )
        : [];
    const verdict = !off ? "notJudged" : offWords.length > 0 ? "off" : "ok";
    return [`labels=${verdict}`, ...offWords, ...(far.length > 0 ? [`far=${far.join(",")}`] : [])];
}
