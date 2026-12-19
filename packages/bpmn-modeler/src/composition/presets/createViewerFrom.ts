import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";

import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import type { ViewerOptions } from "../../viewer/port/publicApi";
import { createSurface } from "../createSurface";
import { requireOneKeyPerModdlePrefix } from "../moddlePrefixUnderTwoKeys";
import { type BpmnViewer, bpmnViewerOver } from "./bpmnViewer";

/** A `BpmnViewer` over `features`, with the options applied as `createViewer` applies them. */
export async function createViewerFrom(
    container: HTMLElement,
    options: ViewerOptions,
    features: readonly BpmnFeature[],
): Promise<BpmnViewer> {
    requireOneKeyPerModdlePrefix(features);
    const panel = options.propertiesPanel;
    const surface = await createSurface(container, {
        base: NavigatedViewer,
        features,
        extraRoots: panel ? [panel.parent] : [],
        theme: options.theme,
        contrast: options.contrast,
    });
    return bpmnViewerOver(surface);
}
