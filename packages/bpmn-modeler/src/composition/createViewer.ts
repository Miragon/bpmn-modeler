import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";

import type { ViewerOptions } from "../viewer/port/publicApi";
import { createSurface } from "./createSurface";
import { requireOneKeyPerModdlePrefix } from "./moddlePrefixUnderTwoKeys";
import { type BpmnViewer, bpmnViewerOver } from "./presets/bpmnViewer";
import { viewerFeatures } from "./presets/viewerFeatures";

/**
 * Async for API-stability symmetry with {@link createModeler}.
 */
export async function createViewer(
    container: HTMLElement,
    options: ViewerOptions = {},
): Promise<BpmnViewer> {
    const features = viewerFeatures(container, options);
    requireOneKeyPerModdlePrefix(features);
    const panel = options.propertiesPanel;
    const surface = await createSurface(container, {
        base: NavigatedViewer,
        features,
        extraRoots: panel ? [panel.parent] : [],
        theme: options.theme,
    });
    return bpmnViewerOver(surface);
}
