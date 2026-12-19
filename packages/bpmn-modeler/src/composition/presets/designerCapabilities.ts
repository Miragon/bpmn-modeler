import { definitionSearch } from "../../definitionSearch/adapter/in/definitionSearchFeature";
import type { DesignerOptions } from "../../design/port/publicApi";
import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import { modelNavigation } from "../../modelNavigation/adapter/in/modelNavigationFeature";

/**
 * The features a host turns on through the designer's `capabilities`: model navigation
 * and definition search. Apart from `designerFeatures`, so a client whose host offers
 * none leaves them out of its bundle.
 */
export function designerCapabilities(options: DesignerOptions): BpmnFeature[] {
    const { modelNavigation: navigation, definitionSearch: search } = options.capabilities ?? {};
    const features: BpmnFeature[] = [];
    if (navigation) features.push(modelNavigation(navigation));
    if (search) features.push(definitionSearch(search));
    return features;
}
