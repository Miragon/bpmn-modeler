/** Base lines `start` up to `end` that a side replaced with `lines`. */
export interface ChangedRun {
    readonly start: number;
    readonly end: number;
    readonly lines: readonly string[];
}

export function changedApartIn(
    _texts: readonly (readonly [number, number])[],
    _ours: readonly ChangedRun[],
    _theirs: readonly ChangedRun[],
    _alike: (ours: ChangedRun, theirs: ChangedRun) => boolean,
): boolean {
    return false;
}
