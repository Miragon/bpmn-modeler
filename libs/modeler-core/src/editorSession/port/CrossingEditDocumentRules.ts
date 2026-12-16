import type {
    CrossingEditMergeOptions,
    CrossingEditSides,
    CrossingEditVerdict,
} from "@miragon/bpmn-modeler-shared";

import { EditedElement } from "../domain/documentWrite";

/** Whether an editor may write a merged text, or why not. */
export type MergedTextVerdict = CrossingEditVerdict;

/**
 * What a document type contributes to merging a page edit that crossed an
 * outside change: the gate a merged text must pass, and the elements an edit
 * changed, for the notice when it is not merged.
 */
export interface CrossingEditDocumentRules {
    /** How the text merge runs before the gate; the gate checks what the options promise. */
    readonly mergeOptions?: CrossingEditMergeOptions;
    admitMerged(merged: string, sides: CrossingEditSides): Promise<MergedTextVerdict>;
    elementsEditedBetween(base: string, edited: string): readonly EditedElement[];
}
