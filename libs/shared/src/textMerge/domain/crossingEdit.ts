import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

import { crossingRouteSides } from "./crossingFlowRoutes";
import { elementKeyedMerge } from "./elementKeyedMerge";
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

export type CrossingEditMerge =
    | MergedCrossingEdit
    /** The document already holds the edit, or the edit changed nothing. */
    | { readonly kind: "alreadyMerged" }
    | { readonly kind: "sameLines" }
    | { readonly kind: "lineBound" };

export interface MergedCrossingEdit {
    readonly kind: "merged";
    readonly text: string;
    /**
     * Flows both sides re-drew whose route `deriveRoutes` could not derive:
     * their waypoints are merged by line, and the gate refuses the merge.
     */
    readonly routesNotDerived: readonly string[];
}

/**
 * The page's edit merged line by line into the document's current text, or
 * why it is not: whole or not at all, and the document's change wins a clash.
 * Line endings are read as LF on every side, as a host keeps them as written.
 * A change both made alike goes in once, so a repeated insertion is not doubled.
 * An insertion is placed after the lines it repeats, so a block appended at
 * the end lands as in the middle, and two insertions at one point that start
 * alike clash: two first children of one element would leave one of them out.
 */
export function mergeCrossingEdit(
    sides: CrossingEditSides,
    options: CrossingEditMergeOptions = {},
): CrossingEditMerge {
    const normalized = {
        base: normalizeLineEndings(sides.base),
        ours: normalizeLineEndings(sides.ours),
        theirs: normalizeLineEndings(sides.theirs),
    };
    const { base, ours, theirs, routesNotDerived } = options.deriveRoutes
        ? crossingRouteSides(normalized)
        : { ...normalized, routesNotDerived: [] };
    const outcome = lineMergeOf(base, theirs, ours, {
        sameOnce: true,
        slideDown: true,
        sameStartClash: true,
    });
    let text: string;
    if (outcome.kind === "merged") {
        text = patchText(theirs, outcome.hunks);
    } else if (outcome.kind === "sameLines" && options.elementKeyed) {
        const byElement = elementKeyedMerge({ base, ours, theirs });
        if (byElement.kind !== "merged") return { kind: "sameLines" };
        text = byElement.text;
    } else {
        return outcome;
    }
    return text === normalized.theirs
        ? { kind: "alreadyMerged" }
        : { kind: "merged", text, routesNotDerived };
}

export interface CrossingEditMergeOptions {
    /**
     * Re-derive the route of a flow both sides re-drew after a move of an
     * end (`crossingFlowRoutes`) instead of merging its waypoints by line.
     */
    readonly deriveRoutes?: boolean;
    /**
     * Spike #3037 E2, Way 4 "scoped": where the line merge refuses with
     * `sameLines`, merge element by element (`elementKeyedMerge`) instead; its
     * refusal stays `sameLines`.
     */
    readonly elementKeyed?: boolean;
}
