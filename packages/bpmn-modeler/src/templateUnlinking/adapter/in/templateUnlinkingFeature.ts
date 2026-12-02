import type { Engine } from "@miragon/bpmn-modeler-types/domain";

import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";
import {
    TemplateUnlinkOnReplaceModule,
    type TemplateUnlinkingConfig,
} from "./TemplateUnlinkOnReplace";

/**
 * @experimental Unlinks a templated element from its template when it is replaced, for a list that loads no
 * element templates: the element templates feature does this itself.
 */
export function templateUnlinking(engine: Engine): BpmnFeature {
    const config: TemplateUnlinkingConfig = { engine };
    return {
        id: "templateUnlinking",
        modules: [TemplateUnlinkOnReplaceModule],
        config: { templateUnlinking: config },
    };
}
