export const FLUSH_DOCUMENT_COMMAND = "bpmn-modeler.flushDocument";
export const MODELER_CUSTOM_EDITOR_FACTORY_ID = "plugin-custom-editor";
const MODELER_VIEW_TYPES = new Set(["bpmn-modeler.bpmn", "bpmn-modeler.dmn"]);

export function isModelerViewType(viewType: unknown): viewType is string {
    return typeof viewType === "string" && MODELER_VIEW_TYPES.has(viewType);
}
