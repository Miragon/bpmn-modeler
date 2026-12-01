import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import { readonlyModelNavigation } from "../../modelNavigation/adapter/in/readonlyModelNavigationFeature";
import type { ViewerOptions } from "../../viewer/port/publicApi";

/**
 * The viewer's host capability, read-only model navigation. Apart from `viewerFeatures`,
 * so a client whose host offers none leaves it out of its bundle.
 */
export function viewerCapabilities(options: ViewerOptions): BpmnFeature[] {
    const navigation = options.capabilities?.modelNavigation;
    return navigation ? [readonlyModelNavigation(navigation)] : [];
}
