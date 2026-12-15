import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

import { bpmnNodeOwnerId } from "./bpmnNodeOwner";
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

/** The nearest element around `offset` with an id: an id-less child's lists are its owner's. */
function ownerAt(text: string, offset: number): string | undefined {
    let depth = 0;
    let cursor = offset;
    while (cursor > 0) {
        const start = text.lastIndexOf("<", cursor - 1);
        if (start === -1) return undefined;
        cursor = start;
        const tag = text.slice(start, text.indexOf(">", start) + 1);
        if (tag.startsWith("<?") || tag.startsWith("<!") || tag.endsWith("/>")) continue;
        if (tag.startsWith("</")) depth++;
        else if (depth > 0) depth--;
        else {
            const owner = bpmnNodeOwnerId(tag);
            if (owner !== undefined) return owner;
        }
    }
    return undefined;
}

const keyOf = (elementId: string, property: MixableBpmnProperty) => `${property} ${elementId}`;

/** Each element's documentations and each edge's waypoints, in order, by `keyOf`. */
function propertyValues(text: string): Map<string, string> {
    const values = new Map<string, string>();
    let elementId: string | undefined;
    let previousEnd = -1;
    for (const match of text.matchAll(PROPERTY_ELEMENT)) {
        // A sibling right after the previous one has its owner: an edge's waypoints are walked once.
        if (previousEnd < 0 || !ONLY_WHITESPACE.test(text.slice(previousEnd, match.index))) {
            elementId = ownerAt(text, match.index);
        }
        previousEnd = match.index + match[0].length;
        if (elementId === undefined) continue;
        const key = keyOf(elementId, PROPERTY_OF_TAG[match[1]]);
        values.set(key, `${values.get(key) ?? ""}\n${normalizeLineEndings(match[0])}`);
    }
    return values;
}

/**
 * The documentations of an element and the waypoints of an edge that both
 * sides changed and a merged BPMN text holds as neither wrote them. A line
 * merge joins two changes of one such list where they touch other lines: two
 * documentations, of which the properties panel shows the first, or a route
 * neither side drew. A list is read by the id its element has in each text, so
 * a list one side renamed and the other changed counts as changed by one side.
 * A route that a side changed with a move of the flow's source or target is
 * left out: the two sides edited different elements.
 */
export function mixedBpmnProperties(
    merged: string,
    { base, ours, theirs }: CrossingEditSides,
): MixedBpmnProperty[] {
    const [mergedValues, baseValues, oursValues, theirsValues] = [merged, base, ours, theirs].map(
        propertyValues,
    );
    let movedEnds: Set<string>[] | undefined;
    const routeFollowedAMove = (flowId: string) => {
        movedEnds ??= [ours, theirs].map((side) => flowsWithMovedEnd(side, base));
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
        mixed.push({ elementId, property });
    }
    return mixed;
}
