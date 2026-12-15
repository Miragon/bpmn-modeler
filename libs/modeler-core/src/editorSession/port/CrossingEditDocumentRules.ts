import { EditedElement, MergeRefusal } from "../domain/documentWrite";

/** Whether an editor may write a merged text, or why not. */
export type MergedTextVerdict =
    "admitted" | Extract<MergeRefusal, "invalidMerge" | "sameProperty" | "unreadableDocument">;

/**
 * What a document type contributes to merging a page edit that crossed an
 * outside change: the gate a merged text must pass, and the elements an edit
 * changed, for the notice when it is not merged.
 */
export interface CrossingEditDocumentRules {
    admitMerged(
        merged: string,
        sides: { readonly ours: string; readonly theirs: string },
    ): Promise<MergedTextVerdict>;
    elementsEditedBetween(base: string, edited: string): readonly EditedElement[];
}
