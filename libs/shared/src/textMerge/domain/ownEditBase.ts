import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

import { textRanges } from "./elementNodes";
import { anchoredLineRuns } from "./lineMerge";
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

/** Whether `ours`, made from `base`, changed every part `own` changed from it, or is `own`. */
function supersedes(base: string, ours: string, own: string): boolean {
    if (ours === own) return true;
    const ownParts = changedTagParts(base, own);
    const ourParts = changedTagParts(base, ours);
    return !!ownParts && !!ourParts && [...ownParts].every((part) => ourParts.has(part));
}

/**
 * Whether the newer edit's runs that clash with an own run hold all of it:
 * each of its lines replaced one for one and changed in every part the own
 * run changed (an attribute, a text between tags) or as the own run wrote it,
 * or, where the own run added or removed lines, the same lines replaced with
 * the same tags.
 */
function supersededBy(own: ChangedRun, ours: readonly ChangedRun[], lines: readonly string[]) {
    const lineOf = (at: number) => {
        const run = ours.find((other) => oneForOne(other) && other.start <= at && at < other.end);
        return run?.lines[at - run.start];
    };
    if (oneForOne(own)) {
        const held = own.lines.every((line, offset) => {
            const ourLine = lineOf(own.start + offset);
            return ourLine !== undefined && supersedes(lines[own.start + offset], ourLine, line);
        });
        if (held) return true;
    }
    const same = ours.find((other) => other.start === own.start && other.end === own.end);
    return (
        !!same &&
        supersedes(
            lines.slice(own.start, own.end).join("\n"),
            same.lines.join("\n"),
            own.lines.join("\n"),
        )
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
    const texts = textRanges(lines);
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
