import { commentAndCdataRanges } from "@miragon/bpmn-modeler-types/domain";

import { drawnElement } from "./bpmnNodeOwner";
import { type XmlTag, xmlAttribute, xmlTags } from "./xmlTags";

/** The key of the node that holds the text's top-level lines. */
export const ROOT_NODE = "";

// No XML text holds a NUL, so the placeholder cannot be mistaken for a line.
const CHILD = "\u0000";

/** The line that stands for the child node `id` in its parent's lines. */
export const childLine = (id: string): string => CHILD + id;

/** The id of the child node a line stands for, or `undefined` for a line of the node's own. */
export const childIdOf = (line: string): string | undefined =>
    line.startsWith(CHILD) ? line.slice(CHILD.length) : undefined;

export interface ElementNodeTree {
    /** Each node's own lines by its id, a child node as its `childLine`. */
    readonly nodes: ReadonlyMap<string, readonly string[]>;
    /** Each DI node's id with the element it draws. */
    readonly drawn: ReadonlyMap<string, string>;
}

/** The line's tag count opened minus closed, and its first tag where the line starts with a start tag. */
function lineTags(line: string): { readonly depth: number; readonly opening?: XmlTag } {
    let depth = 0;
    let first: XmlTag | undefined;
    for (const tag of xmlTags(line)) {
        first ??= tag;
        if (tag.closing) depth--;
        else if (!tag.selfClosing) depth++;
    }
    const opens =
        first !== undefined &&
        !first.closing &&
        first.start === line.length - line.trimStart().length;
    return { depth, opening: opens ? first : undefined };
}

/**
 * The text as a tree of nodes keyed by `id`: an element or DI node with an id
 * on the line that opens it owns its lines up to its close, and each child
 * with an id stands in them as one line. A child without an id stays a line of
 * its owner. It reads one element per line, as our modeler writes a model, and
 * reads no tree (`undefined`) from a text with an id twice, a comment or CDATA,
 * a line that opens two elements, or tags that do not balance.
 */
export function elementNodeTree(text: string): ElementNodeTree | undefined {
    if (commentAndCdataRanges(text).length > 0) return undefined;
    const nodes = new Map<string, string[]>([[ROOT_NODE, []]]);
    const drawn = new Map<string, string>();
    const open = [ROOT_NODE];
    for (const line of text.split("\n")) {
        const owner = open[open.length - 1];
        const ownerLines = nodes.get(owner)!;
        const { depth, opening } = lineTags(line);
        if (!opening) {
            ownerLines.push(line);
            if (depth === -1 && open.length > 1) open.pop();
            else if (depth !== 0) return undefined;
            continue;
        }
        if (depth < 0 || depth > 1) return undefined;
        const id = xmlAttribute(opening.attributes, "id");
        if (id === undefined) {
            ownerLines.push(line);
            if (depth === 1) open.push(owner);
            continue;
        }
        if (nodes.has(id)) return undefined;
        ownerLines.push(childLine(id));
        nodes.set(id, [line]);
        const drawing = drawnElement(opening);
        if (drawing) drawn.set(...drawing);
        if (depth === 1) open.push(id);
    }
    return open.length === 1 ? { nodes, drawn } : undefined;
}

/** The node's lines with its children in place, or `undefined` where a child is missing or placed twice. */
export function subtreeLines(
    nodes: ReadonlyMap<string, readonly string[]>,
    key: string,
    placed = new Set<string>(),
    out: string[] = [],
): string[] | undefined {
    for (const line of nodes.get(key) ?? []) {
        const child = childIdOf(line);
        if (child === undefined) {
            out.push(line);
            continue;
        }
        if (!nodes.has(child) || placed.has(child)) return undefined;
        placed.add(child);
        if (!subtreeLines(nodes, child, placed, out)) return undefined;
    }
    return out;
}

const STARTS_WITH_START_TAG = /^\s*<[\w.:-]+(?:\s[^<>]*)?>/;

/**
 * The first and last line of each text in a node's lines, or a whole
 * document's, that runs over several lines, from the line that opens its
 * element to the one that closes it: a script, a condition, a parameter's
 * value, a timer. An element that holds other elements or only blanks holds
 * no text.
 */
export function textRanges(lines: readonly string[]): [number, number][] {
    const ranges: [number, number][] = [];
    const textOnly = (line: string) => childIdOf(line) === undefined && xmlTags(line).next().done;
    for (let start = 0; start < lines.length; start++) {
        // Most lines are followed by a start tag, which neither carries a text on nor closes one.
        if (STARTS_WITH_START_TAG.test(lines[start + 1] ?? "")) continue;
        if (lineTags(lines[start]).depth !== 1) continue;
        let end = start + 1;
        while (end < lines.length && textOnly(lines[end])) end++;
        const closer = lines[end];
        if (closer === undefined) continue;
        if (!xmlTags(closer).next().value?.closing) continue;
        const text = [
            lines[start].slice(lines[start].lastIndexOf(">") + 1),
            ...lines.slice(start + 1, end),
            closer.slice(0, closer.indexOf("<")),
        ];
        if (text.join("").trim() === "") continue;
        ranges.push([start, end]);
        start = end;
    }
    return ranges;
}
