import type { Engine } from "@miragon/bpmn-modeler-types";

import type { ContrastMode, ThemeMode } from "../../kernel/domain/themeMode";
import type { EditingSurface } from "../../kernel/port/bpmnSurface";

/** The editing surface a preview renders a template on, with the modeler's template setter. */
export type PreviewModeler = Pick<
    EditingSurface,
    "newDiagram" | "getService" | "setTheme" | "setContrast" | "destroy"
> & {
    setElementTemplates(templates: object[]): void;
};

export interface PreviewModelerRequest {
    /** Offscreen; nothing on it is ever shown or exported. */
    canvas: HTMLElement;
    engine: Engine;
    theme: ThemeMode;
    contrast: ContrastMode;
    panelParent: HTMLElement;
    onElementTemplatesErrors(errors: unknown[]): void;
}

/** Builds one modeler per engine the preview shows; the preset decides its features. */
export type CreatePreviewModeler = (request: PreviewModelerRequest) => Promise<PreviewModeler>;
