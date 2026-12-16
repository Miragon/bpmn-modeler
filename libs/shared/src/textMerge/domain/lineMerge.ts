/**
 * A three-way line merge of a document text: a local edit placed into the
 * changes that arrived meanwhile, or a conflict. Ported from Miragon/design-iq
 * at 6c0882d, packages/live-client/src/text-diff.ts (`mergeLines`,
 * `lineChanges`, `diffHunks` and their helpers; MIT License, Copyright (c)
 * 2026 Miragon GmbH). `slideDown` and `sameStartClash` are this repository's
 * own rules, not part of the port.
 */

/** `deleteCount` characters at `at` replaced by `insert`. */
export interface Hunk {
    readonly at: number;
    readonly deleteCount: number;
    readonly insert: string;
}

/** One changed run of lines, `line` counted from 1 in the first text. */
interface LineChange {
    readonly line: number;
    readonly removed: string[];
    readonly added: string[];
}

interface LineHunk {
    readonly start: number;
    readonly end: number;
    readonly lines: readonly string[];
}

export interface MergeLinesOptions {
    /** A change both made alike goes in once instead of conflicting. */
    readonly sameOnce?: boolean;
    /** An insertion at the edge of a change the other made conflicts, as in git. */
    readonly edgesClash?: boolean;
    /**
     * A pure insertion or deletion slides down past the lines it repeats, as
     * git slides a diff, so a block appended after or deleted behind an older
     * block with the same closing line is placed at the end of a text as in
     * the middle: after that line, not before it.
     */
    readonly slideDown?: boolean;
    /**
     * Two insertions at one point clash where their first lines are equal;
     * with `sameOnce`, one that starts the other's goes in once and of one
     * that starts with the other's only the rest. Slides as `slideDown` does,
     * as two blocks appended after one closing line would otherwise start alike.
     */
    readonly sameStartClash?: boolean;
    /** How the diffs align the texts; `myers` unless set. */
    readonly alignment?: LineAlignment;
}

/**
 * Spike #3037 E1. `myers`: designIQ's diff. `anchored`: lines carrying an
 * `id="…"` that occur once in each text are paired first, in an order both
 * texts keep, and Myers diffs the gaps between them, so a block that moved
 * past its twins is read as moved rather than as its twins changed.
 */
export type LineAlignment = "myers" | "anchored";

// designIQ's bound: a larger diff gives up rather than stall the caller.
export const MAX_LINE_EDITS = 1000;

function closingBreaksAt(text: string): number {
    let end = text.length;
    while (end > 0 && (text[end - 1] === "\n" || text[end - 1] === "\r")) end--;
    return end;
}

/** `text` without the closing line breaks the merge sets apart from the lines. */
export function withoutClosingLineBreaks(text: string): string {
    return text.slice(0, closingBreaksAt(text));
}

function diffRegion(
    prev: string,
    next: string,
): { start: number; endPrev: number; endNext: number } {
    let start = 0;
    const minLength = Math.min(prev.length, next.length);
    while (start < minLength && prev[start] === next[start]) start++;
    let endPrev = prev.length;
    let endNext = next.length;
    while (endPrev > start && endNext > start && prev[endPrev - 1] === next[endNext - 1]) {
        endPrev--;
        endNext--;
    }
    return { start, endPrev, endNext };
}

/** The changed middle, and apart from it a change of the closing line breaks; last first. */
export function diffHunks(prev: string, next: string): Hunk[] {
    const prevBody = closingBreaksAt(prev);
    const nextBody = closingBreaksAt(next);
    const prevClosing = prev.slice(prevBody);
    const nextClosing = next.slice(nextBody);
    const hunks: Hunk[] = [];
    const push = (at: number, deleteCount: number, insert: string): void => {
        if (deleteCount > 0 || insert !== "") hunks.push({ at, deleteCount, insert });
    };
    if (prevClosing === nextClosing) {
        const { start, endPrev, endNext } = diffRegion(prev, next);
        push(start, endPrev - start, next.slice(start, endNext));
        return hunks;
    }
    const closing = diffRegion(prevClosing, nextClosing);
    push(
        prevBody + closing.start,
        closing.endPrev - closing.start,
        nextClosing.slice(closing.start, closing.endNext),
    );
    const { start, endPrev, endNext } = diffRegion(
        prev.slice(0, prevBody),
        next.slice(0, nextBody),
    );
    push(start, endPrev - start, next.slice(start, endNext));
    return hunks;
}

/** `text` with hunks applied in the order the merge returns them. */
export function patchText(text: string, hunks: readonly Hunk[]): string {
    let patched = text;
    for (const { at, deleteCount, insert } of hunks) {
        patched = patched.slice(0, at) + insert + patched.slice(at + deleteCount);
    }
    return patched;
}

// Each line led by the line break before it, so a line appended after the last is an insertion.
function linesOf(text: string): string[] {
    const lines: string[] = [];
    let from = 0;
    for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) {
        const lineBreak = text[at - 1] === "\r" ? at - 1 : at;
        if (lineBreak === 0) continue;
        lines.push(text.slice(from, lineBreak));
        from = lineBreak;
    }
    if (from < text.length) lines.push(text.slice(from));
    return lines;
}

interface LineIds {
    (lines: readonly string[]): number[];
    /** The line an id stands for. */
    readonly lineOf: (id: number) => string;
}

function lineIds(): LineIds {
    const ids = new Map<string, number>();
    const lines: string[] = [];
    const idsOf = (text: readonly string[]) =>
        text.map((line) => {
            let id = ids.get(line);
            if (id === undefined) {
                id = ids.size;
                ids.set(line, id);
                lines.push(line);
            }
            return id;
        });
    return Object.assign(idsOf, { lineOf: (id: number) => lines[id] });
}

/** Myers' O(ND) line diff after trimming the common ends; undefined past `maxEdits`. */
function myersLineHunks(
    from: readonly number[],
    to: readonly number[],
    toLines: readonly string[],
    maxEdits = MAX_LINE_EDITS,
): LineHunk[] | undefined {
    let head = 0;
    while (head < from.length && head < to.length && from[head] === to[head]) head++;
    let tail = 0;
    while (
        tail < from.length - head &&
        tail < to.length - head &&
        from[from.length - 1 - tail] === to[to.length - 1 - tail]
    ) {
        tail++;
    }
    const a = from.slice(head, from.length - tail);
    const b = to.slice(head, to.length - tail);
    const limit = Math.min(a.length + b.length, maxEdits);
    const furthestXOnDiagonal = new Int32Array(2 * limit + 3).fill(-1);
    const center = limit + 1;
    furthestXOnDiagonal[center + 1] = 0;
    // A round overwrites the diagonals it reads; the backtrack needs them as that round found them.
    const diagonalsBeforeRound: Int32Array[] = [];
    const predecessorOffset = (furthestX: (k: number) => number, k: number): 1 | -1 | 0 => {
        const insertingFrom = furthestX(k + 1);
        const deletingFrom = furthestX(k - 1);
        const insertionFits = insertingFrom >= 0 && insertingFrom - k <= b.length;
        const deletionFits = deletingFrom >= 0 && deletingFrom + 1 <= a.length;
        if (insertionFits && (!deletionFits || insertingFrom >= deletingFrom + 1)) return 1;
        return deletionFits ? -1 : 0;
    };
    let edits = -1;
    for (let d = 0; d <= limit && edits < 0; d++) {
        diagonalsBeforeRound.push(furthestXOnDiagonal.slice(center - d - 1, center + d + 2));
        const furthestX = (k: number): number => furthestXOnDiagonal[center + k];
        for (let k = -d; k <= d; k += 2) {
            const offset = predecessorOffset(furthestX, k);
            if (offset === 0) {
                furthestXOnDiagonal[center + k] = -1;
                continue;
            }
            let x = offset === 1 ? furthestX(k + 1) : furthestX(k - 1) + 1;
            let y = x - k;
            while (x < a.length && y < b.length && a[x] === b[y]) {
                x++;
                y++;
            }
            furthestXOnDiagonal[center + k] = x;
            if (x === a.length && y === b.length) {
                edits = d;
                break;
            }
        }
    }
    if (edits < 0) return undefined;

    const sharedLines: Array<[number, number]> = [];
    let x = a.length;
    let y = b.length;
    for (let d = edits; d > 0; d--) {
        const round = diagonalsBeforeRound[d];
        const furthestX = (k: number): number => round[k + d + 1];
        const k = x - y;
        const offset = predecessorOffset(furthestX, k);
        const fromX = furthestX(k + offset);
        const fromY = fromX - (k + offset);
        const snakeStartX = offset === 1 ? fromX : fromX + 1;
        for (; x > snakeStartX; x--, y--) sharedLines.push([x - 1, y - 1]);
        x = fromX;
        y = fromY;
    }
    for (; x > 0; x--, y--) sharedLines.push([x - 1, y - 1]);
    sharedLines.reverse().push([a.length, b.length]);

    const hunks: LineHunk[] = [];
    let lastA = -1;
    let lastB = -1;
    for (const [atA, atB] of sharedLines) {
        if (atA > lastA + 1 || atB > lastB + 1) {
            hunks.push({
                start: head + lastA + 1,
                end: head + atA,
                lines: toLines.slice(head + lastB + 1, head + atB),
            });
        }
        lastA = atA;
        lastB = atB;
    }
    return hunks;
}

const ID_LINE = /\sid="[^"]*"/;

const editsOf = (hunks: readonly LineHunk[]): number =>
    hunks.reduce((sum, hunk) => sum + hunk.end - hunk.start + hunk.lines.length, 0);

/** Each line's index in `lines` where it is the only one of its kind there. */
function onlyOnce(lines: readonly number[]): Map<number, number> {
    const at = new Map<number, number>();
    const repeated = new Set<number>();
    lines.forEach((line, index) => {
        if (at.has(line)) repeated.add(line);
        at.set(line, index);
    });
    for (const line of repeated) at.delete(line);
    return at;
}

/** The longest run of pairs whose second indices rise too, the pairs in order of their first. */
function longestRising(pairs: ReadonlyArray<readonly [number, number]>): Array<readonly [number, number]> {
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
    const rising: Array<readonly [number, number]> = [];
    for (let index = tails[tails.length - 1] ?? -1; index >= 0; index = previous[index]) {
        rising.push(pairs[index]);
    }
    return rising.reverse();
}

/**
 * The anchored alignment: id lines once in each text paired, longest rising
 * run first, Myers in each gap; undefined past MAX_LINE_EDITS over all gaps.
 */
function anchoredLineHunks(
    from: readonly number[],
    to: readonly number[],
    toLines: readonly string[],
    isIdLine: (line: number) => boolean,
): LineHunk[] | undefined {
    const onceInTo = onlyOnce(to);
    const candidates: Array<readonly [number, number]> = [];
    for (const [line, fromIndex] of onlyOnce(from)) {
        const toIndex = onceInTo.get(line);
        if (toIndex !== undefined && isIdLine(line)) candidates.push([fromIndex, toIndex]);
    }
    candidates.sort((left, right) => left[0] - right[0]);
    const anchors = [...longestRising(candidates), [from.length, to.length] as const];
    const hunks: LineHunk[] = [];
    let fromStart = 0;
    let toStart = 0;
    let budget = MAX_LINE_EDITS;
    for (const [fromIndex, toIndex] of anchors) {
        if (fromIndex > fromStart || toIndex > toStart) {
            const gap = myersLineHunks(
                from.slice(fromStart, fromIndex),
                to.slice(toStart, toIndex),
                toLines.slice(toStart, toIndex),
                budget,
            );
            if (!gap) return undefined;
            budget -= editsOf(gap);
            for (const hunk of gap) {
                hunks.push({ ...hunk, start: hunk.start + fromStart, end: hunk.end + fromStart });
            }
        }
        fromStart = fromIndex + 1;
        toStart = toIndex + 1;
    }
    return hunks;
}

function lineHunks(
    from: readonly number[],
    to: readonly number[],
    toLines: readonly string[],
    alignment: LineAlignment,
    lineOf: (id: number) => string,
): LineHunk[] | undefined {
    if (alignment === "myers") return myersLineHunks(from, to, toLines);
    return anchoredLineHunks(from, to, toLines, (line) => ID_LINE.test(lineOf(line)));
}

/** Each changed run of lines from `prev` to `next`; undefined past the diff's bound. */
export function lineChanges(
    prev: string,
    next: string,
    alignment: LineAlignment = "myers",
): LineChange[] | undefined {
    const before = prev.split(/\r?\n/);
    const after = next.split(/\r?\n/);
    const idsOf = lineIds();
    const hunks = lineHunks(idsOf(before), idsOf(after), after, alignment, idsOf.lineOf);
    return hunks?.map((hunk) => ({
        line: hunk.start + 1,
        removed: before.slice(hunk.start, hunk.end),
        added: [...hunk.lines],
    }));
}

/**
 * Each pure insertion or deletion moved down past the lines of `from` it
 * repeats, up to the next hunk, as git slides a diff; a replacement stays.
 */
function slidDown(hunks: readonly LineHunk[], from: readonly string[]): LineHunk[] {
    return hunks.map((hunk, index) => {
        const nextStart = hunks[index + 1]?.start ?? from.length;
        if (hunk.lines.length === 0) {
            let slid = 0;
            while (
                hunk.end + slid < nextStart &&
                from[hunk.start + slid] === from[hunk.end + slid]
            ) {
                slid++;
            }
            return { start: hunk.start + slid, end: hunk.end + slid, lines: hunk.lines };
        }
        if (hunk.start !== hunk.end) return hunk;
        const { length } = hunk.lines;
        let slid = 0;
        while (
            hunk.start + slid < nextStart &&
            hunk.lines[slid % length] === from[hunk.start + slid]
        ) {
            slid++;
        }
        const turn = slid % length;
        const at = hunk.start + slid;
        return {
            start: at,
            end: at,
            lines: [...hunk.lines.slice(turn), ...hunk.lines.slice(0, turn)],
        };
    });
}

/** A line merge's hunks, or why it has none. */
export type LineMergeOutcome =
    | { readonly kind: "merged"; readonly hunks: Hunk[] }
    /** Both changed the same lines, or both the first line. */
    | { readonly kind: "sameLines" }
    /** A side changed more than the diff's bound of line edits. */
    | { readonly kind: "lineBound" };

const SAME_LINES: LineMergeOutcome = { kind: "sameLines" };

/**
 * designIQ's `mergeLines`, on texts without their closing line breaks: the
 * changes `base` → `next` placed into `current`, as hunks against `current`,
 * last first. The local edit merges whole or not at all.
 */
function mergeLines(
    base: string,
    current: string,
    next: string,
    options: MergeLinesOptions,
): LineMergeOutcome {
    const idsOf = lineIds();
    const currentLines = linesOf(current);
    const nextLines = linesOf(next);
    const baseLines = linesOf(base);
    const baseIds = idsOf(baseLines);
    const alignment = options.alignment ?? "myers";
    const arrivedAsFound = lineHunks(baseIds, idsOf(currentLines), currentLines, alignment, idsOf.lineOf);
    const localAsFound = lineHunks(baseIds, idsOf(nextLines), nextLines, alignment, idsOf.lineOf);
    if (!arrivedAsFound || !localAsFound) return { kind: "lineBound" };
    const placed = (hunks: LineHunk[]): LineHunk[] =>
        options.slideDown || options.sameStartClash ? slidDown(hunks, baseLines) : hunks;
    const arrived = placed(arrivedAsFound);
    const local = placed(localAsFound);

    const lineAt = [0];
    for (const line of currentLines) lineAt.push(lineAt[lineAt.length - 1] + line.length);
    const hunks: Hunk[] = [];
    let before = 0;
    let shift = 0;
    const clash = (hunk: LineHunk, other: LineHunk): boolean =>
        (hunk.start < other.end && other.start < hunk.end) ||
        (hunk.start === 0 && other.start === 0);
    const same = (hunk: LineHunk, other: LineHunk): boolean =>
        hunk.start === other.start &&
        hunk.end === other.end &&
        hunk.lines.length === other.lines.length &&
        hunk.lines.every((line, index) => line === other.lines[index]);
    const insertionsAtOnePoint = (hunk: LineHunk, other: LineHunk): boolean =>
        hunk.start === hunk.end && other.start === other.end && hunk.start === other.start;
    const startOf = (hunk: LineHunk, other: LineHunk): boolean =>
        insertionsAtOnePoint(hunk, other) &&
        hunk.lines.length <= other.lines.length &&
        hunk.lines.every((line, index) => line === other.lines[index]);
    const startsAlike = (hunk: LineHunk, other: LineHunk): boolean =>
        insertionsAtOnePoint(hunk, other) && hunk.lines[0] === other.lines[0];
    const alreadyIn = (hunk: LineHunk, other: LineHunk): boolean =>
        same(hunk, other) || (!!options.sameStartClash && startOf(hunk, other));
    const atEdge = (insert: LineHunk, change: LineHunk): boolean =>
        insert.start === insert.end &&
        change.end > change.start &&
        (insert.start === change.start || insert.start === change.end);
    const restAfterPeerStart = (hunk: LineHunk): LineHunk => {
        const started = arrived.find((other) => startOf(other, hunk));
        return started ? { ...hunk, lines: hunk.lines.slice(started.lines.length) } : hunk;
    };
    for (const localHunk of local) {
        if (options.sameOnce && arrived.some((other) => alreadyIn(localHunk, other))) continue;
        const hunk =
            options.sameOnce && options.sameStartClash ? restAfterPeerStart(localHunk) : localHunk;
        if (arrived.some((other) => clash(hunk, other))) return SAME_LINES;
        if (options.sameStartClash && arrived.some((other) => startsAlike(hunk, other))) {
            return SAME_LINES;
        }
        if (
            options.edgesClash &&
            arrived.some((other) => atEdge(hunk, other) || atEdge(other, hunk))
        ) {
            return SAME_LINES;
        }
        for (; before < arrived.length && arrived[before].end <= hunk.start; before++) {
            const other = arrived[before];
            shift += other.lines.length - (other.end - other.start);
        }
        const from = hunk.start + shift;
        const at = lineAt[from];
        hunks.push({
            at,
            deleteCount: lineAt[from + hunk.end - hunk.start] - at,
            insert: hunk.lines.join(""),
        });
    }
    return { kind: "merged", hunks: hunks.reverse() };
}

/** The closing line breaks follow `next` only where `current` left them as `base` had them. */
export function closingLineBreakHunks(base: string, current: string, next: string): Hunk[] {
    const baseBody = closingBreaksAt(base);
    const currentBody = closingBreaksAt(current);
    if (base.slice(baseBody) !== current.slice(currentBody)) return [];
    return diffHunks(base.slice(baseBody), next.slice(closingBreaksAt(next))).map((hunk) => ({
        ...hunk,
        at: currentBody + hunk.at,
    }));
}

/**
 * The local edit `base` → `next` merged line by line into `current`, `base`
 * with the changes that arrived meanwhile: hunks against `current` to apply
 * with {@link patchText}, or why it does not merge.
 */
export function lineMergeOf(
    base: string,
    current: string,
    next: string,
    options: MergeLinesOptions = {},
): LineMergeOutcome {
    const body = mergeLines(
        withoutClosingLineBreaks(base),
        withoutClosingLineBreaks(current),
        withoutClosingLineBreaks(next),
        options,
    );
    if (body.kind !== "merged") return body;
    return {
        kind: "merged",
        hunks: [...closingLineBreakHunks(base, current, next), ...body.hunks],
    };
}

/**
 * {@link lineMergeOf}'s hunks, or undefined for a conflict or a diff past
 * {@link MAX_LINE_EDITS} line edits on either side.
 */
export function mergeTextsByLine(
    base: string,
    current: string,
    next: string,
    options: MergeLinesOptions = {},
): Hunk[] | undefined {
    const outcome = lineMergeOf(base, current, next, options);
    return outcome.kind === "merged" ? outcome.hunks : undefined;
}
