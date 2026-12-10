import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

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
 */
export function mergeCrossingEdit(sides: CrossingEditSides): CrossingEditMerge {
    const base = normalizeLineEndings(sides.base);
    const ours = normalizeLineEndings(sides.ours);
    const theirs = normalizeLineEndings(sides.theirs);
    const outcome = lineMergeOf(base, theirs, ours, { sameOnce: true });
    if (outcome.kind !== "merged") return outcome;
    const text = patchText(theirs, outcome.hunks);
    return text === theirs ? { kind: "alreadyMerged" } : { kind: "merged", text };
}
