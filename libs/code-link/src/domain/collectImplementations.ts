/**
 * Reads the diagram's implementation bindings straight off the bpmn-js model so
 * the host never has to parse the BPMN XML. bpmn-js already parsed the
 * (possibly huge) `.bpmn` to render it; this walks the elements of the
 * resulting `elementRegistry`, keeps the task types that can carry a Camunda
 * implementation, and turns each one into a cheap `(activityId, kind, reference)`
 * triple for {@link SyncActivitiesCommand}.
 */
import { isType } from "@miragon/bpmn-modeler-types/domain";
import type { ImplementationEntry } from "@miragon/bpmn-modeler-types/domain";

import { BusinessObjectLike, extractImplementation } from "./extractImplementation";

/**
 * The task types that can carry a Camunda implementation binding worth linking.
 * The single source of truth for both {@link collectImplementations} and the
 * context-pad provider, so the two never disagree about what is implementable.
 */
export const IMPLEMENTABLE_TYPES = ["bpmn:ServiceTask", "bpmn:SendTask", "bpmn:BusinessRuleTask"];

/** The minimal slice of a bpmn-js element this module reads. */
export interface RegistryElement {
    id?: string;
    businessObject?: BusinessObjectLike;
}

function isImplementable({ businessObject }: RegistryElement): boolean {
    return (
        businessObject !== undefined &&
        IMPLEMENTABLE_TYPES.some((type) => isType(businessObject, type))
    );
}

/**
 * Collects one {@link ImplementationEntry} per implementable task that carries a
 * resolvable reference. Entries are sorted by activity id so the resulting list
 * is order-stable across calls — that lets the client cheaply skip re-sending an
 * unchanged diagram and gives the persisted artifact a deterministic ordering.
 *
 * @param elements every element of bpmn-js' element registry for the live diagram.
 */
export function collectImplementations(
    elements: readonly RegistryElement[],
): ImplementationEntry[] {
    const entries: ImplementationEntry[] = [];
    for (const element of elements) {
        if (!element.id || !isImplementable(element)) {
            continue;
        }
        const implementation = extractImplementation(element.businessObject);
        if (!implementation) {
            continue;
        }
        entries.push({
            activityId: element.id,
            kind: implementation.kind,
            reference: implementation.reference,
        });
    }
    return entries.sort((a, b) => a.activityId.localeCompare(b.activityId));
}
