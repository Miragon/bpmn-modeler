import type { CreateModelerOptions } from "@miragon/bpmn-modeler";
import {
    canvasBasics,
    createModelerFrom,
    editingTools,
    engineBasics,
    templateUnlinking,
} from "@miragon/bpmn-modeler/unpublished";

/**
 * The modeler's features without copy as image and element templates, which Orca does not offer:
 * it loads no templates, and copy as image writes through `navigator.clipboard`, whose permission
 * Orca's frame denies (see `memoryClipboard.ts`). Leaving both out keeps them out of the bundle.
 * Template unlinking stands in for the templates' own unlink on replace, where they sat. No host
 * capability either, as in Design: the sandbox gives the plugin no workspace to navigate, search,
 * link code or edit scripts in.
 */
function implementFeatures(container: HTMLElement, options: CreateModelerOptions) {
    return [
        ...canvasBasics(),
        ...engineBasics(options),
        templateUnlinking(options.engine),
        ...editingTools(container, options, []),
    ];
}

/** Orca's Implement surface: the modeler facade over `implementFeatures`. */
export function createImplementModeler(container: HTMLElement, options: CreateModelerOptions) {
    return createModelerFrom(container, options, implementFeatures(container, options));
}
