import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";
import { withTextReadings } from "./textReading";

import { elementKeyedMerge } from "./elementKeyedMerge";
import { textRanges } from "./elementNodes";
import { lineMergeOf, patchText } from "./lineMerge";

/** The three texts of a page edit that crossed a change of the document on its way. */
export interface CrossingEditSides {
    /** The text the page made its edit on. */
    readonly base: string;
    /** The page's text with its edit. */
    readonly ours: string;
    /** The document's text now, with the change that crossed the edit. */
    readonly theirs: string;
}

/** What a host's gate answers for a merged text before it is written. */
export type CrossingEditVerdict =
    "admitted" | "invalidMerge" | "sameProperty" | "unreadableDocument";

/**
 * The three sides with the route of each flow both sides re-drew after a
 * move written into all of them as one modeler draws it after both edits
 * (`routeSidesOf`), with the flows whose route was derived and those whose
 * route could not be.
 */
export interface CrossingRouteSides extends CrossingEditSides {
    readonly routesNotDerived: readonly string[];
    readonly routesDerived: readonly string[];
}

export interface MergedCrossingEdit {
    readonly kind: "merged";
    readonly text: string;
    /** Flows whose route was not derived: their waypoints merged by line, and the gate refuses the merge. */
    readonly routesNotDerived: readonly string[];
    /** Flows whose route was derived: neither side drew it, and the gate does not hold it to one. */
    readonly routesDerived: readonly string[];
    /** Set where the line merge refused with `sameLines` and the element merge wrote the text. */
    readonly byElement?: true;
}

export type CrossingEditMerge =
    | MergedCrossingEdit
    /** The document already holds the edit, or the edit changed nothing. */
    | { readonly kind: "alreadyMerged" }
    | { readonly kind: "sameLines" }
    | { readonly kind: "lineBound" };

/** The sides with LF line endings, as a host keeps them as written. */
export function normalizedSides({ base, ours, theirs }: CrossingEditSides): CrossingEditSides {
    return {
        base: normalizeLineEndings(base),
        ours: normalizeLineEndings(ours),
        theirs: normalizeLineEndings(theirs),
    };
}

/**
 * The page's edit merged line by line into the document's current text, or
 * why it is not: whole or not at all, and the document's change wins a clash.
 * `editInParts` finds the part of a refused edit that merges.
 * Line endings are read as LF on every side, as a host keeps them as written.
 * A change both made alike goes in once, so a repeated insertion is not doubled,
 * unless another change puts back a line with an id it deleted: a side that
 * moved an element the other deleted would keep it.
 * An insertion is placed after the lines it repeats, so a block appended at
 * the end lands as in the middle, and two insertions at one point that start
 * alike clash: two first children of one element would leave one of them out.
 * Each side's diff is anchored on the element ids, so a change of one of two
 * near-identical elements stays in it where the other side moved the other.
 * A text that runs over lines, a script or a condition, is one value: where
 * each side changed it otherwise, though on different lines, the lines clash.
 * Where both changed the same lines, the edit is merged element by element
 * (`elementKeyedMerge`); its refusal stays `sameLines`.
 * With `routes`, the line merge runs on those sides, made from the LF sides,
 * and a merge that left a route underived goes to the gate even where it
 * equals the document: the edit of that route is lost.
 */
export function mergeCrossingEdit(
    sides: CrossingEditSides,
    routes?: CrossingRouteSides,
): CrossingEditMerge {
    return withTextReadings(() => crossingEditMerge(sides, routes));
}

function crossingEditMerge(
    sides: CrossingEditSides,
    routes?: CrossingRouteSides,
): CrossingEditMerge {
    const document = normalizeLineEndings(sides.theirs);
    const { base, ours, theirs } = routes ?? normalizedSides(sides);
    const routesNotDerived = routes?.routesNotDerived ?? [];
    const routesDerived = routes?.routesDerived ?? [];
    const outcome = lineMergeOf(base, theirs, ours, {
        sameOnce: true,
        slideDown: true,
        sameStartClash: true,
        putBackClash: true,
        alignment: "anchored",
        oneValueTexts: textRanges,
    });
    let text: string;
    let byElement = false;
    if (outcome.kind === "merged") {
        text = patchText(theirs, outcome.hunks);
    } else if (outcome.kind === "sameLines") {
        const elementMerge = elementKeyedMerge({ base, ours, theirs });
        if (elementMerge.kind !== "merged") return outcome;
        text = elementMerge.text;
        byElement = true;
    } else {
        return outcome;
    }
    if (text === document && routesNotDerived.length === 0) return { kind: "alreadyMerged" };
    return {
        kind: "merged",
        text,
        routesNotDerived,
        routesDerived,
        ...(byElement && { byElement: true }),
    };
}
