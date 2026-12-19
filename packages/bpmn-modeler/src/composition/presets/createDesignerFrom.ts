import Modeler from "bpmn-js/lib/Modeler";
import { i18n, type SupportedLocale } from "@miragon/bpmn-modeler-i18n";

import type { DesignerOptions } from "../../design/port/publicApi";
import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import type { SurfaceLossOptions } from "../../kernel/port/surfaceLossOptions";
import { initOrTeardown } from "../../kernel/service/surfaceLifecycle";
import { buildSurface } from "../createSurface";
import { requireOneKeyPerModdlePrefix } from "../moddlePrefixUnderTwoKeys";
import { type BpmnDesigner, bpmnDesignerOver } from "./bpmnDesigner";
import type { SurfacePluginOptions } from "./surfacePluginOptions";

/**
 * A `BpmnDesigner` over `features`, with the options applied as `createDesigner` applies
 * them. An in-repo caller may pass add-ons and a warning sink no published type declares.
 */
export async function createDesignerFrom(
    container: HTMLElement,
    options: DesignerOptions & SurfacePluginOptions & SurfaceLossOptions,
    features: readonly BpmnFeature[],
): Promise<BpmnDesigner> {
    requireOneKeyPerModdlePrefix(features);
    const surface = await buildSurface(container, {
        base: Modeler,
        features,
        plugins: options.plugins,
        extraRoots: [options.propertiesPanel.parent],
        theme: options.theme,
        contrast: options.contrast,
        // The designer carries no engine on purpose.
        reportMissingEngineModdle: false,
        onWarning: options.onWarning,
        onEditLost: options.onEditLost,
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
