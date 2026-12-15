const DI_REFERENCE = /\sbpmnElement="([^"]*)"/;
const ID = /\sid="([^"]*)"/;
// Starts at the literal name, not at "<", so a scan of a large model stays fast.
const DI_NODE_START_TAG = /BPMN(?:Shape|Edge)\s[^>]*>/g;

/** A DI node answers to the element it draws, any other node to its own id. */
export const bpmnNodeOwnerId = (startTag: string): string | undefined =>
    (DI_REFERENCE.exec(startTag) ?? ID.exec(startTag))?.[1];

/** The nearest element around `offset` with an id: an id-less child's lists are its owner's. */
export function bpmnNodeOwnerAt(text: string, offset: number): string | undefined {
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

function drawnElements(text: string): Map<string, string> {
    const drawn = new Map<string, string>();
    for (const [startTag] of text.matchAll(DI_NODE_START_TAG)) {
        const diId = ID.exec(startTag)?.[1];
        const elementId = DI_REFERENCE.exec(startTag)?.[1];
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
