import ElementTemplateIconRendererModule from "@bpmn-io/element-template-icon-renderer";

import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";

/**
 * Draws the element template icon a Camunda 8 model stores in
 * `zeebe:modelerTemplateIcon`. It needs no loaded templates, so it serves every
 * surface; a model without the attribute draws nothing.
 */
export function templateIcons(): BpmnFeature {
    return { id: "templateIcons", modules: [ElementTemplateIconRendererModule] };
}
