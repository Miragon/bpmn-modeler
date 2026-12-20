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
    /**
     * The own lines of each node that holds a comment or CDATA section, as
     * they were read: each character of a section but a line break `MASKED`,
     * a line blank inside one as `MASKED`.
     */
    readonly masked: ReadonlyMap<string, readonly string[]>;
}

// No XML text holds U+0001, so a masked section reads as text that is neither markup nor blank.
export const MASKED = "\u0001";

interface ReadLine {
    readonly line: string;
    /** The comment and CDATA sections the line holds a part of, by their place in the text. */
    readonly sections: readonly number[];
}

/** Each line as read (`ElementNodeTree.masked`), or `undefined` for a text without a section. */
function readLines(text: string, lines: readonly string[]): ReadLine[] | undefined {
    const ranges = commentAndCdataRanges(text);
    if (ranges.length === 0) return undefined;
    let start = 0;
    let first = 0;
    return lines.map((line) => {
        // The line's break counts: a blank line inside a section holds a part of it.
        const end = start + line.length;
        while (ranges[first]?.[1] <= start) first++;
        const sections: number[] = [];
        let read = line;
        for (let at = first; at < ranges.length && ranges[at][0] <= end; at++) {
            const from = Math.max(ranges[at][0], start) - start;
            const to = Math.min(ranges[at][1], end) - start;
            read = read.slice(0, from) + MASKED.repeat(to - from) + read.slice(to);
            sections.push(at);
        }
        start = end + 1;
        return { line: sections.length === 0 ? line : read || MASKED, sections };
    });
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
 * its owner. It reads one element per line, as our modeler writes a model,
 * with each comment and CDATA section masked, so markup inside one is text;
 * a section's lines stay lines of the node they stand in, and an element
 * after a section on its line is part of that line. It reads no tree
 * (`undefined`) from a text with an id twice, a line that opens two elements
 * or opens one after a section, a section whose lines fall into two nodes,
 * or tags that do not balance.
 */
export function elementNodeTree(text: string): ElementNodeTree | undefined {
    const lines = text.split("\n");
    const read = readLines(text, lines);
    const nodes = new Map<string, string[]>([[ROOT_NODE, []]]);
    const readNodes = new Map<string, string[]>([[ROOT_NODE, []]]);
    const holdingSections = new Set<string>();
    const sectionOwners = new Map<number, string>();
    let split = false;
    const add = (key: string, at: number) => {
        nodes.get(key)!.push(lines[at]);
        if (!read) return;
        readNodes.get(key)!.push(read[at].line);
        for (const section of read[at].sections) {
            if ((sectionOwners.get(section) ?? key) !== key) split = true;
            sectionOwners.set(section, key);
            holdingSections.add(key);
        }
    };
    const drawn = new Map<string, string>();
    const open = [ROOT_NODE];
    for (const [index, line] of lines.entries()) {
        const owner = open[open.length - 1];
        const { depth, opening } = lineTags(read?.[index].line ?? line);
        if (!opening) {
            add(owner, index);
            if (depth === -1 && open.length > 1) open.pop();
            else if (depth !== 0) return undefined;
            continue;
        }
        if (depth < 0 || depth > 1) return undefined;
        const id = xmlAttribute(opening.attributes, "id");
        if (id === undefined) {
            add(owner, index);
            if (depth === 1) open.push(owner);
            continue;
        }
        if (nodes.has(id)) return undefined;
        nodes.get(owner)!.push(childLine(id));
        readNodes.get(owner)!.push(childLine(id));
        nodes.set(id, []);
        readNodes.set(id, []);
        add(id, index);
        const drawing = drawnElement(opening);
        if (drawing) drawn.set(...drawing);
        if (depth === 1) open.push(id);
    }
    // A section split over two nodes would let each side's edit of one part merge into a mix.
    if (open.length !== 1 || split) return undefined;
    return {
        nodes,
        drawn,
        masked: new Map([...holdingSections].map((key) => [key, readNodes.get(key)!])),
    };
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
