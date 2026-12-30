import type {
    CrossingEditSides,
    CrossingEditVerdict,
    MergedCrossingEdit,
} from "@miragon/bpmn-modeler-shared";
import type { FlowRouteLayoutPort } from "@miragon/bpmn-modeler-shared/crossingEdit";

import { LoggerPort } from "../../kernel/port/hostPorts";
import { EditedElement } from "../domain/documentWrite";

/** Whether an editor may write a merged text, or why not. */
export type MergedTextVerdict = CrossingEditVerdict;

/**
 * What a document type contributes to merging a page edit that crossed an
 * outside change: the gate a merged text must pass, and the elements an edit
 * changed, for the notice when it is not merged.
 */
export interface CrossingEditDocumentRules {
    admitMerged(merge: MergedCrossingEdit, sides: CrossingEditSides): Promise<MergedTextVerdict>;
    elementsEditedBetween(base: string, edited: string): readonly EditedElement[];
}

/** What merging a crossing edit calls out to. */
export interface CrossingEditPorts {
    readonly rules: CrossingEditDocumentRules;
    /**
     * Given for a document whose flows a modeler re-lays on a move: the merge
     * derives their routes. Without it, a route both sides re-drew is merged
     * by line, and the gate refuses it as no derived route.
     */
    readonly routes?: FlowRouteLayoutPort;
    /** Takes one line for each merge: what it cost and how it ended. */
    readonly logger: Pick<LoggerPort, "logInfo">;
}
