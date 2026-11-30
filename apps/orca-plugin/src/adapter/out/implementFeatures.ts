import type { CreateModelerOptions } from "@miragon/bpmn-modeler";
import {
    canvasBasics,
    createModelerFrom,
    editingTools,
    engineBasics,
} from "@miragon/bpmn-modeler/unpublished";

/**
 * The modeler's features without copy as image and element templates, which Orca does not offer:
 * it loads no templates, and copy as image writes through `navigator.clipboard`, whose permission
 * Orca's frame denies (see `memoryClipboard.ts`). Leaving both out keeps them out of the bundle.
 */
function implementFeatures(container: HTMLElement, options: CreateModelerOptions) {
    return [...canvasBasics(), ...engineBasics(options), ...editingTools(container, options)];
}

/** Orca's Implement surface: the modeler facade over `implementFeatures`. */
export function createImplementModeler(container: HTMLElement, options: CreateModelerOptions) {
    return createModelerFrom(container, options, implementFeatures(container, options));
}
