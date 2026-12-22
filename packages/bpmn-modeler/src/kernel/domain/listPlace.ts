/*
 * A member's place in a list a command takes it out of, for the undo that
 * brings it back. bpmn-js appends it, which moves its lines and, for a sequence
 * flow, the turn its condition is evaluated in.
 */

/** Its neighbours stand for the place: other members may come and go before it comes back. */
export interface ListPlace<Member> {
    readonly before: Member | undefined;
    readonly after: Member | undefined;
    readonly index: number;
}

/** The place of `member` in `list`; `undefined` when the list lacks it. */
export function placeIn<Member>(
    list: readonly Member[],
    member: Member,
): ListPlace<Member> | undefined {
    const index = list.indexOf(member);
    return index < 0 ? undefined : { before: list[index - 1], after: list[index + 1], index };
}

/**
 * The index in `list`, which lacks the member, that gives it `place` back:
 * after the member it followed, else before the one it preceded, else its old
 * index as far as the list reaches.
 */
export function indexAt<Member>(list: readonly Member[], place: ListPlace<Member>): number {
    if (place.before === undefined) return 0;
    const before = list.indexOf(place.before);
    if (before >= 0) return before + 1;
    const after = list.indexOf(place.after as Member);
    return after >= 0 ? after : Math.min(place.index, list.length);
}
