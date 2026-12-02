import type { DesignerOptions } from "@miragon/bpmn-modeler/design";
import { createDesignerFrom, designerFeatures } from "@miragon/bpmn-modeler/unpublished";

/**
 * Orca's Design surface: the designer's features without the host capabilities, model
 * navigation and definition search, which need a workspace the sandbox does not give the plugin.
 */
export function createDesignModeler(container: HTMLElement, options: DesignerOptions) {
    return createDesignerFrom(container, options, designerFeatures(container, options, []));
}
