import { bpmnNodeOwnerAt, bpmnNodeOwnerId } from "./bpmnNodeOwner";

const SHAPE_BOUNDS =
    /<(?:[\w.-]+:)?BPMNShape\b([^>]*?)(?<!\/)>\s*<(?:[\w.-]+:)?Bounds\b([^>]*?)\/?>/g;
const FLOW_START_TAG = /<[\w.:-]+\s[^>]*\bsourceRef="[^"]*"[^>]*>/g;
const DATA_ASSOCIATION =
    /<(?:[\w.-]+:)?data(?:Input|Output)Association\b([^>]*?)(?<!\/)>([\s\S]*?)<\/(?:[\w.-]+:)?data(?:Input|Output)Association\s*>/g;
const REFERENCE_CHILD = /<(?:[\w.-]+:)?(?:sourceRef|targetRef)\s*>\s*([^<\s]+)\s*</g;
const ID = /\sid="([^"]*)"/;
const SOURCE_REF = /\ssourceRef="([^"]*)"/;
const TARGET_REF = /\stargetRef="([^"]*)"/;

/** Each shape's own bounds, by the element it draws; a label's bounds come after them. */
function shapeBounds(text: string, baseIdOf: (id: string) => string): Map<string, string> {
    const bounds = new Map<string, string>();
    for (const [, shapeAttributes, boundsAttributes] of text.matchAll(SHAPE_BOUNDS)) {
        const elementId = bpmnNodeOwnerId(shapeAttributes);
        if (elementId !== undefined) bounds.set(baseIdOf(elementId), boundsAttributes.trim());
    }
    return bounds;
}

/** Each flow with the ids of its ends; a data association's ends are its parent and its references. */
function* flowEnds(text: string): Generator<[string, (string | undefined)[]]> {
    for (const [startTag] of text.matchAll(FLOW_START_TAG)) {
        const flowId = ID.exec(startTag)?.[1];
        if (flowId !== undefined) {
            yield [flowId, [SOURCE_REF.exec(startTag)?.[1], TARGET_REF.exec(startTag)?.[1]]];
        }
    }
    for (const match of text.matchAll(DATA_ASSOCIATION)) {
        const flowId = ID.exec(match[1])?.[1];
        if (flowId !== undefined) {
            const references = [...match[2].matchAll(REFERENCE_CHILD)].map(([, id]) => id);
            yield [flowId, [bpmnNodeOwnerAt(text, match.index), ...references]];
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
