import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

import { bpmnNodeOwnerAt, renamedBpmnIds } from "./bpmnNodeOwner";
import type { CrossingEditSides } from "./crossingEdit";
import { flowsWithMovedEnd } from "./flowsWithMovedEnd";

export type MixableBpmnProperty = "documentation" | "waypoints";

export interface MixedBpmnProperty {
    readonly elementId: string;
    readonly property: MixableBpmnProperty;
}

const PROPERTY_OF_TAG: Readonly<Record<string, MixableBpmnProperty>> = {
    documentation: "documentation",
    waypoint: "waypoints",
};

const TAGS = Object.keys(PROPERTY_OF_TAG).join("|");
const PROPERTY_ELEMENT = new RegExp(
    `<(?:[\\w.-]+:)?(${TAGS})\\b[^>]*?(?:\\/>|>[\\s\\S]*?<\\/(?:[\\w.-]+:)?\\1\\s*>)`,
    "g",
);

const ONLY_WHITESPACE = /^\s*$/;

const keyOf = (elementId: string, property: MixableBpmnProperty) => `${property} ${elementId}`;

/** Each element's documentations and each edge's waypoints, in order, by `keyOf` of its base id. */
function propertyValues(text: string, baseIdOf: (id: string) => string): Map<string, string> {
    const values = new Map<string, string>();
    let elementId: string | undefined;
    let previousEnd = -1;
    for (const match of text.matchAll(PROPERTY_ELEMENT)) {
        // A sibling right after the previous one has its owner: an edge's waypoints are walked once.
        if (previousEnd < 0 || !ONLY_WHITESPACE.test(text.slice(previousEnd, match.index))) {
            elementId = bpmnNodeOwnerAt(text, match.index);
        }
        previousEnd = match.index + match[0].length;
        if (elementId === undefined) continue;
        const key = keyOf(baseIdOf(elementId), PROPERTY_OF_TAG[match[1]]);
        values.set(key, `${values.get(key) ?? ""}\n${normalizeLineEndings(match[0])}`);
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
