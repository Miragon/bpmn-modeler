import Modeler from "bpmn-js/lib/Modeler";
import { i18n, type SupportedLocale } from "@miragon/bpmn-modeler-i18n";

import type { DesignerOptions } from "../design/port/publicApi";
import { initOrTeardown } from "../kernel/service/surfaceLifecycle";
import { createSurface } from "./createSurface";
import { requireOneKeyPerModdlePrefix } from "./moddlePrefixUnderTwoKeys";
import { type BpmnDesigner, bpmnDesignerOver } from "./presets/bpmnDesigner";
import { designerFeatures } from "./presets/designerFeatures";
import type { SurfacePluginOptions } from "./presets/surfacePluginOptions";

/**
 * Creates an independent engine-neutral designer in `container` with its own
 * properties panel: an editing surface without a mode, since Design has no
 * execution platform. Applies the theme and the locale before returning.
 *
 * Async for API-stability symmetry with {@link createModeler}.
 */
export function createDesigner(
    container: HTMLElement,
    options: DesignerOptions,
): Promise<BpmnDesigner> {
    return designerFrom(container, options);
}

// An in-repo caller may pass the add-ons and a warning sink no published type declares.
async function designerFrom(
    container: HTMLElement,
    options: DesignerOptions & SurfacePluginOptions,
): Promise<BpmnDesigner> {
    const features = designerFeatures(container, options);
    requireOneKeyPerModdlePrefix(features);
    const surface = await createSurface(container, {
        base: Modeler,
        features,
        plugins: options.plugins,
        extraRoots: [options.propertiesPanel.parent],
        theme: options.theme,
        onWarning: options.onWarning,
        onError: options.onError,
    });
    const designer = await bpmnDesignerOver(surface, options);
    return initOrTeardown(
        () => designer,
        () => {
            // Locale is page-global; an omitted option must preserve the host's existing language.
            if (options.locale) {
                i18n.setLanguage(options.locale as SupportedLocale);
            }
        },
    );
}
