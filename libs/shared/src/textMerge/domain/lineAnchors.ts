/** A line of one text paired with the same line of another, as their indices. */
export type LineAnchor = readonly [fromIndex: number, toIndex: number];

const ID_ATTRIBUTE = /\sid=(?:"[^"]*"|'[^']*')/;

/** Each line's index where it stands once in `lines`. */
function linesOnce(lines: readonly string[]): Map<string, number> {
    const at = new Map<string, number>();
    const repeated = new Set<string>();
    lines.forEach((line, index) => {
        if (at.has(line)) repeated.add(line);
        at.set(line, index);
    });
    for (const line of repeated) at.delete(line);
    return at;
}

/** The longest run of `pairs`, sorted by their first index, whose second index rises too. */
function longestRising(pairs: readonly LineAnchor[]): LineAnchor[] {
    const tails: number[] = [];
    const previous: number[] = [];
    pairs.forEach(([, toIndex], index) => {
        let low = 0;
        let high = tails.length;
        while (low < high) {
            const middle = (low + high) >> 1;
            if (pairs[tails[middle]][1] < toIndex) low = middle + 1;
            else high = middle;
        }
        previous[index] = low > 0 ? tails[low - 1] : -1;
        tails[low] = index;
    });
    const rising: LineAnchor[] = [];
    for (let index = tails[tails.length - 1] ?? -1; index >= 0; index = previous[index]) {
        rising.push(pairs[index]);
    }
    return rising.reverse();
}

/**
 * The lines both texts hold once and that carry an id, paired as patience
 * diff pairs its unique lines: the longest run in an order both texts keep.
 * An element's id line names it alone, so near-identical elements are told
 * apart by it where their other lines repeat each other.
 */
export function idLineAnchors(from: readonly string[], to: readonly string[]): LineAnchor[] {
    const onceInTo = linesOnce(to);
    const pairs: LineAnchor[] = [];
    for (const [line, fromIndex] of linesOnce(from)) {
        const toIndex = onceInTo.get(line);
        if (toIndex !== undefined && ID_ATTRIBUTE.test(line)) pairs.push([fromIndex, toIndex]);
    }
    pairs.sort((left, right) => left[0] - right[0]);
    return longestRising(pairs);
}
