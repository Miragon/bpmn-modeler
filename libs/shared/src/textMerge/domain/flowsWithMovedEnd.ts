import { bpmnNodeOwnerId } from "./bpmnNodeOwner";

const SHAPE_BOUNDS =
    /<(?:[\w.-]+:)?BPMNShape\b([^>]*?)(?<!\/)>\s*<(?:[\w.-]+:)?Bounds\b([^>]*?)\/?>/g;
const FLOW_START_TAG = /<[\w.:-]+\s[^>]*\bsourceRef="[^"]*"[^>]*>/g;
const ID = /\sid="([^"]*)"/;
const SOURCE_REF = /\ssourceRef="([^"]*)"/;
const TARGET_REF = /\stargetRef="([^"]*)"/;

/** Each shape's own bounds, by the element it draws; a label's bounds come after them. */
function shapeBounds(text: string): Map<string, string> {
    const bounds = new Map<string, string>();
    for (const [, shapeAttributes, boundsAttributes] of text.matchAll(SHAPE_BOUNDS)) {
        const elementId = bpmnNodeOwnerId(shapeAttributes);
        if (elementId !== undefined) bounds.set(elementId, boundsAttributes.trim());
    }
    return bounds;
}

/**
 * The flows whose source or target shape `side` moved from `base`. A move
 * rewrites the waypoints of the shape's flows, so such a flow's route changed
 * as a side effect of an edit of another element.
 */
export function flowsWithMovedEnd(side: string, base: string): Set<string> {
    const baseBounds = shapeBounds(base);
    const movedShapes = new Set(
        [...shapeBounds(side)]
            .filter(([elementId, bounds]) => (baseBounds.get(elementId) ?? bounds) !== bounds)
            .map(([elementId]) => elementId),
    );
    const flows = new Set<string>();
    if (movedShapes.size === 0) return flows;
    for (const [startTag] of side.matchAll(FLOW_START_TAG)) {
        const flowId = ID.exec(startTag)?.[1];
        const ends = [SOURCE_REF.exec(startTag)?.[1], TARGET_REF.exec(startTag)?.[1]];
        if (flowId !== undefined && ends.some((end) => end !== undefined && movedShapes.has(end))) {
            flows.add(flowId);
        }
    }
    return flows;
}
