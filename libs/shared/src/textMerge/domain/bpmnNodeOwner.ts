import { type XmlTag, xmlAttribute, xmlTags } from "./xmlTags";

const DI_NODES = new Set(["BPMNShape", "BPMNEdge"]);

/** A DI node answers to the element it draws, any other node to its own id. */
export const bpmnNodeOwnerId = (startTag: string): string | undefined =>
    xmlAttribute(startTag, "bpmnElement") ?? xmlAttribute(startTag, "id");

interface OwnedXmlTag {
    readonly tag: XmlTag;
    /** The nearest element around the tag with an owner id: an id-less child's lists are its owner's. */
    readonly ownerId: string | undefined;
}

/** Each tag of `text` with its owner, read in one pass. */
export function* bpmnTagsWithOwner(text: string): Generator<OwnedXmlTag> {
    const owners: (string | undefined)[] = [];
    for (const tag of xmlTags(text)) {
        if (tag.closing) owners.pop();
        const ownerId = owners[owners.length - 1];
        yield { tag, ownerId };
        if (!tag.closing && !tag.selfClosing) {
            owners.push(bpmnNodeOwnerId(tag.attributes) ?? ownerId);
        }
    }
}

function drawnElements(text: string): Map<string, string> {
    const drawn = new Map<string, string>();
    for (const { localName, attributes, closing } of xmlTags(text)) {
        if (closing || !DI_NODES.has(localName)) continue;
        const diId = xmlAttribute(attributes, "id");
        const elementId = xmlAttribute(attributes, "bpmnElement");
        if (diId !== undefined && elementId !== undefined) drawn.set(diId, elementId);
    }
    return drawn;
}

/**
 * For each side, the base id of each element it renamed, by its new id. A
 * rename keeps the id of the DI node that draws the element, so that node
 * pairs the two.
 */
export function renamedBpmnIds(base: string, sides: readonly string[]): Map<string, string>[] {
    const drawnInBase = drawnElements(base);
    return sides.map((side) => {
        const renamed = new Map<string, string>();
        for (const [diId, elementId] of drawnElements(side)) {
            const baseId = drawnInBase.get(diId);
            if (baseId !== undefined && baseId !== elementId) renamed.set(elementId, baseId);
        }
        return renamed;
    });
}
