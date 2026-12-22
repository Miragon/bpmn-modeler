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

/** A property a command writes: the object that has it, and its key there. */
export interface WrittenProperty {
    readonly holder: Record<string, unknown>;
    readonly key: string;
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

/** Where a label update of `businessObject` writes the text; none when it writes nothing. */
export function labelTextOf(businessObject: LabelledObject): WrittenProperty | undefined {
    const isA = (type: string) => is(businessObject as never, type);
    const holder = isA("bpmn:Group") ? businessObject.categoryValueRef : businessObject;
    const key = NAMED.some(isA)
        ? "name"
        : isA("bpmn:TextAnnotation")
          ? "text"
          : isA("bpmn:Group")
            ? "value"
            : undefined;
    return holder && key ? { holder: holder as Record<string, unknown>, key } : undefined;
}

/** The owner's id and the key a label update of `businessObject` writes; none when it writes nothing. */
export function labelPropertyOf(
    businessObject: LabelledObject,
): { readonly owner: string; readonly key: string } | undefined {
    const { holder, key } = labelTextOf(businessObject) ?? {};
    return key && typeof holder?.id === "string" ? { owner: holder.id, key } : undefined;
}
