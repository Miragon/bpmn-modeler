import type { DesignerOptions } from "../design/port/publicApi";
import { templateIcons } from "../templateIcons/adapter/in/templateIconsFeature";
import type { BpmnDesigner } from "./presets/bpmnDesigner";
import { createDesignerFrom } from "./presets/createDesignerFrom";
import { designerCapabilities } from "./presets/designerCapabilities";
import { designerFeatures } from "./presets/designerFeatures";

/**
 * Creates an independent engine-neutral designer in `container` with its own
 * properties panel: an editing surface without a mode, since Design has no
 * execution platform. Applies the theme and the locale before returning.
 *
 * Async for API-stability symmetry with {@link createModeler}.
 */
export async function createDesigner(
    container: HTMLElement,
    options: DesignerOptions,
): Promise<BpmnDesigner> {
    return createDesignerFrom(
        container,
        options,
        designerFeatures(container, options, [templateIcons(), ...designerCapabilities(options)]),
    );
}
