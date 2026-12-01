import { engineSupports } from "@miragon/bpmn-modeler-types";

import { codeLink } from "../../codeLink/adapter/in/codeLinkFeature";
import { definitionSearch } from "../../definitionSearch/adapter/in/definitionSearchFeature";
import { inlineScripting } from "../../inlineScripting/adapter/in/inlineScriptingFeature";
import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import { modelNavigation } from "../../modelNavigation/adapter/in/modelNavigationFeature";
import type { CreateModelerOptions } from "../../modeler/port/publicApi";
import { editingEngineOf } from "./editingSegments";

/**
 * The features a host turns on through `capabilities`: model navigation, code links,
 * definition search and, where the engine has it, inline scripting. Apart from the
 * editing segments, so a client whose host offers none leaves them out of its bundle.
 */
export function hostCapabilities(options: CreateModelerOptions): BpmnFeature[] {
    const engine = editingEngineOf(options);
    const {
        modelNavigation: navigation,
        codeLink: link,
        definitionSearch: search,
        scripting,
    } = options.capabilities ?? {};
    const features: BpmnFeature[] = [];
    if (navigation) features.push(modelNavigation(navigation));
    if (link) features.push(codeLink(link));
    if (search) features.push(definitionSearch(search));
    if (scripting && engineSupports(engine, "inlineScripting")) {
        features.push(inlineScripting(scripting));
    }
    return features;
}
