import { lineAnchors } from "./lineAnchors";
import { type ChangedRun, changedApartIn } from "./oneValueText";
import { MASKED, sectionTextOn, type TextReading, textReading } from "./textReading";

/**
 * A three-way line merge of a document text: a local edit placed into the
 * changes that arrived meanwhile, or a conflict. Ported from Miragon/design-iq
 * at 6c0882d, packages/live-client/src/text-diff.ts (`mergeLines`,
 * `lineChanges`, `diffHunks` and their helpers; MIT License, Copyright (c)
 * 2026 Miragon GmbH). `slideDown`, `sameStartClash` and the `anchored`
 * alignment are this repository's own rules, not part of the port.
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
    /** Where `lines` start in the text the hunk changes to. */
    readonly toStart: number;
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
    /**
     * With `sameOnce`, a deletion both made alike clashes where another change
     * puts back what a line it deleted names alone (`lineIdentities`): an id
     * as markup, or a section's text. A side that moved an element or a
     * comment reads as its deletion and an insertion elsewhere; where the
     * other side deleted it, the deletion goes in once and the insertion keeps
     * it, and where the other side moved it too, both insertions go in.
     */
    readonly putBackClash?: boolean;
    /** How each side's diff from the base pairs its lines; `myers`, designIQ's, unless set. */
    readonly alignment?: LineAlignment;
    /**
     * The first and last line of each text in the base's lines as read
     * (`TextReading.read`), without their breaks, that is one value though it
     * runs over lines: where each side made a change inside one that the
     * other's changes do not hold (`changedApartIn`), the merge clashes.
     */
    readonly oneValueTexts?: (
        baseLines: readonly string[],
    ) => readonly (readonly [number, number])[];
}

/**
 * `myers`: one diff over the whole text. `anchored`: the lines that carry an
 * id as markup (`TextReading.idsOn`) and stand once in both texts are paired
 * first ({@link lineAnchors}), and Myers diffs only the lines between them,
 * so a block that moved past a near-identical one is read as moved rather
 * than as that one changed. An element's id line names it alone, so
 * near-identical elements are told apart by it where their other lines
 * repeat each other.
 */
type LineAlignment = "myers" | "anchored";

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

// `linesOf` leads its first line with the line break of a text that starts with one.
const leadingBreaks = (text: string): number => (/^\r?\n/.test(text) ? 1 : 0);

/** Whether each line of `linesOf(text)` carries an id as markup, in the reading of `text`. */
function idLinesOf(text: string, reading: TextReading): (line: number) => boolean {
    const lead = leadingBreaks(text);
    return (line) => reading.carriesId(line + lead);
}

/**
 * What names each line of `linesOf(text)` alone: the ids it carries as
 * markup and the text of the sections on it, which has no id but is written
 * by hand.
 */
function lineIdentities(text: string, reading: TextReading): (line: number) => readonly string[] {
    const lead = leadingBreaks(text);
    return (line) => {
        const section = sectionTextOn(reading, line + lead);
        const ids = reading.idsOn(line + lead);
        return section ? [...ids, `${MASKED}${section}`] : ids;
    };
}

/** The id of each line, one id for equal lines. */
function lineIds(): (lines: readonly string[]) => number[] {
    const ids = new Map<string, number>();
    return (text) =>
        text.map((line) => {
            let id = ids.get(line);
            if (id === undefined) {
                id = ids.size;
                ids.set(line, id);
            }
            return id;
        });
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
                toStart: head + lastB + 1,
            });
        }
        lastA = atA;
        lastB = atB;
    }
    return hunks;
}

const editsOf = (hunks: readonly LineHunk[]): number =>
    hunks.reduce((sum, hunk) => sum + hunk.end - hunk.start + hunk.lines.length, 0);

function sameRun(
    from: readonly number[],
    fromStart: number,
    fromEnd: number,
    to: readonly number[],
    toStart: number,
    toEnd: number,
): boolean {
    if (fromEnd - fromStart !== toEnd - toStart) return false;
    for (let offset = 0; fromStart + offset < fromEnd; offset++) {
        if (from[fromStart + offset] !== to[toStart + offset]) return false;
    }
    return true;
}

/** Myers between the anchors, on one bound of line edits for all the gaps. */
function anchoredLineHunks(
    from: readonly number[],
    to: readonly number[],
    toLines: readonly string[],
    isAnchor: (fromIndex: number, toIndex: number) => boolean,
): LineHunk[] | undefined {
    const hunks: LineHunk[] = [];
    let fromStart = 0;
    let toStart = 0;
    let budget = MAX_LINE_EDITS;
    for (const [fromEnd, toEnd] of [
        ...lineAnchors(from, to, isAnchor),
        [from.length, to.length] as const,
    ]) {
        if (sameRun(from, fromStart, fromEnd, to, toStart, toEnd)) {
            fromStart = fromEnd + 1;
            toStart = toEnd + 1;
            continue;
        }
        const gap = myersLineHunks(
            from.slice(fromStart, fromEnd),
            to.slice(toStart, toEnd),
            toLines.slice(toStart, toEnd),
            budget,
        );
        if (!gap) return undefined;
        budget -= editsOf(gap);
        for (const hunk of gap) {
            hunks.push({
                ...hunk,
                start: hunk.start + fromStart,
                end: hunk.end + fromStart,
                toStart: hunk.toStart + toStart,
            });
        }
        fromStart = fromEnd + 1;
        toStart = toEnd + 1;
    }
    return hunks;
}

function lineHunks(
    from: readonly number[],
    to: readonly number[],
    toLines: readonly string[],
    alignment: LineAlignment,
    isAnchor: (fromIndex: number, toIndex: number) => boolean,
): LineHunk[] | undefined {
    return alignment === "anchored"
        ? anchoredLineHunks(from, to, toLines, isAnchor)
        : myersLineHunks(from, to, toLines);
}

/** Each changed run of lines from `prev` to `next`; undefined past the diff's bound. */
export function lineChanges(prev: string, next: string): LineChange[] | undefined {
    const before = prev.split(/\r?\n/);
    const after = next.split(/\r?\n/);
    const idsOf = lineIds();
    const hunks = myersLineHunks(idsOf(before), idsOf(after), after);
    return hunks?.map((hunk) => ({
        line: hunk.start + 1,
        removed: before.slice(hunk.start, hunk.end),
        added: [...hunk.lines],
    }));
}

/**
 * Each changed run of lines from `prev` to `next`, split at their line
 * breaks, paired as the `anchored` alignment pairs them; undefined past the
 * diff's bound.
 */
export function anchoredLineRuns(prev: string, next: string): ChangedRun[] | undefined {
    const before = textReading(prev);
    const after = textReading(next);
    const idsOf = lineIds();
    return anchoredLineHunks(
        idsOf(before.lines),
        idsOf(after.lines),
        after.lines,
        (fromIndex, toIndex) => before.carriesId(fromIndex) && after.carriesId(toIndex),
    );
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
            return { ...hunk, start: hunk.start + slid, end: hunk.end + slid };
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
        // The turned lines are the ones the side holds `slid` lines further on.
        return {
            start: at,
            end: at,
            lines: [...hunk.lines.slice(turn), ...hunk.lines.slice(0, turn)],
            toStart: hunk.toStart + slid,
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

/** What names the lines of `hunks` alone in the text they change to. */
function insertedIdentities(
    hunks: readonly LineHunk[],
    idsAt: (line: number) => readonly string[],
): string[] {
    return hunks.flatMap((hunk) =>
        hunk.lines.flatMap((_line, offset) => idsAt(hunk.toStart + offset)),
    );
}

/** Whether `inserted` holds what names a line alone that one of `once` deleted. */
function putsBackWhatOnceDeleted(
    once: readonly LineHunk[],
    inserted: ReadonlySet<string>,
    baseIdsAt: (line: number) => readonly string[],
): boolean {
    return once.some((hunk) => {
        for (let line = hunk.start; line < hunk.end; line++) {
            if (baseIdsAt(line).some((id) => inserted.has(id))) return true;
        }
        return false;
    });
}

/** The three texts' readings a line merge reads ids or texts in, by their part. */
interface MergeReadings {
    readonly base: TextReading;
    readonly current: TextReading;
    readonly next: TextReading;
}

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
    readings: MergeReadings | undefined,
): LineMergeOutcome {
    const idsOf = lineIds();
    const currentLines = linesOf(current);
    const nextLines = linesOf(next);
    const baseLines = linesOf(base);
    const baseIds = idsOf(baseLines);
    const { alignment = "myers" } = options;
    const idLines = readings && {
        base: idLinesOf(base, readings.base),
        current: idLinesOf(current, readings.current),
        next: idLinesOf(next, readings.next),
    };
    const hunksTo = (lines: readonly string[], carriesId?: (line: number) => boolean) =>
        lineHunks(
            baseIds,
            idsOf(lines),
            lines,
            alignment,
            (fromIndex, toIndex) => idLines!.base(fromIndex) && carriesId!(toIndex),
        );
    const arrivedAsFound = hunksTo(currentLines, idLines?.current);
    const localAsFound = hunksTo(nextLines, idLines?.next);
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
    const once = options.sameOnce
        ? local.filter((hunk) => arrived.some((other) => alreadyIn(hunk, other)))
        : [];
    if (options.putBackClash && once.length > 0 && readings) {
        const inserted = new Set([
            ...insertedIdentities(
                local.filter((hunk) => !once.includes(hunk)),
                lineIdentities(next, readings.next),
            ),
            ...insertedIdentities(
                arrived.filter((other) => !once.some((hunk) => alreadyIn(hunk, other))),
                lineIdentities(current, readings.current),
            ),
        ]);
        if (putsBackWhatOnceDeleted(once, inserted, lineIdentities(base, readings.base))) {
            return SAME_LINES;
        }
    }
    for (const localHunk of local) {
        if (once.includes(localHunk)) continue;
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
    if (
        options.oneValueTexts &&
        readings &&
        changedApartIn(
            oneValueTextsOf(base, readings.base, options.oneValueTexts),
            local,
            arrived,
            alreadyIn,
        )
    ) {
        return SAME_LINES;
    }
    return { kind: "merged", hunks: hunks.reverse() };
}

/** The texts `oneValueTexts` finds in the base's lines as read, by their place in `linesOf(base)`. */
function oneValueTextsOf(
    base: string,
    reading: TextReading,
    oneValueTexts: NonNullable<MergeLinesOptions["oneValueTexts"]>,
): readonly (readonly [number, number])[] {
    const lead = leadingBreaks(base);
    const lines = reading.read.slice(lead, lead + linesOf(base).length);
    return oneValueTexts(lines.map((line) => line.replace(/\r$/, "")));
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
    const readsLines =
        options.alignment === "anchored" || options.putBackClash || options.oneValueTexts;
    const readings = readsLines
        ? { base: textReading(base), current: textReading(current), next: textReading(next) }
        : undefined;
    // Its readers would read such a text otherwise than the parser.
    const unreadable = readings && Object.values(readings).some((reading) => reading.unreadable);
    if (unreadable && current !== next) return SAME_LINES;
    const body = mergeLines(
        withoutClosingLineBreaks(base),
        withoutClosingLineBreaks(current),
        withoutClosingLineBreaks(next),
        options,
        readings,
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
