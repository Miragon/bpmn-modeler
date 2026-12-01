import type { ViewerOptions } from "@miragon/bpmn-modeler/viewer";
import { createViewerFrom, viewerFeatures } from "@miragon/bpmn-modeler/unpublished";

/** Orca's View surface: the viewer's features without read-only model navigation. */
export function createViewModeler(container: HTMLElement, options: ViewerOptions) {
    return createViewerFrom(container, options, viewerFeatures(container, options, []));
}
