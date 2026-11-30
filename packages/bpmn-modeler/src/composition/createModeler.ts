import type { CreateModelerOptions } from "../modeler/port/publicApi";
import type { BpmnModeler } from "./presets/bpmnModeler";
import { createModelerFrom } from "./presets/createModelerFrom";
import { modelerFeatures } from "./presets/modelerFeatures";

/**
 * Creates an independent modeler in `container` with its own properties panel.
 * Applies the supplied templates, settings, theme, and locale before returning.
 */
export async function createModeler(
    container: HTMLElement,
    options: CreateModelerOptions,
): Promise<BpmnModeler> {
    return createModelerFrom(container, options, modelerFeatures(container, options));
}
