import { bpmnNodeOwnerId, bpmnTagsWithOwner } from "./bpmnNodeOwner";
import { type XmlTag, xmlAttribute, xmlTags } from "./xmlTags";

const DATA_ASSOCIATIONS = new Set(["dataInputAssociation", "dataOutputAssociation"]);
const REFERENCE_CHILDREN = new Set(["sourceRef", "targetRef"]);
const ONLY_WHITESPACE = /^\s*$/;
const REFERENCE = /^\s*(\S+)\s*$/;

/** Each shape's own bounds, by the element it draws; a label's bounds come after them. */
function shapeBounds(text: string, baseIdOf: (id: string) => string): Map<string, string> {
    const bounds = new Map<string, string>();
    let previous: XmlTag | undefined;
    for (const tag of xmlTags(text)) {
        const shape = previous;
        previous = tag;
        if (tag.localName !== "Bounds" || tag.closing || shape?.localName !== "BPMNShape") continue;
        if (shape.closing || shape.selfClosing) continue;
        if (!ONLY_WHITESPACE.test(text.slice(shape.end, tag.start))) continue;
        const elementId = bpmnNodeOwnerId(shape.attributes);
        if (elementId !== undefined) bounds.set(baseIdOf(elementId), tag.attributes.trim());
    }
    return bounds;
}

/** Each flow with the ids of its ends; a data association's ends are its parent and its references. */
function* flowEnds(text: string): Generator<[string, (string | undefined)[]]> {
    let association: { flowId: string | undefined; ends: (string | undefined)[] } | undefined;
    for (const { tag, ownerId } of bpmnTagsWithOwner(text)) {
        if (DATA_ASSOCIATIONS.has(tag.localName)) {
            if (tag.closing && association) {
                if (association.flowId !== undefined) yield [association.flowId, association.ends];
                association = undefined;
            } else if (!tag.closing && !tag.selfClosing && !association) {
                association = { flowId: xmlAttribute(tag.attributes, "id"), ends: [ownerId] };
            }
        } else if (tag.closing) {
            continue;
        } else if (association && REFERENCE_CHILDREN.has(tag.localName)) {
            if (tag.selfClosing || tag.attributes.trim() !== "") continue;
            const contentEnd = text.indexOf("<", tag.end);
            const reference =
                contentEnd < 0 ? undefined : REFERENCE.exec(text.slice(tag.end, contentEnd))?.[1];
            if (reference !== undefined) association.ends.push(reference);
        } else {
            const flowId = xmlAttribute(tag.attributes, "id");
            const source = xmlAttribute(tag.attributes, "sourceRef");
            if (flowId !== undefined && source !== undefined) {
                yield [flowId, [source, xmlAttribute(tag.attributes, "targetRef")]];
            }
        }
    }
}

/**
 * The flows whose source or target shape `side` moved from `base`, by their
 * base ids. A move rewrites the waypoints of the shape's flows, so such a
 * flow's route changed as a side effect of an edit of another element.
 */
export function flowsWithMovedEnd(
    side: string,
    base: string,
    baseIdOf: (sideId: string) => string,
): Set<string> {
    const baseBounds = shapeBounds(base, (id) => id);
    const movedShapes = new Set(
        [...shapeBounds(side, baseIdOf)]
            .filter(([elementId, bounds]) => (baseBounds.get(elementId) ?? bounds) !== bounds)
            .map(([elementId]) => elementId),
    );
    const flows = new Set<string>();
    if (movedShapes.size === 0) return flows;
    for (const [flowId, ends] of flowEnds(side)) {
        if (ends.some((end) => end !== undefined && movedShapes.has(baseIdOf(end)))) {
            flows.add(baseIdOf(flowId));
        }
    }
    return flows;
}
