import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

import { bpmnTagsWithOwner, drawnElement, renamedBpmnIds } from "./bpmnNodeOwner";
import type { CrossingEditSides } from "./crossingEdit";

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

interface OwnedList {
    readonly property: MixableBpmnProperty;
    readonly ownerId: string;
    readonly element: string;
}

interface BpmnLists {
    /** Each DI node's id with the element it draws. */
    readonly drawn: Map<string, string>;
    /** Each documentation and waypoint element, start tag to end tag, with its owner. */
    readonly lists: OwnedList[];
}

/** One pass: rename pairing and the lists both need every tag. */
function bpmnLists(text: string): BpmnLists {
    const drawn = new Map<string, string>();
    const lists: OwnedList[] = [];
    let open:
        { property: MixableBpmnProperty; ownerId: string | undefined; start: number } | undefined;
    const add = (
        ownerId: string | undefined,
        property: MixableBpmnProperty,
        start: number,
        end: number,
    ) => {
        if (ownerId !== undefined)
            lists.push({ property, ownerId, element: text.slice(start, end) });
    };
    for (const { tag, ownerId } of bpmnTagsWithOwner(text)) {
        const node = drawnElement(tag);
        if (node) drawn.set(...node);
        const property = PROPERTY_OF_TAG.get(tag.localName);
        if (property === undefined) continue;
        if (tag.closing) {
            if (open?.property !== property) continue;
            add(open.ownerId, property, open.start, tag.end);
            open = undefined;
        } else if (tag.selfClosing) {
            add(ownerId, property, tag.start, tag.end);
        } else {
            open ??= { property, ownerId, start: tag.start };
        }
    }
    return { drawn, lists };
}

/** Each element's documentations and each edge's waypoints, in order, by `keyOf` of its base id. */
function propertyValues(
    lists: readonly OwnedList[],
    baseIdOf: (id: string) => string,
): Map<string, string> {
    const values = new Map<string, string>();
    for (const { property, ownerId, element } of lists) {
        const key = keyOf(baseIdOf(ownerId), property);
        values.set(key, `${values.get(key) ?? ""}\n${normalizeLineEndings(element)}`);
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
 * A route the merge decided (`routesOfTheMerge`, by base id) is left out: it
 * derived it as one modeler lays it after both edits, which neither side
 * drew, or names it underived, which the gate refuses on its own.
 */
export function mixedBpmnProperties(
    merged: string,
    { base, ours, theirs }: CrossingEditSides,
    routesOfTheMerge: readonly string[],
): MixedBpmnProperty[] {
    const [mergedLists, baseLists, oursLists, theirsLists] = [merged, base, ours, theirs].map(
        bpmnLists,
    );
    const [mergedRenames, oursRenames, theirsRenames] = renamedBpmnIds(baseLists.drawn, [
        mergedLists.drawn,
        oursLists.drawn,
        theirsLists.drawn,
    ]);
    const baseIdIn = (renames: Map<string, string>) => (id: string) => renames.get(id) ?? id;
    const [mergedValues, baseValues, oursValues, theirsValues] = [
        propertyValues(mergedLists.lists, baseIdIn(mergedRenames)),
        propertyValues(baseLists.lists, (id) => id),
        propertyValues(oursLists.lists, baseIdIn(oursRenames)),
        propertyValues(theirsLists.lists, baseIdIn(theirsRenames)),
    ];
    const mergedIdOf = new Map([...mergedRenames].map(([mergedId, baseId]) => [baseId, mergedId]));
    const decided = new Set(routesOfTheMerge);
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
        if (property === "waypoints" && decided.has(elementId)) continue;
        mixed.push({ elementId: mergedIdOf.get(elementId) ?? elementId, property });
    }
    return mixed;
}
