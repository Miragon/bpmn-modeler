import Modeler from "bpmn-js/lib/Modeler";
import { i18n, type SupportedLocale } from "@miragon/bpmn-modeler-i18n";

import { normalizeMode } from "../../kernel/domain/surfaceMode";
import type { FeatureEntry } from "../../kernel/port/bpmnSurface";
import type { SurfaceLossOptions } from "../../kernel/port/surfaceLossOptions";
import { initOrTeardown } from "../../kernel/service/surfaceLifecycle";
import type { CreateModelerOptions } from "../../modeler/port/publicApi";
import { buildSurface } from "../createSurface";
import { requireOneKeyPerModdlePrefix } from "../moddlePrefixUnderTwoKeys";
import { type BpmnModeler, bpmnModelerOver } from "./bpmnModeler";
import type { SurfacePluginOptions } from "./surfacePluginOptions";

/** A `BpmnModeler` over `featureEntries`, with the options applied as `createModeler` applies them. */
export async function createModelerFrom(
    container: HTMLElement,
    options: CreateModelerOptions & SurfacePluginOptions & SurfaceLossOptions,
    featureEntries: readonly FeatureEntry[],
): Promise<BpmnModeler> {
    // Awaited here, so a failed engine chunk rejects with its own error, not the kernel's wrapper.
    const features = await Promise.all(featureEntries);
    // The kernel would keep the later package where moddle rejects the caller's pair, and the
    // published plugin fallback relies on that throw.
    requireOneKeyPerModdlePrefix(features);
    const surface = await buildSurface(container, {
        base: Modeler,
        features,
        plugins: options.plugins,
        mode: normalizeMode(options.mode),
        extraRoots: panelRoots(container, options.propertiesPanel),
        theme: options.theme,
        contrast: options.contrast,
        // Its engine is the one the host picked for the document.
        reportMissingEngineModdle: false,
        handleGlobalEscape: options.handleGlobalEscape,
        onWarning: options.onWarning,
        onEditLost: options.onEditLost,
        onError: options.onError,
        onModeChanged: options.onModeChanged,
    });
    const modeler = await bpmnModelerOver(container, surface, options);
    return initOrTeardown(
        () => modeler,
        (built) => {
            if (options.elementTemplates) {
                built.setElementTemplates(options.elementTemplates);
            }
            if (options.settings) {
                built.setSettings(options.settings);
            }
            // Locale is page-global; an omitted option must preserve the host's existing language.
            if (options.locale) {
                i18n.setLanguage(options.locale as SupportedLocale);
            }
        },
    );
}

// A popup container outside every root would miss the theme, the clipboard bridge and Escape.
function panelRoots(
    container: HTMLElement,
    { parent, feelPopupContainer }: CreateModelerOptions["propertiesPanel"],
): HTMLElement[] {
    const insideARoot =
        !feelPopupContainer ||
        container.contains(feelPopupContainer) ||
        parent.contains(feelPopupContainer);
    return insideARoot ? [parent] : [parent, feelPopupContainer];
}
