import type { PreviewModelerRequest } from "../templatePreview/port/previewModeler";
import type {
    TemplatePreviewHandle,
    TemplatePreviewOptions,
} from "../templatePreview/port/publicApi";
import { templatePreviewWith } from "../templatePreview/service/templatePreview";
import type { BpmnModeler } from "./presets/bpmnModeler";
import { createModeler } from "./createModeler";

/**
 * Creates a properties-panel-only preview of element templates in `panelParent`.
 * The diagram behind it lives on an offscreen canvas and is never exported.
 */
export async function createTemplatePreview(
    panelParent: HTMLElement,
    options: TemplatePreviewOptions = {},
): Promise<TemplatePreviewHandle> {
    return templatePreviewWith(previewModeler, panelParent, options);
}

// The modeler's own features, so a template previews as it applies in a diagram.
function previewModeler(request: PreviewModelerRequest): Promise<BpmnModeler> {
    return createModeler(request.canvas, {
        engine: request.engine,
        theme: request.theme,
        contrast: request.contrast,
        propertiesPanel: { parent: request.panelParent, feelPopupContainer: request.panelParent },
        linting: false,
        onElementTemplatesErrors: request.onElementTemplatesErrors,
    });
}
