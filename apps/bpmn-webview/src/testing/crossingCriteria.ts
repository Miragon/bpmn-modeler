/** What a crossing run counts, for the epic's "what usable means" (#2008). */
export interface CrossingCounts {
    /** Local edits the run made. */
    readonly made: number;
    readonly kept: number;
    readonly superseded: number;
    readonly lost: number;
    /** Lost local edits whose crossing peer edit changed the same fact. */
    readonly sameLost: number;
    /** Lost local edits whose crossing peer edit touched the same or a neighbouring element. */
    readonly adjacentLost: number;
    readonly differentLost: number;
    /** Lost local edits no notice and no open notice told of. */
    readonly silentLost: number;
    /** Lost local edits only an open notice covered (#3077). */
    readonly coveredLost: number;
    readonly peerLost: number;
    /** Edits kept in part. */
    readonly partial: number;
    /** Facts no edit may change that the final text changed. */
    readonly phantom: number;
    /** Facts the canvas holds that the document does not, once the run settled. */
    readonly canvasDrift: number;
    readonly importErrors: number;
    readonly pageErrors: number;
    /** Facts an undo of everything the page can undo changes beyond the page's own edits since its last import. */
    readonly undoRevertsPeer: number;
    /** Page writes the host merged or dropped. */
    readonly crossings: number;
    /**
     * Labels of the merged writes that lie elsewhere than one bpmn-js playing
     * both edits lays them (`labelsOffPlay`), those off only in size, those
     * only the merge holds and those only the play holds; set where a run
     * judged them. Report-only while the line merge writes them.
     */
    readonly labelsDisplaced?: number;
    readonly labelsResized?: number;
    readonly labelsUnmatched?: number;
    readonly labelsMissing?: number;
    /** Labels of the merged writes more than 20 px from their owner that neither side had so. */
    readonly farLabels?: number;
}

export interface Criterion {
    readonly max: number;
    readonly why: string;
}

/** Stage A of the epic; a count without a criterion is reported only. */
const STAGE_A_CRITERIA: Partial<Record<keyof CrossingCounts, Criterion>> = {
    silentLost: { max: 0, why: "C1: no silent loss" },
    differentLost: { max: 0, why: "C2: no lost edit of a different element" },
    peerLost: { max: 0, why: "C4: no participant reverts a peer's change" },
    partial: { max: 0, why: "an edit lands whole or not at all" },
    phantom: { max: 0, why: "an edit lands in the element it was made in" },
    canvasDrift: { max: 0, why: "the canvas shows the document" },
    importErrors: { max: 0, why: "C5: the editor never breaks" },
    pageErrors: { max: 0, why: "C5: the editor never breaks" },
    undoRevertsPeer: { max: 0, why: "C9: undo never reverts another person's change" },
};

/** One line per count above its criterion; empty when the run meets them all. */
export function criteriaViolations(
    counts: CrossingCounts,
    criteria: Partial<Record<keyof CrossingCounts, Criterion>> = STAGE_A_CRITERIA,
): string[] {
    return violationsOf(counts, criteria);
}

/**
 * What the seeded fuzz and the pairs count of the merges the element merge
 * wrote and of the elements both sides changed: the owner's conditions for
 * merging one element by property.
 */
export interface ElementMergeCounts {
    /** Element-merge writes with a label off the play: displaced, resized, unmatched, missing or far. */
    readonly elementMergeLabelsOff: number;
    /** Element-merge writes no play judged. */
    readonly elementMergeNotJudged: number;
    /** Property edits of elements both sides changed that a written merge dropped, a won clash included. */
    readonly propertiesLost: number;
    /** Properties both sides changed whose written value is neither side's. */
    readonly propertiesMixed: number;
    /** Writes of a delete against a change of the same element. */
    readonly deleteModifyWritten: number;
}

const ELEMENT_MERGE_CRITERIA: Record<keyof ElementMergeCounts, Criterion> = {
    elementMergeLabelsOff: {
        max: 0,
        why: "every label the element merge writes lies where bpmn-js lays it",
    },
    elementMergeNotJudged: {
        max: 0,
        why: "every label the element merge writes is judged against the play",
    },
    propertiesLost: {
        max: 0,
        why: "no property edit of an element both changed is lost without a notice",
    },
    propertiesMixed: { max: 0, why: "no property both changed holds neither side's value" },
    deleteModifyWritten: {
        max: 0,
        why: "a delete against a change of the same element is refused",
    },
};

export function elementMergeViolations(counts: ElementMergeCounts): string[] {
    return violationsOf(counts, ELEMENT_MERGE_CRITERIA);
}

function violationsOf<Counts extends object>(
    counts: Counts,
    criteria: Partial<Record<keyof Counts, Criterion>>,
): string[] {
    return (Object.entries(criteria) as Array<[keyof Counts & string, Criterion]>)
        .filter(([name, criterion]) => Number(counts[name] ?? 0) > criterion.max)
        .map(
            ([name, criterion]) =>
                `${name} ${String(counts[name])} > ${criterion.max} (${criterion.why})`,
        );
}
