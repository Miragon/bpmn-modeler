import {
    closingLineBreakHunks,
    diffHunks,
    type Hunk,
    mergeTextsByLine,
} from "@miragon/bpmn-modeler-shared";

/**
 * designIQ's two other merges built on its line merge, which the crossing
 * simulation compares with `mergeTextsByLine`. Ported from Miragon/design-iq
 * at 6c0882d (MIT License, Copyright (c) 2026 Miragon GmbH):
 * packages/live-client/src/text-diff.ts (`mergeTexts`, how its Live Host
 * merges a save into the current document) and
 * packages/live-client/src/model-sync.ts (`mergedEdit`, how its web canvas
 * merges a local edit into remote ones).
 */

/** The Live Host's merge: a change both made alike goes in once, an insertion at a change's edge conflicts. */
export function mergeTexts(base: string, current: string, next: string): Hunk[] | undefined {
    return mergeTextsByLine(base, current, next, { sameOnce: true, edgesClash: true });
}

/**
 * The web canvas's merge: line by line, and where both changed the same
 * lines the one changed region located by its context.
 */
export function mergedEdit(base: string, current: string, next: string): Hunk[] | undefined {
    const lineMerged = mergeTextsByLine(base, current, next);
    if (lineMerged) return lineMerged;
    const located = locateLocalEdit(
        withoutClosingBreaks(base),
        withoutClosingBreaks(current),
        withoutClosingBreaks(next),
    );
    return located && [...closingLineBreakHunks(base, current, next), ...located];
}

function withoutClosingBreaks(text: string): string {
    return text.replace(/[\r\n]+$/, "");
}

// designIQ falls back to the line merge here, which `mergedEdit` has already found in conflict.
function locateLocalEdit(base: string, current: string, next: string): Hunk[] | undefined {
    const [change] = diffHunks(base, next);
    if (!change) return [];
    const start = change.at;
    const endPrev = change.at + change.deleteCount;
    const deleted = base.slice(start, endPrev);
    for (const width of [64, 32, 16, 8]) {
        const before = base.slice(Math.max(0, start - width), start);
        const after = base.slice(endPrev, endPrev + width);
        const at = placeOf(before + deleted + after, current, start === 0, endPrev === base.length);
        if (at < 0) continue;
        return [{ at: at + before.length, deleteCount: deleted.length, insert: change.insert }];
    }
    return undefined;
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
