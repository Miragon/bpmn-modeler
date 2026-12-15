import { bpmnNodeOwnerId, bpmnTagsWithOwner } from "./bpmnNodeOwner";
import { type XmlTag, xmlAttribute } from "./xmlTags";

const DATA_ASSOCIATIONS = new Set(["dataInputAssociation", "dataOutputAssociation"]);
const REFERENCE_CHILDREN = new Set(["sourceRef", "targetRef"]);
const ONLY_WHITESPACE = /^\s*$/;
const REFERENCE = /^\s*(\S+)\s*$/;

type FlowEnds = [string, (string | undefined)[]];

interface ShapesAndFlows {
    /** Each shape's own bounds, by the element it draws; a label's bounds come after them. */
    readonly bounds: Map<string, string>;
    /** Each flow with the ids of its ends; a data association's ends are its parent and its references. */
    readonly flows: FlowEnds[];
}

/** One pass over `text`, by the ids `text` gives. */
function shapesAndFlows(text: string): ShapesAndFlows {
    const bounds = new Map<string, string>();
    const flows: FlowEnds[] = [];
    let association: { flowId: string | undefined; ends: (string | undefined)[] } | undefined;
    let previous: XmlTag | undefined;
    for (const { tag, ownerId } of bpmnTagsWithOwner(text)) {
        const shape = previous;
        previous = tag;
        if (tag.localName === "Bounds") {
            if (tag.closing || shape?.localName !== "BPMNShape") continue;
            if (shape.closing || shape.selfClosing) continue;
            if (!ONLY_WHITESPACE.test(text.slice(shape.end, tag.start))) continue;
            const elementId = bpmnNodeOwnerId(shape.attributes);
            if (elementId !== undefined) bounds.set(elementId, tag.attributes.trim());
        } else if (DATA_ASSOCIATIONS.has(tag.localName)) {
            if (tag.closing && association) {
                if (association.flowId !== undefined) {
                    flows.push([association.flowId, association.ends]);
                }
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
                flows.push([flowId, [source, xmlAttribute(tag.attributes, "targetRef")]]);
            }
        }
    }
    return { bounds, flows };
}

export interface BpmnSide {
    readonly text: string;
    readonly baseIdOf: (sideId: string) => string;
}

/**
 * For each side, the flows whose source or target shape it moved from `base`,
 * by their base ids. A move rewrites the waypoints of the shape's flows, so
 * such a flow's route changed as a side effect of an edit of another element.
 */
export function flowsWithMovedEnd(base: string, sides: readonly BpmnSide[]): Set<string>[] {
    const baseBounds = shapesAndFlows(base).bounds;
    return sides.map(({ text, baseIdOf }) => {
        const side = shapesAndFlows(text);
        const movedShapes = new Set<string>();
        for (const [elementId, bounds] of side.bounds) {
            const baseId = baseIdOf(elementId);
            if ((baseBounds.get(baseId) ?? bounds) !== bounds) movedShapes.add(baseId);
        }
        const flows = new Set<string>();
        if (movedShapes.size === 0) return flows;
        for (const [flowId, ends] of side.flows) {
            if (ends.some((end) => end !== undefined && movedShapes.has(baseIdOf(end)))) {
                flows.add(baseIdOf(flowId));
            }
        }
        return flows;
    });
}
