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

/** The DI node's id and the element it draws, for a `BPMNShape` or `BPMNEdge` start tag. */
export function drawnElement(
    tag: Pick<XmlTag, "localName" | "attributes"> & { readonly closing?: boolean },
): readonly [string, string] | undefined {
    if (tag.closing || !DI_NODES.has(tag.localName)) return undefined;
    const diId = xmlAttribute(tag.attributes, "id");
    const elementId = xmlAttribute(tag.attributes, "bpmnElement");
    return diId !== undefined && elementId !== undefined ? [diId, elementId] : undefined;
}

/**
 * For each side, the base id of each element it renamed, by its new id, from
 * the elements each text's DI nodes draw (`drawnElement`). A rename keeps the
 * id of the DI node that draws the element, so that node pairs the two.
 */
export function renamedBpmnIds(
    drawnInBase: ReadonlyMap<string, string>,
    drawnInSides: readonly ReadonlyMap<string, string>[],
): Map<string, string>[] {
    return drawnInSides.map((drawnInSide) => {
        const renamed = new Map<string, string>();
        for (const [diId, elementId] of drawnInSide) {
            const baseId = drawnInBase.get(diId);
            if (baseId !== undefined && baseId !== elementId) renamed.set(elementId, baseId);
        }
        return renamed;
    });
}
