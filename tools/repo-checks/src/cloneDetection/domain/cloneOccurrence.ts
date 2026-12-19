import { compareText } from "../../fitness/domain/finding";

export interface CloneOccurrence {
    /** POSIX path relative to the repo root. */
    readonly path: string;
    readonly line: number;
    readonly name: string;
}

export function compareOccurrences(left: CloneOccurrence, right: CloneOccurrence): number {
    return compareText(left.path, right.path) || left.line - right.line;
}

/** Each group's occurrences in path and line order, and the groups in the order of their first ones. */
export function inReportOrder<Group extends { readonly occurrences: readonly CloneOccurrence[] }>(
    groups: readonly Group[],
): Group[] {
    return groups
        .map((group) => ({
            ...group,
            occurrences: [...group.occurrences].sort(compareOccurrences),
        }))
        .sort((left, right) => compareOccurrences(left.occurrences[0], right.occurrences[0]));
}

export function groupedBy<Item>(
    items: readonly Item[],
    keyOf: (item: Item) => string,
): Map<string, Item[]> {
    const groups = new Map<string, Item[]>();
    for (const item of items) {
        const key = keyOf(item);
        const group = groups.get(key);
        if (group === undefined) {
            groups.set(key, [item]);
        } else {
            group.push(item);
        }
    }
    return groups;
}
