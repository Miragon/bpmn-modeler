import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

/**
 * What became of one core write: `stale` when it was made against a replaced
 * revision, whether the core caught that or the host did.
 */
export type DocumentWriteOutcome = "applied" | "unchanged" | "refused" | "stale";

/** Why the core did not merge a page edit that crossed a change of the document. */
export type MergeRefusal =
    "noBase" | "sameLines" | "lineBound" | "invalidMerge" | "unreadableDocument" | "keptChanging";

/** An element an edit changed: its id, and its name where the text gives one. */
export interface EditedElement {
    readonly elementId: string;
    readonly elementName?: string;
}

/** A page edit made against a replaced revision that the core did not merge: the document keeps its change. */
export interface RefusedMerge {
    readonly refusedMerge: MergeRefusal;
    readonly editedElements: readonly EditedElement[];
}

/**
 * What became of a page edit made against a replaced revision where the core
 * merges it: `merged` and written, `alreadyMerged` because the document held
 * it, or refused.
 */
export type CrossingEditOutcome = "merged" | "alreadyMerged" | RefusedMerge;

/**
 * {@link DocumentWriteOutcome}, `failed` (the write threw, and the modeler
 * service already showed its error), or a {@link CrossingEditOutcome}.
 */
export type DocumentSyncOutcome = DocumentWriteOutcome | "failed" | CrossingEditOutcome;

export function isRefusedMerge(outcome: DocumentSyncOutcome): outcome is RefusedMerge {
    return typeof outcome === "object";
}

/** Whether the document holds the sync's edit, merged into a change that crossed it, though not its text. */
export function documentHoldsMergedEdit(outcome: DocumentSyncOutcome): boolean {
    return outcome === "merged" || outcome === "alreadyMerged";
}

/** Whether the core wrote the sync's edit merged into the document, which then needs the page to show it. */
export function mergedIntoDocument(outcome: DocumentSyncOutcome): boolean {
    return outcome === "merged";
}

const HOLDS_WRITE: Record<DocumentWriteOutcome, boolean> = {
    applied: true,
    unchanged: true,
    refused: false,
    stale: false,
};

/** Whether the document holds the written content afterwards. */
export function documentHoldsWrite(outcome: DocumentWriteOutcome): boolean {
    return HOLDS_WRITE[outcome];
}

/** Whether the write changed the document, so the core reads its own content back. */
export function writeChangedDocument(outcome: DocumentSyncOutcome): boolean {
    return outcome === "applied";
}

/** Where the own-edit history puts a text the core wrote: no step of the page's, or one of its own. */
export type CoreTextPlace =
    { readonly kind: "checkpoint" } | { readonly kind: "ownStep"; readonly toIndex: number };

export const CHECKPOINT: CoreTextPlace = { kind: "checkpoint" };

export interface CoreWrite {
    readonly outcome: DocumentWriteOutcome;
    /** The editor's document holds the text at the revision it was written at, which then advanced. */
    readonly settled: boolean;
}

/** Whether two document texts are the same once line endings are normalized. */
export function sameDocumentText(actual: string, expected: string): boolean {
    return normalizeLineEndings(actual) === normalizeLineEndings(expected);
}

/** The revision a write was made against: one without a revision counts as made against the first. */
export function writeBaseRevision(documentRevision: number | undefined): number {
    return documentRevision ?? 0;
}

/**
 * What a write the host answered amounts to: a refusal while the core learned
 * of a newer revision is that change's doing, as VS Code refuses an edit to a
 * document that changed in the meantime without saying so.
 */
export function hostWriteOutcome(
    answer: DocumentWriteOutcome,
    revisionMovedDuringWrite: boolean,
): DocumentWriteOutcome {
    return answer === "refused" && revisionMovedDuringWrite ? "stale" : answer;
}
