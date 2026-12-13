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

/** The line that opens the element `index` sits in, or -1 at the root. */
function enclosingStart(lines: readonly string[], index: number): number {
    let depth = 0;
    for (let at = index - 1; at >= 0; at--) {
        const shape = shapeOf(lines[at]);
        if (shape === "close") depth++;
        else if (shape === "open") {
            if (depth === 0) return at;
            depth--;
        }
    }
    return -1;
}

function attribute(line: string, name: string): string | undefined {
    return new RegExp(`\\s${name}="([^"]*)"`).exec(line)?.[1];
}

const DEFINITIONS = /^<([\w.-]+:)?definitions[\s>]/;

const isDefinitions = (line: string) => DEFINITIONS.test(line.trim());

/** A DI node answers to the element it draws, any other node to its own id. */
const ownId = (line: string) => attribute(line, "bpmnElement") ?? attribute(line, "id");

/**
 * The semantic element a changed line belongs to: a DI node names the element
 * it draws, a child without an id names its owner, the definitions name none.
 */
function elementIdAt(lines: readonly string[], index: number): string | undefined {
    const shape = shapeOf(lines[index]);
    let at = shape === "open" || shape === "whole" ? index : enclosingStart(lines, index);
    while (at >= 0) {
        const line = lines[at];
        if (isDefinitions(line)) return undefined;
        const id = ownId(line);
        if (id !== undefined) return id;
        at = enclosingStart(lines, at);
    }
    return undefined;
}

interface OpenNode {
    readonly block?: string[];
    /** Set on the node that opened `block`, whose close ends it. */
    readonly owner?: string;
}

/**
 * Each element's own blocks, its semantic node and its DI node, by the owner
 * rule of `elementIdAt`: a block keeps the lines of children without an id and
 * leaves out the children that have one, so reordered children leave their
 * parent's blocks alike.
 */
function blocksByElement(lines: readonly string[]): Map<string, string[]> {
    const blocks = new Map<string, string[]>();
    const finish = (owner: string, block: readonly string[]) =>
        blocks.set(owner, [...(blocks.get(owner) ?? []), block.join("\n")]);
    const open: OpenNode[] = [];
    for (const line of lines) {
        const shape = shapeOf(line);
        const innermost = open.at(-1);
        const id = shape === "open" || shape === "whole" ? ownId(line) : undefined;
        if (shape === "close") {
            innermost?.block?.push(line);
            open.pop();
            if (innermost?.owner !== undefined) finish(innermost.owner, innermost.block ?? []);
        } else if (shape === "open" && isDefinitions(line)) {
            open.push({});
        } else if (shape === "open" && id !== undefined) {
            open.push({ block: [line], owner: id });
        } else if (shape === "whole" && id !== undefined) {
            finish(id, [line]);
        } else {
            innermost?.block?.push(line);
            if (shape === "open") open.push({ block: innermost?.block });
        }
    }
    return blocks;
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
    const ids: string[] = [];
    let shift = 0;
    for (const { line, removed, added } of changes) {
        const start = line - 1;
        removed.forEach((_line, offset) => ids.push(elementIdAt(baseLines, start + offset) ?? ""));
        added.forEach((_line, offset) =>
            ids.push(elementIdAt(editedLines, start + shift + offset) ?? ""),
        );
        shift += added.length - removed.length;
    }
    const candidates = [...new Set(ids.filter((id) => id !== ""))];
    if (candidates.length === 0) return [];
    const baseBlocks = blocksByElement(baseLines);
    const editedBlocks = blocksByElement(editedLines);
    const edits = candidates.filter(
        (elementId) => !sameBlocks(baseBlocks.get(elementId), editedBlocks.get(elementId)),
    );
    return edits.map((elementId) => {
        const elementName = nameOf(elementId, [baseLines, editedLines]);
        return elementName === undefined ? { elementId } : { elementId, elementName };
    });
}
