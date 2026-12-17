import type {
    CrossingEditMergeOptions,
    CrossingEditSides,
    CrossingEditVerdict,
    MergedCrossingEdit,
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
    /** How the text merge runs before the gate. */
    readonly mergeOptions?: CrossingEditMergeOptions;
    admitMerged(merge: MergedCrossingEdit, sides: CrossingEditSides): Promise<MergedTextVerdict>;
    elementsEditedBetween(base: string, edited: string): readonly EditedElement[];
}
