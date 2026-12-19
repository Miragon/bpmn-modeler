import { templateIcons } from "../templateIcons/adapter/in/templateIconsFeature";
import type { ViewerOptions } from "../viewer/port/publicApi";
import type { BpmnViewer } from "./presets/bpmnViewer";
import { createViewerFrom } from "./presets/createViewerFrom";
import { viewerCapabilities } from "./presets/viewerCapabilities";
import { viewerFeatures } from "./presets/viewerFeatures";

/**
 * Async for API-stability symmetry with {@link createModeler}.
 */
export async function createViewer(
    container: HTMLElement,
    options: ViewerOptions = {},
): Promise<BpmnViewer> {
    return createViewerFrom(
        container,
        options,
        viewerFeatures(container, options, [templateIcons(), ...viewerCapabilities(options)]),
    );
}
