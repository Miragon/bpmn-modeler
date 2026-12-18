/** Base lines `start` up to `end` that a side replaced with `lines`. */
export interface ChangedRun {
    readonly start: number;
    readonly end: number;
    readonly lines: readonly string[];
}

/**
 * Whether each side made a change inside one text that the other's changes
 * do not hold (`heldIn(run, other)`: `other` already makes `run`'s change): a
 * text that runs over lines (`textRanges`, its first and last base line) is
 * one value, a script or a condition, though the two changes touch different
 * lines. Where one side's changes hold the other's, nothing is made apart, and
 * that side's text stands.
 */
export function changedApartIn<Run extends ChangedRun>(
    texts: readonly (readonly [number, number])[],
    ours: readonly Run[],
    theirs: readonly Run[],
    heldIn: (run: Run, other: Run) => boolean,
): boolean {
    return texts.some(([first, last]) => {
        // An insertion at `first` lands before the text's element, one at `last` inside it.
        const inside = (run: Run) => run.start <= last && run.end > first;
        const ourRuns = ours.filter(inside);
        const theirRuns = theirs.filter(inside);
        return (
            ourRuns.some((run) => !theirRuns.some((other) => heldIn(run, other))) &&
            theirRuns.some((other) => !ourRuns.some((run) => heldIn(other, run)))
        );
    });
}
