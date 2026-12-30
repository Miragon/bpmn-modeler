// What the merges of crossing edits cost and why our page imported in full.

import type { TryVerdict } from "./tryClassification";

export interface MergeCostTally {
    /** Per merge: how long it held our host's thread. */
    mergeMs: number[];
    /** Merges that tried the edit in parts. */
    inParts: number;
    /** By how the merge ended. */
    outcomes: Record<string, number>;
    /** By reason. */
    fullImports: Record<string, number>;
}

export function emptyMergeCostTally(): MergeCostTally {
    return { mergeMs: [], inParts: 0, outcomes: {}, fullImports: {} };
}

export function addMergeCost(
    tally: MergeCostTally,
    { merges, fullImports }: Pick<TryVerdict, "merges" | "fullImports">,
): void {
    for (const { ms, unitsTried, outcome } of merges) {
        tally.mergeMs.push(ms);
        if (unitsTried > 0) tally.inParts += 1;
        tally.outcomes[outcome] = (tally.outcomes[outcome] ?? 0) + 1;
    }
    for (const reason of fullImports) {
        tally.fullImports[reason] = (tally.fullImports[reason] ?? 0) + 1;
    }
}
