/**
 * designIQ's three-way text merges, to try them offline on the edits our
 * editor loses when a live-sync peer's write crosses a local edit. Ported
 * from Miragon/design-iq at 6c0882d (MIT License, Copyright (c) 2026 Miragon
 * GmbH): packages/live-client/src/text-diff.ts (`mergeLines`, `mergeTexts`,
 * `lineChanges` and their helpers) and packages/live-client/src/model-sync.ts
 * (`mergedEdit`, how its web canvas merges a local edit into remote ones).
 */

/** `deleteCount` characters at `at` replaced by `insert`. */
export interface Hunk {
    readonly at: number;
    readonly deleteCount: number;
    readonly insert: string;
}

/** One changed run of lines, `line` counted from 1 in the first text. */
export interface LineChange {
    readonly line: number;
    readonly removed: string[];
    readonly added: string[];
}

interface LineHunk {
    readonly start: number;
    readonly end: number;
    readonly lines: readonly string[];
}

interface MergeLinesOptions {
    /** A change both made alike goes in once instead of conflicting. */
    readonly sameOnce?: boolean;
    /** An insertion at the edge of a change the other made conflicts, as in git. */
    readonly edgesClash?: boolean;
}

// design-iq's bound: a larger diff gives up rather than stall the canvas.
const MAX_LINE_EDITS = 1000;

function closingBreaksAt(text: string): number {
    let end = text.length;
    while (end > 0 && (text[end - 1] === "\n" || text[end - 1] === "\r")) end--;
    return end;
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

/** `text` with hunks applied in the order the merges return them. */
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

function lineIds(): (lines: readonly string[]) => number[] {
    const ids = new Map<string, number>();
    return (lines) =>
        lines.map((line) => {
            let id = ids.get(line);
            if (id === undefined) {
                id = ids.size;
                ids.set(line, id);
            }
            return id;
        });
}

/** Myers' O(ND) line diff after trimming the common ends; undefined past MAX_LINE_EDITS. */
function lineHunks(
    from: readonly number[],
    to: readonly number[],
    toLines: readonly string[],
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
    const limit = Math.min(a.length + b.length, MAX_LINE_EDITS);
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

/** Each changed run of lines from `prev` to `next`; undefined past the diff's bound. */
export function lineChanges(prev: string, next: string): LineChange[] | undefined {
    const before = prev.split(/\r?\n/);
    const after = next.split(/\r?\n/);
    const idsOf = lineIds();
    const hunks = lineHunks(idsOf(before), idsOf(after), after);
    return hunks?.map((hunk) => ({
        line: hunk.start + 1,
        removed: before.slice(hunk.start, hunk.end),
        added: [...hunk.lines],
    }));
}

/**
 * The changes `base` → `next` (the local edit) placed into `current` (`base`
 * with the changes that arrived meanwhile), as hunks against `current`, last
 * first; undefined for a change of the same lines, or of the first line by
 * both. The local edit merges whole or not at all. The texts come without
 * their closing line breaks.
 */
export function mergeLines(
    base: string,
    current: string,
    next: string,
    options: MergeLinesOptions = {},
): Hunk[] | undefined {
    const idsOf = lineIds();
    const currentLines = linesOf(current);
    const nextLines = linesOf(next);
    const baseIds = idsOf(linesOf(base));
    const arrived = lineHunks(baseIds, idsOf(currentLines), currentLines);
    const local = lineHunks(baseIds, idsOf(nextLines), nextLines);
    if (!arrived || !local) return undefined;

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
    const atEdge = (insert: LineHunk, change: LineHunk): boolean =>
        insert.start === insert.end &&
        change.end > change.start &&
        (insert.start === change.start || insert.start === change.end);
    for (const hunk of local) {
        if (options.sameOnce && arrived.some((other) => same(hunk, other))) continue;
        if (arrived.some((other) => clash(hunk, other))) return undefined;
        if (
            options.edgesClash &&
            arrived.some((other) => atEdge(hunk, other) || atEdge(other, hunk))
        ) {
            return undefined;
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
    return hunks.reverse();
}

/** design-iq's Live Host merge of a save into the current document (content.ts): strict. */
export function mergeTexts(base: string, current: string, next: string): Hunk[] | undefined {
    const baseBody = closingBreaksAt(base);
    const currentBody = closingBreaksAt(current);
    const nextBody = closingBreaksAt(next);
    const body = mergeLines(
        base.slice(0, baseBody),
        current.slice(0, currentBody),
        next.slice(0, nextBody),
        { sameOnce: true, edgesClash: true },
    );
    if (body === undefined) return undefined;
    return [...closingHunks(base, current, next), ...body];
}

/**
 * design-iq's web canvas merge of a local edit into remote ones
 * (model-sync.ts `mergedEdit`): line by line, and where both changed the
 * same lines the one changed region located by its context.
 */
export function mergedEdit(base: string, current: string, next: string): Hunk[] | undefined {
    const baseBody = closingBreaksAt(base);
    const currentBody = closingBreaksAt(current);
    const nextBody = closingBreaksAt(next);
    const body =
        mergeLines(
            base.slice(0, baseBody),
            current.slice(0, currentBody),
            next.slice(0, nextBody),
        ) ??
        locateLocalEdit(
            base.slice(0, baseBody),
            current.slice(0, currentBody),
            next.slice(0, nextBody),
        );
    return body && [...closingHunks(base, current, next), ...body];
}

/** Line merge only: `mergedEdit` without its located-region fallback. */
export function mergedLineEdit(base: string, current: string, next: string): Hunk[] | undefined {
    const baseBody = closingBreaksAt(base);
    const currentBody = closingBreaksAt(current);
    const nextBody = closingBreaksAt(next);
    const body = mergeLines(
        base.slice(0, baseBody),
        current.slice(0, currentBody),
        next.slice(0, nextBody),
    );
    return body && [...closingHunks(base, current, next), ...body];
}

// The closing line breaks follow `next` only where `current` left them as `base` had them.
function closingHunks(base: string, current: string, next: string): Hunk[] {
    const baseBody = closingBreaksAt(base);
    const currentBody = closingBreaksAt(current);
    if (base.slice(baseBody) !== current.slice(currentBody)) return [];
    return diffHunks(base.slice(baseBody), next.slice(closingBreaksAt(next))).map((hunk) => ({
        ...hunk,
        at: currentBody + hunk.at,
    }));
}

function locateLocalEdit(base: string, current: string, next: string): Hunk[] | undefined {
    const { start, endPrev, endNext } = diffRegion(base, next);
    const deleted = base.slice(start, endPrev);
    const inserted = next.slice(start, endNext);
    if (!deleted && !inserted) return [];
    for (const width of [64, 32, 16, 8]) {
        const before = base.slice(Math.max(0, start - width), start);
        const after = base.slice(endPrev, endPrev + width);
        const at = placeOf(before + deleted + after, current, start === 0, endPrev === base.length);
        if (at < 0) continue;
        return [{ at: at + before.length, deleteCount: deleted.length, insert: inserted }];
    }
    return mergeLines(base, current, next);
}

// -1 where absent or ambiguous; a needle without context on one side must stand at that end.
function placeOf(needle: string, text: string, atStart: boolean, atEnd: boolean): number {
    if (atStart || atEnd) {
        const at = atStart ? 0 : text.length - needle.length;
        const fits =
            at >= 0 &&
            text.startsWith(needle, at) &&
            (!atStart || !atEnd || text.length === needle.length);
        return fits ? at : -1;
    }
    const at = text.indexOf(needle);
    return at >= 0 && text.indexOf(needle, at + 1) < 0 ? at : -1;
}
