import type { ElementTemplateView } from "@miragon/bpmn-modeler-types";

/** The modeler's `elementTemplateOffer` service, when one is registered. */
export interface TemplateOffer {
    isOffered(template: ElementTemplateView): boolean;
}
