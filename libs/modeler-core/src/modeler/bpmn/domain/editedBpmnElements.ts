import { lineChanges } from "@miragon/bpmn-modeler-shared";
import { decodeXmlEntities } from "@miragon/bpmn-modeler-types/domain";

import { EditedElement } from "../../../editorSession/domain/documentWrite";

type LineShape = "open" | "close" | "whole" | "other";

function shapeOf(line: string): LineShape {
    const text = line.trim();
    if (text.startsWith("</")) return "close";
    if (!text.startsWith("<") || text.startsWith("<?") || text.startsWith("<!")) return "other";
    return text.endsWith("/>") || text.includes("</") ? "whole" : "open";
}

function attribute(line: string, name: string): string | undefined {
    return new RegExp(`\\s${name}="([^"]*)"`).exec(line)?.[1];
}

const DEFINITIONS = /^<([\w.-]+:)?definitions[\s>]/;

const isDefinitions = (line: string) => DEFINITIONS.test(line.trim());

/** A DI node answers to the element it draws, any other node to its own id. */
const ownId = (line: string) => attribute(line, "bpmnElement") ?? attribute(line, "id");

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
    const elementId = ownId(line);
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

function nameOf(elementId: string, texts: readonly (readonly string[])[]): string | undefined {
    const idAttribute = ` id="${elementId}"`;
    for (const lines of texts) {
        const line = lines.find((candidate) => candidate.includes(idAttribute));
        const name = line && attribute(line, "name");
        if (name !== undefined) return decodeXmlEntities(name);
    }
    return undefined;
}

/**
 * The elements an edit changed from `base` to `edited`, in document order,
 * each named as the user knew it when editing: as `base` names it, else, for
 * an element the edit added, as `edited` does. It reads one element
 * per line, as our modeler writes a model; a file in another layout may name
 * an owner or none. A line diff shows a moved block as changed lines, so an
 * element counts only where its own blocks differ, in whatever order they
 * stand. Nothing past the line diff's bound.
 */
export function bpmnElementsEditedBetween(base: string, edited: string): EditedElement[] {
    const changes = lineChanges(base, edited);
    if (!changes) return [];
    const baseLines = base.split(/\r?\n/);
    const editedLines = edited.split(/\r?\n/);
    const baseOwnership = lineOwnership(baseLines);
    const editedOwnership = lineOwnership(editedLines);
    const ids: (string | undefined)[] = [];
    let shift = 0;
    for (const { line, removed, added } of changes) {
        const start = line - 1;
        removed.forEach((_line, offset) => ids.push(baseOwnership.owners[start + offset]));
        added.forEach((_line, offset) => ids.push(editedOwnership.owners[start + shift + offset]));
        shift += added.length - removed.length;
    }
    const candidates = [...new Set(ids)].filter((id) => id !== undefined);
    const edits = candidates.filter(
        (elementId) =>
            !sameBlocks(baseOwnership.blocks.get(elementId), editedOwnership.blocks.get(elementId)),
    );
    return edits.map((elementId) => {
        const elementName = nameOf(elementId, [baseLines, editedLines]);
        return elementName === undefined ? { elementId } : { elementId, elementName };
    });
}
