import { bpmnNodeOwnerId, renamedBpmnIds } from "./bpmnNodeOwner";
import type { CrossingEditSides } from "./crossingEdit";
import { type LineAlignment, lineChanges } from "./lineMerge";
import { xmlAttribute } from "./xmlTags";

type LineShape = "open" | "close" | "whole" | "other";

const CLOSING_TAG_AT_END = /<\/[\w.:-]+>$/;

function shapeOf(line: string): LineShape {
    const text = line.trim();
    if (text.startsWith("</")) return "close";
    // The last line of a text that runs over several lines, such as a script.
    if (!text.startsWith("<")) return CLOSING_TAG_AT_END.test(text) ? "close" : "other";
    if (text.startsWith("<?") || text.startsWith("<!")) return "other";
    return text.endsWith("/>") || text.includes("</") ? "whole" : "open";
}

const DEFINITIONS = /^<([\w.-]+:)?definitions[\s>]/;

const DRAWING = /^<([\w.-]+:)?(BPMNShape|BPMNEdge|BPMNPlane)\s/;

interface OpenNode {
    readonly elementId?: string;
    /** The element block the node's lines belong to; -1 in the definitions. */
    readonly block: number;
}

interface LineOwnership {
    readonly lines: readonly string[];
    /** The element each line belongs to, by line index. */
    readonly owners: readonly (string | undefined)[];
    /** The block each line belongs to, by line index; -1 for none. */
    readonly blockOf: readonly number[];
    /** The element of each block. */
    readonly blockOwners: readonly string[];
    /** Each DI node's id with the element it draws. */
    readonly drawn: ReadonlyMap<string, string>;
}

/**
 * Each line's element and block, by one rule: a DI node belongs to the
 * element it draws, a child without an id to its owner and its block, the
 * definitions to none. A child with an id starts a block of its own, so
 * reordered children leave their parent's blocks alike, and an element has
 * a block for its semantic node and one for each DI node. It reads one
 * element per line, as our modeler writes a model; a file in another layout
 * may name an owner or none.
 */
function lineOwnership(text: string): LineOwnership {
    const lines = text.split(/\r?\n/);
    const owners: (string | undefined)[] = [];
    const blockOf: number[] = [];
    const blockOwners: string[] = [];
    const drawn = new Map<string, string>();
    const nodeOpenedBy = (tag: string, parent: OpenNode): OpenNode => {
        if (DEFINITIONS.test(tag)) return { block: -1 };
        const elementId = bpmnNodeOwnerId(tag);
        if (elementId === undefined) return parent;
        const diId = DRAWING.test(tag) ? xmlAttribute(tag, "id") : undefined;
        if (diId !== undefined) drawn.set(diId, elementId);
        blockOwners.push(elementId);
        return { elementId, block: blockOwners.length - 1 };
    };
    // The root stays: a close without its open must not empty the stack.
    const open: OpenNode[] = [{ block: -1 }];
    for (const line of lines) {
        const parent = open[open.length - 1];
        const shape = shapeOf(line);
        const node =
            shape === "open" || shape === "whole" ? nodeOpenedBy(line.trim(), parent) : parent;
        owners.push(node.elementId);
        blockOf.push(node.block);
        if (shape === "open") open.push(node);
        if (shape === "close" && open.length > 1) open.pop();
    }
    return { lines, owners, blockOf, blockOwners, drawn };
}

/** The blocks of each of `elementIds`, each block's lines joined. */
function blocksOf(
    ownership: LineOwnership,
    elementIds: ReadonlySet<string>,
): Map<string, string[]> {
    const blockLines = new Map<number, string[]>();
    ownership.blockOf.forEach((block, index) => {
        if (block < 0 || !elementIds.has(ownership.blockOwners[block])) return;
        const lines = blockLines.get(block) ?? [];
        lines.push(ownership.lines[index]);
        blockLines.set(block, lines);
    });
    const blocks = new Map<string, string[]>();
    for (const [block, lines] of blockLines) {
        const elementId = ownership.blockOwners[block];
        blocks.set(elementId, [...(blocks.get(elementId) ?? []), lines.join("\n")]);
    }
    return blocks;
}

function sameBlocks(base: readonly string[] = [], edited: readonly string[] = []): boolean {
    if (base.length !== edited.length) return false;
    const sortedEdited = [...edited].sort();
    return [...base].sort().every((block, index) => block === sortedEdited[index]);
}

interface ChangedLines {
    readonly before: LineOwnership;
    readonly after: LineOwnership;
    /** The elements on the changed lines, in diff order. */
    readonly ids: ReadonlySet<string>;
}

function elementsOnChangedLines(
    before: string,
    after: string,
    ownershipOf: (text: string) => LineOwnership = lineOwnership,
    alignment: LineAlignment = "myers",
): ChangedLines | undefined {
    const changes = lineChanges(before, after, alignment);
    if (!changes) return undefined;
    const beforeOwnership = ownershipOf(before);
    const afterOwnership = ownershipOf(after);
    const ids = new Set<string>();
    const add = (elementId: string | undefined) => {
        if (elementId !== undefined) ids.add(elementId);
    };
    let shift = 0;
    for (const { line, removed, added } of changes) {
        const start = line - 1;
        removed.forEach((_line, offset) => add(beforeOwnership.owners[start + offset]));
        added.forEach((_line, offset) => add(afterOwnership.owners[start + shift + offset]));
        shift += added.length - removed.length;
    }
    return { before: beforeOwnership, after: afterOwnership, ids };
}

/**
 * The ids of the elements an edit changed from `base` to `edited`, in
 * document order, or `undefined` past the line diff's bound. A line diff
 * shows a moved block as changed lines, so an element counts only where its
 * own blocks differ, in whatever order they stand.
 */
export function bpmnElementIdsChangedBetween(
    base: string,
    edited: string,
    alignment: LineAlignment = "myers",
): string[] | undefined {
    const changed = elementsOnChangedLines(base, edited, lineOwnership, alignment);
    if (!changed) return undefined;
    const baseBlocks = blocksOf(changed.before, changed.ids);
    const editedBlocks = blocksOf(changed.after, changed.ids);
    return [...changed.ids].filter(
        (elementId) => !sameBlocks(baseBlocks.get(elementId), editedBlocks.get(elementId)),
    );
}

const reversed = (renames: ReadonlyMap<string, string>) =>
    new Map([...renames].map(([sideId, baseId]) => [baseId, sideId]));

/**
 * The elements a merged text holds as neither side made them, by the id the
 * merged text gives them. A line merge aligns lines, not elements: where a
 * side moved a block whose lines its neighbours repeat (two tasks of one job
 * type), the other side's change can land in a neighbour, and the element it
 * was made in loses it. So each element that only one side changed must be
 * as that side made it, and each that neither changed as the document has
 * it; an element both changed is left to the other rules. Each element is
 * read by its base id, which a renamed element's DI node keeps (a shape, an
 * edge or a plane). An element the base lacks counts where a DI node of
 * its own draws it, so it is new; else it may be renamed, and is left out.
 * Nothing past the line diff's bound, which the merge has already passed.
 */
export function elementsMisplacedByMerge(
    merged: string,
    { base, ours, theirs }: CrossingEditSides,
    alignment: LineAlignment = "myers",
): string[] {
    const read = new Map<string, LineOwnership>();
    const ownershipOf = (text: string) => {
        const ownership = read.get(text) ?? lineOwnership(text);
        read.set(text, ownership);
        return ownership;
    };
    const byEdit = elementsOnChangedLines(base, ours, ownershipOf, alignment);
    const byChange = elementsOnChangedLines(base, theirs, ownershipOf, alignment);
    const byMerge = elementsOnChangedLines(theirs, merged, ownershipOf, alignment);
    if (!byEdit || !byChange || !byMerge) return [];
    const [oursRenames, theirsRenames, mergedRenames] = renamedBpmnIds(byEdit.before.drawn, [
        byEdit.after.drawn,
        byChange.after.drawn,
        byMerge.after.drawn,
    ]);
    const baseIds = new Set<string>();
    for (const id of byEdit.ids) baseIds.add(oursRenames.get(id) ?? id);
    for (const id of byChange.ids) baseIds.add(theirsRenames.get(id) ?? id);
    for (const id of byMerge.ids) baseIds.add(mergedRenames.get(id) ?? theirsRenames.get(id) ?? id);
    if (baseIds.size === 0) return [];
    const readSide = (ownership: LineOwnership, renames: ReadonlyMap<string, string>) => {
        const idOf = reversed(renames);
        const sideId = (baseId: string) => idOf.get(baseId) ?? baseId;
        const blocks = blocksOf(ownership, new Set([...baseIds].map(sideId)));
        const drawnIds = new Set(ownership.drawn.values());
        return {
            sideId,
            blocks: (baseId: string) => blocks.get(sideId(baseId)),
            draws: (baseId: string) => drawnIds.has(sideId(baseId)),
        };
    };
    const baseSide = readSide(byEdit.before, new Map());
    const oursSide = readSide(byEdit.after, oursRenames);
    const theirsSide = readSide(byChange.after, theirsRenames);
    const mergedSide = readSide(byMerge.after, mergedRenames);
    return [...baseIds].flatMap((baseId) => {
        const baseBlocks = baseSide.blocks(baseId);
        const oursBlocks = oursSide.blocks(baseId);
        const theirsBlocks = theirsSide.blocks(baseId);
        const oursChanged = !sameBlocks(baseBlocks, oursBlocks);
        const theirsChanged = !sameBlocks(baseBlocks, theirsBlocks);
        if (oursChanged && theirsChanged) return [];
        if (!baseBlocks && !(oursChanged ? oursSide : theirsSide).draws(baseId)) return [];
        const made = oursChanged ? oursBlocks : theirsBlocks;
        return sameBlocks(made, mergedSide.blocks(baseId)) ? [] : [mergedSide.sideId(baseId)];
    });
}
