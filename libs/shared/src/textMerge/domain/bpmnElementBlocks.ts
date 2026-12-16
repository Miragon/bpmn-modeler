import { bpmnNodeOwnerId, drawnElement, renamedBpmnIds } from "./bpmnNodeOwner";
import type { CrossingEditSides } from "./crossingEdit";
import { lineChanges } from "./lineMerge";
import { xmlTags } from "./xmlTags";

type LineShape = "open" | "close" | "whole" | "other";

function shapeOf(line: string): LineShape {
    const text = line.trim();
    if (text.startsWith("</")) return "close";
    if (!text.startsWith("<") || text.startsWith("<?") || text.startsWith("<!")) return "other";
    return text.endsWith("/>") || text.includes("</") ? "whole" : "open";
}

const DEFINITIONS = /^<([\w.-]+:)?definitions[\s>]/;

const isDefinitions = (line: string) => DEFINITIONS.test(line.trim());

interface ElementBlock {
    readonly elementId: string;
    readonly lines: string[];
}

interface OpenNode {
    /** The block of the element the node belongs to; none in the definitions. */
    readonly block?: ElementBlock;
    /** Set on the element's own node, whose end ends its block. */
    readonly startsBlock?: boolean;
}

interface LineOwnership {
    /** The element each line belongs to, by line index. */
    readonly owners: readonly (string | undefined)[];
    /** Each element's own blocks, its semantic node and its DI node. */
    readonly blocks: ReadonlyMap<string, readonly string[]>;
}

function nodeOpenedBy(line: string, parent: OpenNode): OpenNode {
    if (isDefinitions(line)) return {};
    const elementId = bpmnNodeOwnerId(line);
    if (elementId !== undefined) return { block: { elementId, lines: [line] }, startsBlock: true };
    parent.block?.lines.push(line);
    return { block: parent.block };
}

/**
 * Each line's element and each element's blocks, by one rule: a DI node
 * belongs to the element it draws, a child without an id to its owner and its
 * block, the definitions to none. A child with an id starts a block of its
 * own, so reordered children leave their parent's blocks alike.
 */
function lineOwnership(lines: readonly string[]): LineOwnership {
    const owners: (string | undefined)[] = [];
    const blocks = new Map<string, string[]>();
    const end = (node: OpenNode) => {
        if (!node.startsBlock || !node.block) return;
        const { elementId, lines: blockLines } = node.block;
        blocks.set(elementId, [...(blocks.get(elementId) ?? []), blockLines.join("\n")]);
    };
    // The root stays: a close without its open must not empty the stack.
    const open: OpenNode[] = [{}];
    for (const line of lines) {
        const parent = open[open.length - 1];
        const shape = shapeOf(line);
        if (shape === "open" || shape === "whole") {
            const node = nodeOpenedBy(line, parent);
            owners.push(node.block?.elementId);
            if (shape === "open") open.push(node);
            else end(node);
        } else {
            parent.block?.lines.push(line);
            owners.push(parent.block?.elementId);
        }
        if (shape === "close" && open.length > 1) open.pop();
        if (shape === "close") end(parent);
    }
    return { owners, blocks };
}

function sameBlocks(base: readonly string[] = [], edited: readonly string[] = []): boolean {
    if (base.length !== edited.length) return false;
    const sortedEdited = [...edited].sort();
    return [...base].sort().every((block, index) => block === sortedEdited[index]);
}

/**
 * The ids of the elements an edit changed from `base` to `edited`, in
 * document order, or `undefined` past the line diff's bound. It reads one
 * element per line, as our modeler writes a model; a file in another layout
 * may name an owner or none. A line diff shows a moved block as changed
 * lines, so an element counts only where its own blocks differ, in whatever
 * order they stand.
 */
export function bpmnElementIdsChangedBetween(base: string, edited: string): string[] | undefined {
    const changes = lineChanges(base, edited);
    if (!changes) return undefined;
    const baseOwnership = lineOwnership(base.split(/\r?\n/));
    const editedOwnership = lineOwnership(edited.split(/\r?\n/));
    const ids: (string | undefined)[] = [];
    let shift = 0;
    for (const { line, removed, added } of changes) {
        const start = line - 1;
        removed.forEach((_line, offset) => ids.push(baseOwnership.owners[start + offset]));
        added.forEach((_line, offset) => ids.push(editedOwnership.owners[start + shift + offset]));
        shift += added.length - removed.length;
    }
    return [...new Set(ids)].filter(
        (elementId): elementId is string =>
            elementId !== undefined &&
            !sameBlocks(baseOwnership.blocks.get(elementId), editedOwnership.blocks.get(elementId)),
    );
}

function drawnElements(text: string): Map<string, string> {
    const drawn = new Map<string, string>();
    for (const tag of xmlTags(text)) {
        const node = drawnElement(tag);
        if (node) drawn.set(...node);
    }
    return drawn;
}

/**
 * The elements a merged text changes against the document that the page's
 * edit did not change against its base, by the id the merged text gives them.
 * A line merge aligns lines, not elements: where a side moved a block whose
 * lines its neighbours repeat (two tasks of one job type), the other side's
 * change can land in a neighbour, and the element it was made in loses it.
 * Each element that comes out changed must be one the edit changed. Both are
 * compared by the element's base id, which a renamed element's DI node keeps.
 * Nothing past the line diff's bound, which the merge has already passed.
 */
export function elementsChangedBeyondEdit(
    merged: string,
    { base, ours, theirs }: CrossingEditSides,
): string[] {
    const changedByEdit = bpmnElementIdsChangedBetween(base, ours);
    const changedByMerge = bpmnElementIdsChangedBetween(theirs, merged);
    if (!changedByEdit || !changedByMerge?.length) return [];
    const edited = new Set(changedByEdit);
    const beyond = changedByMerge.filter((id) => !edited.has(id));
    if (beyond.length === 0) return [];
    const [mergedRenames, oursRenames, theirsRenames] = renamedBpmnIds(drawnElements(base), [
        drawnElements(merged),
        drawnElements(ours),
        drawnElements(theirs),
    ]);
    const editedBaseIds = new Set(changedByEdit.map((id) => oursRenames.get(id) ?? id));
    return beyond.filter(
        (id) => !editedBaseIds.has(mergedRenames.get(id) ?? theirsRenames.get(id) ?? id),
    );
}
