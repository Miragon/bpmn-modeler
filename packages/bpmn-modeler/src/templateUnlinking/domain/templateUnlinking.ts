import type { Engine } from "@miragon/bpmn-modeler-types/domain";

interface TemplateLink {
    /** Set on a templated element, and on the message or signal its template created. */
    readonly idAttribute: string;
    readonly elementAttributes: readonly string[];
    readonly followsToReferencedElements: boolean;
}

// What bpmn-js-element-templates unlinks when a templated element is replaced and the template is
// unknown: only C8's behaviours carry the unlink over to the template's message or signal.
const TEMPLATE_LINKS: Record<Engine, TemplateLink> = {
    c7: {
        idAttribute: "camunda:modelerTemplate",
        elementAttributes: ["camunda:modelerTemplate", "camunda:modelerTemplateVersion"],
        followsToReferencedElements: false,
    },
    c8: {
        idAttribute: "zeebe:modelerTemplate",
        elementAttributes: [
            "zeebe:modelerTemplate",
            "zeebe:modelerTemplateVersion",
            "zeebe:modelerTemplateIcon",
        ],
        followsToReferencedElements: true,
    },
};

export function templateIdAttribute(engine: Engine): string {
    return TEMPLATE_LINKS[engine].idAttribute;
}

/** The properties that unlink a replaced element from its template. */
export function unlinkedTemplateProperties(engine: Engine): Record<string, undefined> {
    return Object.fromEntries(
        TEMPLATE_LINKS[engine].elementAttributes.map((attribute) => [attribute, undefined]),
    );
}

export interface ReferencedElement {
    /** It carries the template id. */
    readonly templated: boolean;
    /** The replacement still refers to it. */
    readonly keptByReplacement: boolean;
}

export type ReferencedElementOutcome = "keep" | "unlink" | "remove";

/** What unlinking a replaced element does to a message or signal the old element referred to. */
export function referencedElementOutcome(
    engine: Engine,
    { templated, keptByReplacement }: ReferencedElement,
): ReferencedElementOutcome {
    if (!TEMPLATE_LINKS[engine].followsToReferencedElements || !templated) {
        return "keep";
    }
    return keptByReplacement ? "unlink" : "remove";
}
