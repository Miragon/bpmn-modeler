import { bpmnNodeOwnerId, renamedBpmnIds } from "./bpmnNodeOwner";
import type { CrossingEditSides } from "./crossingEdit";
import { lineChanges } from "./lineMerge";
import { withTextReadings } from "./textReading";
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

const PLANE = /^<([\w.-]+:)?BPMNPlane\s/;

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
    /** Each block's part of its element: `node`, or a DI node's `di:` and id. */
    readonly blockParts: readonly string[];
    /** Each DI node's id with the element it draws. */
    readonly drawn: ReadonlyMap<string, string>;
    /** The elements a shape or an edge draws; a plane draws the canvas, not an element on it. */
    readonly onCanvas: ReadonlySet<string>;
    /** Each element's nearest enclosing element, where it has one. */
    readonly parentOf: ReadonlyMap<string, string>;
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
    const blockParts: string[] = [];
    const drawn = new Map<string, string>();
    const onCanvas = new Set<string>();
    const parentOf = new Map<string, string>();
    const nodeOpenedBy = (tag: string, parent: OpenNode): OpenNode => {
        if (DEFINITIONS.test(tag)) return { block: -1 };
        const elementId = bpmnNodeOwnerId(tag);
        if (elementId === undefined) return parent;
        const drawing = DRAWING.test(tag);
        const diId = drawing ? xmlAttribute(tag, "id") : undefined;
        if (diId !== undefined) drawn.set(diId, elementId);
        if (drawing && !PLANE.test(tag)) onCanvas.add(elementId);
        if (!drawing && parent.elementId !== undefined && !parentOf.has(elementId)) {
            parentOf.set(elementId, parent.elementId);
        }
        blockOwners.push(elementId);
        blockParts.push(drawing ? `di:${diId ?? ""}` : "node");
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
    return { lines, owners, blockOf, blockOwners, blockParts, drawn, onCanvas, parentOf };
}

/** An element's blocks by their part (`blockParts`), each block's lines joined. */
type ElementBlocks = ReadonlyMap<string, readonly string[]>;

/** The blocks of each of `elementIds`. */
function blocksOf(
    ownership: LineOwnership,
    elementIds: ReadonlySet<string>,
): Map<string, ElementBlocks> {
    const blockLines = new Map<number, string[]>();
    ownership.blockOf.forEach((block, index) => {
        if (block < 0 || !elementIds.has(ownership.blockOwners[block])) return;
        const lines = blockLines.get(block) ?? [];
        lines.push(ownership.lines[index]);
        blockLines.set(block, lines);
    });
    const blocks = new Map<string, Map<string, string[]>>();
    for (const [block, lines] of blockLines) {
        const elementId = ownership.blockOwners[block];
        const part = ownership.blockParts[block];
        const parts = blocks.get(elementId) ?? new Map<string, string[]>();
        parts.set(part, [...(parts.get(part) ?? []), lines.join("\n")]);
        blocks.set(elementId, parts);
    }
    return blocks;
}

const allBlocks = (blocks: ElementBlocks | undefined): string[] | undefined =>
    blocks && [...blocks.values()].flat();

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
): ChangedLines | undefined {
    const changes = lineChanges(before, after);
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
 * The nearest of `elementId` and the elements around it that either text
 * draws on the canvas, else `elementId`: the element the user sees.
 */
function drawnOwnerOf(elementId: string, { before, after }: ChangedLines): string {
    const { parentOf } = before.parentOf.has(elementId) ? before : after;
    for (let id: string | undefined = elementId; id !== undefined; id = parentOf.get(id)) {
        if (before.onCanvas.has(id) || after.onCanvas.has(id)) return id;
    }
    return elementId;
}

/**
 * The ids of the elements an edit changed from `base` to `edited`, in
 * document order, or `undefined` past the line diff's bound. A line diff
 * shows a moved block as changed lines, so an element counts only where its
 * own blocks differ, in whatever order they stand. A change inside a child no
 * DI node draws, such as an event definition, counts for the drawn element
 * around it (`drawnOwnerOf`).
 */
export function bpmnElementIdsChangedBetween(base: string, edited: string): string[] | undefined {
    return withTextReadings(() => elementIdsChangedBetween(base, edited));
}

function elementIdsChangedBetween(base: string, edited: string): string[] | undefined {
    const changed = elementsOnChangedLines(base, edited);
    if (!changed) return undefined;
    const baseBlocks = blocksOf(changed.before, changed.ids);
    const editedBlocks = blocksOf(changed.after, changed.ids);
    const changedIds = [...changed.ids].filter(
        (elementId) =>
            !sameBlocks(
                allBlocks(baseBlocks.get(elementId)),
                allBlocks(editedBlocks.get(elementId)),
            ),
    );
    return [...new Set(changedIds.map((elementId) => drawnOwnerOf(elementId, changed)))];
}

/**
 * Whether the merge holds a part of an element as the side that changed it
 * made it, or as both made it alike. A part both changed otherwise is left to
 * the other rules, unless one of them deleted it and the merge holds it: the
 * deletion is lost. A merge without it may hold a rename no DI node pairs.
 */
function partKeptAsMade(
    base: readonly string[] | undefined,
    ours: readonly string[] | undefined,
    theirs: readonly string[] | undefined,
    merged: readonly string[] | undefined,
): boolean {
    const theirsChanged = !sameBlocks(base, theirs);
    if (!sameBlocks(base, ours) && theirsChanged && !sameBlocks(ours, theirs)) {
        return !ours === !theirs || !merged;
    }
    return sameBlocks(theirsChanged ? theirs : ours, merged);
}

const reversed = (renames: ReadonlyMap<string, string>) =>
    new Map([...renames].map(([sideId, baseId]) => [baseId, sideId]));

/**
 * The elements a merged text holds as neither side made them, by the id the
 * merged text gives them. A line merge aligns lines, not elements: where a
 * side moved a block whose lines its neighbours repeat (two tasks of one job
 * type), the other side's change can land in a neighbour, and the element it
 * was made in loses it. So each part of an element, its node and each DI
 * node apart, must be as the side that changed it made it, as both made it
 * where both changed it alike, and as the document has it where neither did
 * (`partKeptAsMade`). Each element is read by its base id, which a renamed
 * element's DI node keeps (a shape, an edge or a plane). An element the base
 * lacks counts where a DI node of its own draws it, so it is new; else it
 * may be renamed, and is left out.
 * Nothing past the line diff's bound, which the merge has already passed.
 */
export function elementsMisplacedByMerge(merged: string, sides: CrossingEditSides): string[] {
    return withTextReadings(() => misplacedByMerge(merged, sides));
}

function misplacedByMerge(merged: string, { base, ours, theirs }: CrossingEditSides): string[] {
    const read = new Map<string, LineOwnership>();
    const ownershipOf = (text: string) => {
        const ownership = read.get(text) ?? lineOwnership(text);
        read.set(text, ownership);
        return ownership;
    };
    const byEdit = elementsOnChangedLines(base, ours, ownershipOf);
    const byChange = elementsOnChangedLines(base, theirs, ownershipOf);
    const byMerge = elementsOnChangedLines(theirs, merged, ownershipOf);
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
        const sides = [baseSide, oursSide, theirsSide, mergedSide].map((side) =>
            side.blocks(baseId),
        );
        const [baseBlocks, oursBlocks, theirsBlocks, mergedBlocks] = sides;
        const addedAndDrawn = [oursSide, theirsSide].some(
            (side, index) => sides[index + 1] !== undefined && side.draws(baseId),
        );
        if (!baseBlocks && !addedAndDrawn) return [];
        const parts = new Set(sides.flatMap((blocks) => [...(blocks?.keys() ?? [])]));
        const kept = [...parts].every((part) =>
            partKeptAsMade(
                baseBlocks?.get(part),
                oursBlocks?.get(part),
                theirsBlocks?.get(part),
                mergedBlocks?.get(part),
            ),
        );
        return kept ? [] : [mergedSide.sideId(baseId)];
    });
}
