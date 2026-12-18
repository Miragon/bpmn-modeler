/** One value on each side of a three-way merge. */
export interface ThreeSides<T> {
    readonly base: T;
    readonly ours: T;
    readonly theirs: T;
}
