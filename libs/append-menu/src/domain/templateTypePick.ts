import type { ElementTemplateView } from "@miragon/bpmn-modeler-types/domain";

// An `elementType` fixes the created type (and its event definition), so only templates
// without one leave the type to pick from `appliesTo`.
export function offersTypePick(template: ElementTemplateView | undefined): boolean {
    return !!template && !template.elementType && template.appliesTo.length > 1;
}
