import type { ElementTemplateView } from "@miragon/bpmn-modeler-types";

export function template(
    partial: Partial<ElementTemplateView> & Pick<ElementTemplateView, "id" | "name">,
): ElementTemplateView {
    return {
        appliesTo: ["bpmn:ServiceTask"],
        properties: [],
        ...partial,
    };
}
