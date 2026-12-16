import type {
    CrossingEditSides,
    CrossingEditVerdict,
    LineAlignment,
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
    /** Spike #3037 E1: how the line merge aligns the texts; `myers` unless set. */
    readonly mergeAlignment?: LineAlignment;
    admitMerged(merged: string, sides: CrossingEditSides): Promise<MergedTextVerdict>;
    elementsEditedBetween(base: string, edited: string): readonly EditedElement[];
}
