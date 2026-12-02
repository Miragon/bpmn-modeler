export { catalogFor } from "./domain/catalog";
export {
    builderStateOf,
    choicesOf,
    EMPTY_PAGE,
    engineOf,
    mainOf,
    messagesOf,
    pageForSelection,
    pageForText,
    pageWithDiagnostics,
    pageWithPreview,
    pageWithRefusal,
} from "./domain/editorPage";
export type {
    EditorMain,
    EditorPage,
    PageMessage,
    TemplateBuilderState,
    TextOrigin,
} from "./domain/editorPage";
export type { Diagnostic } from "./domain/diagnostics";
export type { TemplateChoice } from "./domain/templateFile";
export { newTemplateText, templateIdentity, withSchema } from "./domain/skeleton";
export type { TemplateEdit, TemplateEditResult } from "./domain/templateText";
export { applyTemplateEdits } from "./service/templateEdits";
export { validateTemplate } from "./service/templateValidation";
export { createTemplateBuilder } from "./adapter/in/createTemplateBuilder";
export type {
    TemplateBuilderHandle,
    TemplateBuilderOptions,
} from "./adapter/in/createTemplateBuilder";
