import type { DmnViewType } from "@miragon/bpmn-modeler-types/domain";

// dmn-js binds Ctrl+Z on the container of the decision table and the literal
// expression without looking at the target, so a cell or editor with the caret
// still undoes the model. The diagram and the boxed expression leave a text
// field to the browser.
const UNDOES_MODEL_IN_TEXT: Record<DmnViewType, boolean> = {
    drd: false,
    decisionTable: true,
    literalExpression: true,
    boxedExpression: false,
};

/** Whether a real Ctrl+Z, with the caret in a text field of this view, undoes the model. */
export function viewOwnsUndoInText(type: DmnViewType): boolean {
    return UNDOES_MODEL_IN_TEXT[type];
}
