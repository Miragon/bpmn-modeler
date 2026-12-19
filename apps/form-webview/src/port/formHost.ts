import type { HostApi } from "@miragon/bpmn-modeler-editor-chrome";
import type { FormEditorCommand } from "@miragon/bpmn-modeler-shared";

export interface WebviewState {
    mode: "edit" | "preview";
}

export type FormHost = HostApi<WebviewState, FormEditorCommand>;
