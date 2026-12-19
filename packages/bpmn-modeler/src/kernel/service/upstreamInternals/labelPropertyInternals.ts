/**
 * The property bpmn-js 18.33's `setLabel` writes a label into, which its
 * private `getLabelAttr` decides: `name` for flow elements, participants,
 * lanes, flows and data inputs and outputs, `text` for a text annotation and,
 * for a group, `value` of its `categoryValueRef`, an element with its own id.
 * The upstream-shape test pins each.
 */

import { is } from "bpmn-js/lib/util/ModelUtil";

interface LabelledObject {
    readonly id?: unknown;
    readonly categoryValueRef?: { readonly id?: unknown };
}

const NAMED = [
    "bpmn:FlowElement",
    "bpmn:Participant",
    "bpmn:Lane",
    "bpmn:SequenceFlow",
    "bpmn:MessageFlow",
    "bpmn:DataInput",
    "bpmn:DataOutput",
];

/** The owner's id and the key a label update of `businessObject` writes; none when it writes nothing. */
export function labelPropertyOf(
    businessObject: LabelledObject,
): { readonly owner: string; readonly key: string } | undefined {
    const owner = (value: unknown) => (typeof value === "string" ? value : undefined);
    if (NAMED.some((type) => is(businessObject as never, type))) {
        const id = owner(businessObject.id);
        return id === undefined ? undefined : { owner: id, key: "name" };
    }
    if (is(businessObject as never, "bpmn:TextAnnotation")) {
        const id = owner(businessObject.id);
        return id === undefined ? undefined : { owner: id, key: "text" };
    }
    if (is(businessObject as never, "bpmn:Group")) {
        const id = owner(businessObject.categoryValueRef?.id);
        return id === undefined ? undefined : { owner: id, key: "value" };
    }
    return undefined;
}
