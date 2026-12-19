import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

import { textRanges } from "./elementNodes";
import { anchoredLineRuns } from "./lineMerge";
import type { ChangedRun } from "./oneValueText";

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
    (a.start === a.end && b.start === b.end && a.start === b.start) ||
    (a.start === 0 && b.start === 0);

/**
 * The text the page's newer edit merges on into `own`: `base` with each own
 * change the newer edit clashes with, one of the same lines, an insertion at
 * the same point or a change of the same text that runs over lines (a script,
 * a condition). Merged on it, the newer edit stands where it changed what the
 * page's earlier ones did, and the rest of those stays: the page made the
 * newer edit on a text that lacked them. Every side is read with LF line
 * endings. `undefined` past the diff's bound.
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
    const clashing = ownRuns.filter((own) =>
        ourRuns.some((ours) => overlap(own, ours) || inOneText(own, ours)),
    );
    for (const run of clashing.reverse()) {
        lines.splice(run.start, run.end - run.start, ...run.lines);
    }
    return lines.join("\n");
}
