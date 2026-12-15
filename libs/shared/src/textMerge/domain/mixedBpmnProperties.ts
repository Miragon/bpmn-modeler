import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

export type MixableBpmnProperty = "documentation" | "waypoints";

export interface MixedBpmnProperty {
    readonly elementId: string;
    readonly property: MixableBpmnProperty;
}

const PROPERTY_OF_TAG: Readonly<Record<string, MixableBpmnProperty>> = {
    documentation: "documentation",
    waypoint: "waypoints",
};

const PROPERTY_ELEMENT =
    /<(?:[\w.-]+:)?(documentation|waypoint)\b[^>]*?(?:\/>|>[\s\S]*?<\/(?:[\w.-]+:)?\1\s*>)/g;

const DI_REFERENCE = /\sbpmnElement="([^"]*)"/;
const ID = /\sid="([^"]*)"/;
const ONLY_WHITESPACE = /^\s*$/;

/** The element whose start tag encloses `offset`: a DI node stands for the element it draws. */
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
        else return (DI_REFERENCE.exec(tag) ?? ID.exec(tag))?.[1];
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
 * The documentations of an element and the waypoints of an edge that a merged
 * BPMN text holds as neither side wrote them. A line merge joins two changes of
 * one such list where they touch other lines: two documentations, of which the
 * properties panel shows the first, or a route neither side drew. A list one
 * side changed alone, or both alike, is that side's in the merge.
 */
export function mixedBpmnProperties(
    merged: string,
    { ours, theirs }: { readonly ours: string; readonly theirs: string },
): MixedBpmnProperty[] {
    const [mergedValues, oursValues, theirsValues] = [merged, ours, theirs].map(propertyValues);
    const keys = new Set([...mergedValues.keys(), ...oursValues.keys(), ...theirsValues.keys()]);
    const mixed: MixedBpmnProperty[] = [];
    for (const key of keys) {
        const value = mergedValues.get(key);
        if (value === oursValues.get(key) || value === theirsValues.get(key)) continue;
        const [property, elementId] = key.split(" ") as [MixableBpmnProperty, string];
        mixed.push({ elementId, property });
    }
    return mixed;
}
