import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

import { crossingFlowRoutes, flowRoutesIn, withFlowRoutes } from "./crossingFlowRoutes";
import { lineMergeOf, patchText } from "./lineMerge";
import type { RoutePoint } from "./relaidFlowRoute";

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
    | { readonly kind: "merged"; readonly text: string }
    /** The document already holds the edit, or the edit changed nothing. */
    | { readonly kind: "alreadyMerged" }
    | { readonly kind: "sameLines" }
    | { readonly kind: "lineBound" };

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
    const base = normalizeLineEndings(sides.base);
    const ours = normalizeLineEndings(sides.ours);
    const theirs = normalizeLineEndings(sides.theirs);
    const derived = new Map<string, RoutePoint[]>();
    if (options.deriveRoutes) {
        for (const { flowId, route } of crossingFlowRoutes({ base, ours, theirs })) {
            if (route) derived.set(flowId, route);
        }
    }
    // Both sides hold the peer's route while the lines merge, so the derived one replaces it alone.
    const theirsRoutes = flowRoutesIn(theirs, derived.keys());
    const outcome = lineMergeOf(
        withFlowRoutes(base, theirsRoutes),
        theirs,
        withFlowRoutes(ours, theirsRoutes),
        { sameOnce: true, slideDown: true, sameStartClash: true },
    );
    if (outcome.kind !== "merged") return outcome;
    const text = withFlowRoutes(patchText(theirs, outcome.hunks), derived);
    return text === theirs ? { kind: "alreadyMerged" } : { kind: "merged", text };
}

export interface CrossingEditMergeOptions {
    /**
     * Re-derive the route of a flow both sides re-drew after a move of an
     * end (`crossingFlowRoutes`) instead of merging its waypoints by line.
     */
    readonly deriveRoutes?: boolean;
}
