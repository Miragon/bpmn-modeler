import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

import { textRanges } from "./elementNodes";
import { anchoredLineRuns } from "./lineMerge";
import { textReading } from "./textReading";
import type { ChangedRun } from "./oneValueText";
import { changedTagParts } from "./tagAttributeMerge";

/** A page edit made on a text the document moved on from by the page's own earlier edits alone. */
export interface OwnEditSides {
    /** The text the page made its edit on. */
    readonly base: string;
    /** The page's text with its edit. */
    readonly ours: string;
    /** `base` with the page's own earlier edits merged in, as the document held it after them. */
    readonly own: string;
}

const overlap = (a: ChangedRun, b: ChangedRun): boolean =>
    (a.start < b.end && b.start < a.end) ||
    (a.start === a.end && b.start === b.end && a.start === b.start);

const oneForOne = (run: ChangedRun): boolean => run.lines.length === run.end - run.start;

/** The span of `before` that `after` replaced, as offsets into both. */
function replacedSpan(before: string, after: string) {
    const shorter = Math.min(before.length, after.length);
    let start = 0;
    while (start < shorter && before[start] === after[start]) start++;
    let tail = 0;
    const last = (text: string) => text[text.length - 1 - tail];
    while (tail < shorter - start && last(before) === last(after)) tail++;
    return { start, end: before.length - tail, written: after.length - tail };
}

/**
 * Whether `ours` holds the change `own` made to the text `base`: it replaced
 * a span of `base` that takes in the one `own` replaced, and, read against
 * `own`, removes none of the characters `own` wrote there.
 */
function holdsText(base: string, ours: string, own: string): boolean {
    const mine = replacedSpan(base, own);
    const theirs = replacedSpan(base, ours);
    if (theirs.start > mine.start || theirs.end < mine.end) return false;
    const rewritten = replacedSpan(own, ours);
    return rewritten.end <= mine.start || rewritten.start >= mine.written;
}

/**
 * Whether `ours`, made from `base`, is `own` or changed every part `own`
 * changed: the same attribute, or a text it holds `own`'s change of.
 */
function supersedes(base: string, ours: string, own: string): boolean {
    if (ours === own) return true;
    const ownParts = changedTagParts(base, own);
    const ourParts = changedTagParts(base, ours);
    if (!ownParts || !ourParts) return false;
    return (
        [...ownParts.attributes].every((name) => ourParts.attributes.has(name)) &&
        [...ownParts.texts].every(([at, { before, after }]) => {
            const our = ourParts.texts.get(at);
            return our !== undefined && holdsText(before, our.after, after);
        })
    );
}

/**
 * Whether the newer edit's runs that clash with an own run hold all of it
 * (`supersedes`): line by line where both replaced lines one for one, or else
 * over the same lines, which the newer edit replaced too.
 */
function supersededBy(own: ChangedRun, ours: readonly ChangedRun[], lines: readonly string[]) {
    const ourLines = new Map(
        ours
            .filter(oneForOne)
            .flatMap((run) => run.lines.map((line, offset) => [run.start + offset, line] as const)),
    );
    if (oneForOne(own)) {
        const held = own.lines.every((line, offset) => {
            const ourLine = ourLines.get(own.start + offset);
            return ourLine !== undefined && supersedes(lines[own.start + offset], ourLine, line);
        });
        if (held) return true;
    }
    const same = ours.find((other) => other.start === own.start && other.end === own.end);
    const text = (of: readonly string[]) => of.join("\n");
    return (
        !!same &&
        supersedes(text(lines.slice(own.start, own.end)), text(same.lines), text(own.lines))
    );
}

/**
 * The text the page's newer edit merges on into `own`: `base` with each own
 * change the newer edit clashes with (one of the same lines, an insertion at
 * the same point, a change of the same text that runs over lines) and holds
 * all of (`supersededBy`). Merged on it, the newer edit stands there, and the
 * rest of the own changes stays. `undefined` where the newer edit clashes
 * with an own change it does not hold, which would be lost, or past the
 * diff's bound. Every side is read with LF line endings.
 */
export function baseUnderOwnEdits(sides: OwnEditSides): string | undefined {
    const base = normalizeLineEndings(sides.base);
    const ownRuns = anchoredLineRuns(base, normalizeLineEndings(sides.own));
    const ourRuns = anchoredLineRuns(base, normalizeLineEndings(sides.ours));
    if (!ownRuns || !ourRuns) return undefined;
    const lines = base.split("\n");
    const texts = textRanges(textReading(base).read);
    const inOneText = (a: ChangedRun, b: ChangedRun) =>
        texts.some(([first, last]) => [a, b].every((run) => run.start <= last && run.end > first));
    const absorbed: ChangedRun[] = [];
    for (const own of ownRuns) {
        const clashing = ourRuns.filter((ours) => overlap(own, ours) || inOneText(own, ours));
        if (clashing.length === 0) continue;
        if (!supersededBy(own, clashing, lines)) return undefined;
        absorbed.push(own);
    }
    for (const run of absorbed.reverse()) {
        lines.splice(run.start, run.end - run.start, ...run.lines);
    }
    return lines.join("\n");
}
