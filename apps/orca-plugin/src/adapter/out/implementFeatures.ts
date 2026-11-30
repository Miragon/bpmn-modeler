import type { CreateModelerOptions } from "@miragon/bpmn-modeler";
import { canvasBasics, editingTools, engineBasics } from "@miragon/bpmn-modeler/unpublished";

/**
 * The modeler's features without copy as image and element templates: Orca loads no
 * templates and its frame denies the clipboard, and leaving both out keeps them out of the bundle.
 */
export function implementFeatures(container: HTMLElement, options: CreateModelerOptions) {
    return [...canvasBasics(), ...engineBasics(options), ...editingTools(container, options)];
}
