import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

import { bpmnTagsWithOwner, renamedBpmnIds } from "./bpmnNodeOwner";
import type { CrossingEditSides } from "./crossingEdit";
import { flowsWithMovedEnd } from "./flowsWithMovedEnd";

export type MixableBpmnProperty = "documentation" | "waypoints";

export interface MixedBpmnProperty {
    readonly elementId: string;
    readonly property: MixableBpmnProperty;
}

const PROPERTY_OF_TAG = new Map<string, MixableBpmnProperty>([
    ["documentation", "documentation"],
    ["waypoint", "waypoints"],
]);

const keyOf = (elementId: string, property: MixableBpmnProperty) => `${property} ${elementId}`;

interface PropertyElement {
    readonly property: MixableBpmnProperty;
    readonly ownerId: string | undefined;
    readonly start: number;
    readonly end: number;
}

/** Each documentation and waypoint element, from its start tag to the end tag that closes it. */
function* propertyElements(text: string): Generator<PropertyElement> {
    let open: Omit<PropertyElement, "end"> | undefined;
    for (const { tag, ownerId } of bpmnTagsWithOwner(text)) {
        const property = PROPERTY_OF_TAG.get(tag.localName);
        if (property === undefined) continue;
        if (tag.closing) {
            if (open?.property !== property) continue;
            yield { ...open, end: tag.end };
            open = undefined;
        } else if (tag.selfClosing) {
            yield { property, ownerId, start: tag.start, end: tag.end };
        } else {
            open ??= { property, ownerId, start: tag.start };
        }
    }
}

/** Each element's documentations and each edge's waypoints, in order, by `keyOf` of its base id. */
function propertyValues(text: string, baseIdOf: (id: string) => string): Map<string, string> {
    const values = new Map<string, string>();
    for (const { property, ownerId, start, end } of propertyElements(text)) {
        if (ownerId === undefined) continue;
        const key = keyOf(baseIdOf(ownerId), property);
        const element = normalizeLineEndings(text.slice(start, end));
        values.set(key, `${values.get(key) ?? ""}\n${element}`);
    }
    return values;
}

/**
 * The documentations of an element and the waypoints of an edge that both
 * sides changed and a merged BPMN text holds as neither wrote them, by the id
 * the merged text gives the element. A line merge joins two changes of one
 * such list where they touch other lines: two documentations, of which the
 * properties panel shows the first, or a route neither side drew. A list is
 * read under the element's base id, which a renamed element's DI node keeps.
 * A route that a side changed with a move of the flow's source or target is
 * left out: the two sides edited different elements.
 */
export function mixedBpmnProperties(
    merged: string,
    { base, ours, theirs }: CrossingEditSides,
): MixedBpmnProperty[] {
    const [mergedRenames, oursRenames, theirsRenames] = renamedBpmnIds(base, [
        merged,
        ours,
        theirs,
    ]);
    const baseIdIn = (renames: Map<string, string>) => (id: string) => renames.get(id) ?? id;
    const [mergedValues, baseValues, oursValues, theirsValues] = [
        propertyValues(merged, baseIdIn(mergedRenames)),
        propertyValues(base, (id) => id),
        propertyValues(ours, baseIdIn(oursRenames)),
        propertyValues(theirs, baseIdIn(theirsRenames)),
    ];
    const mergedIdOf = new Map([...mergedRenames].map(([mergedId, baseId]) => [baseId, mergedId]));
    let movedEnds: Set<string>[] | undefined;
    const routeFollowedAMove = (flowId: string) => {
        movedEnds ??= [
            flowsWithMovedEnd(ours, base, baseIdIn(oursRenames)),
            flowsWithMovedEnd(theirs, base, baseIdIn(theirsRenames)),
        ];
        return movedEnds.some((flows) => flows.has(flowId));
    };
    const keys = new Set([...mergedValues.keys(), ...oursValues.keys(), ...theirsValues.keys()]);
    const mixed: MixedBpmnProperty[] = [];
    for (const key of keys) {
        const [baseValue, ourValue, theirValue] = [baseValues, oursValues, theirsValues].map(
            (values) => values.get(key),
        );
        if (ourValue === baseValue || theirValue === baseValue) continue;
        const value = mergedValues.get(key);
        if (value === ourValue || value === theirValue) continue;
        const [property, elementId] = key.split(" ") as [MixableBpmnProperty, string];
        if (property === "waypoints" && routeFollowedAMove(elementId)) continue;
        mixed.push({ elementId: mergedIdOf.get(elementId) ?? elementId, property });
    }
    return mixed;
}
