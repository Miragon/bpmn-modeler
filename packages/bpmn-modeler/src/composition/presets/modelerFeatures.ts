import { copyAsImage } from "../../copyAsImage/adapter/in/copyAsImageFeature";
import { elementTemplates } from "../../elementTemplates/adapter/in/elementTemplatesFeature";
import type { FeatureEntry } from "../../kernel/port/bpmnSurface";
import type { CreateModelerOptions } from "../../modeler/port/publicApi";
import { templateIcons } from "../../templateIcons/adapter/in/templateIconsFeature";
import { canvasBasics, editingEngineOf, editingTools, engineBasics } from "./editingSegments";
import { hostCapabilities } from "./hostCapabilities";

/** `createModeler`'s features for `createSurface`: the editing segments with copy as image, the template icons and the templates. */
export function modelerFeatures(
    container: HTMLElement,
    options: CreateModelerOptions,
): FeatureEntry[] {
    const engine = editingEngineOf(options);
    return [
        ...canvasBasics(),
        copyAsImage(),
        ...engineBasics(options),
        templateIcons(),
        elementTemplates(engine),
        ...editingTools(container, options, hostCapabilities(options)),
    ];
}
