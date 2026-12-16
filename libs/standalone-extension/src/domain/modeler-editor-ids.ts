export const FLUSH_DOCUMENT_COMMAND = "bpmn-modeler.flushDocument";
export const UNDO_IN_DIAGRAM_COMMAND = "bpmn-modeler.undoInDiagram";
export const REDO_IN_DIAGRAM_COMMAND = "bpmn-modeler.redoInDiagram";
export const MODELER_CUSTOM_EDITOR_FACTORY_ID = "plugin-custom-editor";
const BPMN_VIEW_TYPE = "bpmn-modeler.bpmn";
const MODELER_VIEW_TYPES = new Set([BPMN_VIEW_TYPE, "bpmn-modeler.dmn"]);

export function isModelerViewType(viewType: unknown): viewType is string {
    return typeof viewType === "string" && MODELER_VIEW_TYPES.has(viewType);
}

export function hasOwnUndoHistory(viewType: unknown): boolean {
    return viewType === BPMN_VIEW_TYPE;
}
