import { renamedBpmnIds } from "./bpmnNodeOwner";
import { type Box, mergedLabelBounds } from "./diGeometryMerge";
import { lineChanges, lineMergeOf, patchText } from "./lineMerge";
import { type ClashResolver, mergeTagLine } from "./tagAttributeMerge";
import { xmlAttribute } from "./xmlTags";

/** The three texts of a crossing edit (`CrossingEditSides`, whose module imports this one). */
export interface ElementKeyedSides {
    readonly base: string;
    readonly ours: string;
    readonly theirs: string;
}

export type ElementKeyedConflict =
    /** Both sides changed one attribute, text or label bounds of an element differently. */
    | "sameProperty"
    /** Both sides changed the same lines of one element, and no tag merge aligns them. */
    | "sameLines"
    /** One side deleted an element the other changed. */
    | "deleteModify"
    /** A text holds an id twice, a comment or CDATA, or a line the reader cannot place. */
    | "unreadable"
    /** A side changed an element's id. */
    | "renamedId";

export type ElementKeyedMerge =
    | { readonly kind: "merged"; readonly text: string }
    | {
          readonly kind: "conflict";
          readonly reason: ElementKeyedConflict;
          /** The node ids (an element's or a DI node's) the conflict is in. */
          readonly elementIds: readonly string[];
      };

type Conflict = Extract<ElementKeyedMerge, { kind: "conflict" }>;

const conflict = (reason: ElementKeyedConflict, elementIds: readonly string[] = []): Conflict => ({
    kind: "conflict",
    reason,
    elementIds,
});

const ROOT = "";
// A child node in its parent's lines; no XML text holds it.
const CHILD = "\u0000";
const TAG = /<(\/?)([\w.:-]+)((?:\s(?:"[^"<]*"|'[^'<]*'|[^'"<>])*)?)\/?>/g;
const DRAWING = /^(?:[\w.-]+:)?(?:BPMNShape|BPMNEdge)$/;
const LINE_MERGE = { sameOnce: true, slideDown: true, sameStartClash: true } as const;

interface NodeTree {
    /** Each node's own lines by its id, a child node as `CHILD` and its id. */
    readonly nodes: ReadonlyMap<string, readonly string[]>;
    /** Each DI node's id with the element it draws. */
    readonly drawn: ReadonlyMap<string, string>;
}

/**
 * The text as a tree of nodes keyed by `id`: an element or DI node with an id
 * on the line that opens it owns its lines up to its close, and each child
 * with an id stands in them as one line. A child without an id stays a line of
 * its owner. It reads one element per line, as our modeler writes a model.
 */
function nodeTree(text: string): NodeTree | undefined {
    if (text.includes("<!--") || text.includes("<![CDATA[")) return undefined;
    const nodes = new Map<string, string[]>([[ROOT, []]]);
    const drawn = new Map<string, string>();
    const open = [ROOT];
    for (const line of text.split("\n")) {
        const owner = open[open.length - 1];
        const ownerLines = nodes.get(owner) as string[];
        let depth = 0;
        let first: RegExpMatchArray | undefined;
        for (const tag of line.matchAll(TAG)) {
            first ??= tag;
            if (tag[1] === "/") depth--;
            else if (!tag[0].endsWith("/>")) depth++;
        }
        const startsWithStartTag =
            first !== undefined && first[1] === "" && line.trimStart().startsWith(first[0]);
        if (!startsWithStartTag) {
            ownerLines.push(line);
            if (depth === -1 && open.length > 1) open.pop();
            else if (depth !== 0) return undefined;
            continue;
        }
        if (depth < 0 || depth > 1) return undefined;
        const id = xmlAttribute(first![3], "id");
        if (id === undefined) {
            ownerLines.push(line);
            if (depth === 1) open.push(owner);
            continue;
        }
        if (nodes.has(id)) return undefined;
        ownerLines.push(CHILD + id);
        nodes.set(id, [line]);
        const element = xmlAttribute(first![3], "bpmnElement");
        if (element !== undefined && DRAWING.test(first![2])) drawn.set(id, element);
        if (depth === 1) open.push(id);
    }
    return open.length === 1 ? { nodes, drawn } : undefined;
}

/** The node's text with its children in place, or `undefined` where a child is missing or placed twice. */
function expanded(
    nodes: ReadonlyMap<string, readonly string[]>,
    key: string,
    placed = new Set<string>(),
    out: string[] = [],
): string[] | undefined {
    for (const line of nodes.get(key) ?? []) {
        if (!line.startsWith(CHILD)) {
            out.push(line);
            continue;
        }
        const child = line.slice(CHILD.length);
        if (!nodes.has(child) || placed.has(child)) return undefined;
        placed.add(child);
        if (!expanded(nodes, child, placed, out)) return undefined;
    }
    return out;
}

const subtreeText = (tree: NodeTree, key: string) => expanded(tree.nodes, key)?.join("\n");

interface LineHunk {
    readonly start: number;
    readonly end: number;
    readonly lines: readonly string[];
    readonly ours: boolean;
}

function hunksOf(base: readonly string[], side: readonly string[], ours: boolean) {
    return lineChanges(base.join("\n"), side.join("\n"))?.map(
        ({ line, removed, added }): LineHunk => ({
            start: line - 1,
            end: line - 1 + removed.length,
            lines: added,
            ours,
        }),
    );
}

const clash = (a: LineHunk, b: LineHunk): boolean =>
    (a.start < b.end && b.start < a.end) ||
    (a.start === a.end && b.start === b.end && a.start === b.start);

const sameHunk = (a: LineHunk, b: LineHunk): boolean =>
    a.start === b.start &&
    a.end === b.end &&
    a.lines.length === b.lines.length &&
    a.lines.every((line, index) => line === b.lines[index]);

const BOUNDS = /<(?:[\w.-]+:)?Bounds\s([^>]*)\/?>/;
const SHAPE = /^\s*<(?:[\w.-]+:)?BPMNShape\s/;
const EDGE = /^\s*<(?:[\w.-]+:)?BPMNEdge\s/;
const WAYPOINT = /<(?:[\w.-]+:)?waypoint\s/;
const LABEL_START = /<(?:[\w.-]+:)?BPMNLabel[\s>/]/;

function boxOf(values: Readonly<Record<string, string | undefined>>): Box | undefined {
    const [x, y, width, height] = ["x", "y", "width", "height"].map((name) =>
        values[name] === undefined ? Number.NaN : Number(values[name]),
    );
    return [x, y, width, height].every(Number.isFinite) ? { x, y, width, height } : undefined;
}

function boundsIn(line: string | undefined): Box | undefined {
    const attributes = line === undefined ? undefined : BOUNDS.exec(line)?.[1];
    if (attributes === undefined) return undefined;
    return boxOf(
        Object.fromEntries(
            ["x", "y", "width", "height"].map((name) => [
                name,
                xmlAttribute(` ${attributes}`, name),
            ]),
        ),
    );
}

interface Renamed {
    readonly ours: boolean;
    readonly theirs: boolean;
}

/** For a shape's label bounds both sides changed: the label relative to its owner (`mergedLabelBounds`). */
function labelResolver(
    base: readonly string[],
    ours: readonly string[],
    theirs: readonly string[],
    renamed: Renamed,
): ((line: number) => ClashResolver | undefined) | undefined {
    if (!SHAPE.test(base[0] ?? "")) return undefined;
    const firstBounds = (lines: readonly string[]) => lines.findIndex((line) => BOUNDS.test(line));
    const at = [base, ours, theirs].map(firstBounds);
    const [ownerBase, ownerOurs, ownerTheirs] = [base, ours, theirs].map((lines, index) =>
        boundsIn(lines[at[index]]),
    );
    if (!ownerBase || !ownerOurs || !ownerTheirs) return undefined;
    return (line) =>
        line === at[0]
            ? undefined
            : (localName, sides) => {
                  if (localName !== "Bounds") return undefined;
                  const [labelBase, labelOurs, labelTheirs] = [
                      sides.base,
                      sides.ours,
                      sides.theirs,
                  ].map(boxOf);
                  if (!labelBase || !labelOurs || !labelTheirs) return "clash";
                  const merged = mergedLabelBounds(
                      { base: ownerBase, ours: ownerOurs, theirs: ownerTheirs },
                      { base: labelBase, ours: labelOurs, theirs: labelTheirs },
                      renamed,
                  );
                  if (!merged) return "clash";
                  return {
                      ...sides.theirs,
                      x: String(merged.x),
                      y: String(merged.y),
                      width: String(merged.width),
                      height: String(merged.height),
                  };
              };
}

/**
 * A node's lines both sides changed where the line merge clashes: each run of
 * lines both replaced line for line is merged tag by tag (`mergeTagLine`), a
 * shape's label bounds relative to its owner; any other clash is a conflict.
 */
function alignedMerge(
    key: string,
    base: readonly string[],
    ours: readonly string[],
    theirs: readonly string[],
    renamed: Renamed,
): readonly string[] | Conflict {
    const ourHunks = hunksOf(base, ours, true);
    const theirHunks = hunksOf(base, theirs, false);
    if (!ourHunks || !theirHunks) return conflict("sameLines", [key]);
    const resolverAt = labelResolver(base, ours, theirs, renamed);
    const hunks = [...theirHunks, ...ourHunks].sort((a, b) => a.start - b.start || a.end - b.end);
    const out: string[] = [];
    let at = 0;
    for (let index = 0; index < hunks.length; ) {
        const cluster = [hunks[index++]];
        while (index < hunks.length && cluster.some((hunk) => clash(hunk, hunks[index]))) {
            cluster.push(hunks[index++]);
        }
        const start = cluster[0].start;
        const end = Math.max(...cluster.map((hunk) => hunk.end));
        out.push(...base.slice(at, start));
        at = end;
        if (cluster.length === 1 || (cluster.length === 2 && sameHunk(cluster[0], cluster[1]))) {
            out.push(...cluster[0].lines);
            continue;
        }
        const [theirHunk, ourHunk] = [cluster.find((h) => !h.ours), cluster.find((h) => h.ours)];
        const lineForLine =
            cluster.length === 2 &&
            theirHunk &&
            ourHunk &&
            theirHunk.start === ourHunk.start &&
            theirHunk.end === ourHunk.end &&
            theirHunk.lines.length === end - start &&
            ourHunk.lines.length === end - start;
        if (!lineForLine) return conflict("sameLines", [key]);
        for (let offset = 0; offset < end - start; offset++) {
            const merged = mergeTagLine(
                base[start + offset],
                ourHunk.lines[offset],
                theirHunk.lines[offset],
                resolverAt?.(start + offset),
            );
            if (merged.kind === "notAligned") return conflict("sameLines", [key]);
            if (merged.kind === "conflict") return conflict("sameProperty", [key]);
            out.push(merged.line);
        }
    }
    out.push(...base.slice(at));
    return out;
}

/** A drawing's own geometry: a shape's bounds, an edge's route. */
function geometryOf(lines: readonly string[]): string {
    if (SHAPE.test(lines[0] ?? "")) return lines.find((line) => BOUNDS.test(line)) ?? "";
    return lines.filter((line) => WAYPOINT.test(line)).join("\n");
}

/** The lines of a drawing's external label, from its start tag on. */
function labelOf(lines: readonly string[]): string | undefined {
    const at = lines.findIndex((line) => LABEL_START.test(line));
    return at < 0 ? undefined : lines.slice(at).join("\n");
}

/**
 * A drawing's route or bounds is one value, never merged coordinate by
 * coordinate; an edge's label too, as no rule places it against its route.
 * A label one side added or removed is refused where the other side changed
 * the geometry it belongs to.
 */
function drawingConflict(
    key: string,
    base: readonly string[],
    ours: readonly string[],
    theirs: readonly string[],
): Conflict | undefined {
    const edge = EDGE.test(base[0] ?? "");
    if (!edge && !SHAPE.test(base[0] ?? "")) return undefined;
    const bothChanged = (b: string | undefined, o: string | undefined, t: string | undefined) =>
        o !== b && t !== b && o !== t;
    const [geometryBase, geometryOurs, geometryTheirs] = [base, ours, theirs].map(geometryOf);
    if (bothChanged(geometryBase, geometryOurs, geometryTheirs)) return conflict("sameProperty", [key]);
    const [labelBase, labelOurs, labelTheirs] = [base, ours, theirs].map(labelOf);
    if (edge && labelBase !== undefined && bothChanged(labelBase, labelOurs, labelTheirs)) {
        return conflict("sameProperty", [key]);
    }
    const added = (label: string | undefined) => (label === undefined) !== (labelBase === undefined);
    if (
        (added(labelOurs) && geometryTheirs !== geometryBase) ||
        (added(labelTheirs) && geometryOurs !== geometryBase)
    ) {
        return conflict("sameProperty", [key]);
    }
    return undefined;
}

function mergedNode(
    key: string,
    base: readonly string[],
    ours: readonly string[],
    theirs: readonly string[],
    renamed: Renamed,
): readonly string[] | Conflict {
    const [baseText, ourText, theirText] = [base, ours, theirs].map((lines) => lines.join("\n"));
    if (ourText === baseText || ourText === theirText) return theirs;
    if (theirText === baseText) return ours;
    const refused = drawingConflict(key, base, ours, theirs);
    if (refused) return refused;
    const outcome = lineMergeOf(baseText, theirText, ourText, LINE_MERGE);
    if (outcome.kind === "merged") return patchText(theirText, outcome.hunks).split("\n");
    if (outcome.kind === "lineBound") return conflict("sameLines", [key]);
    return alignedMerge(key, base, ours, theirs, renamed);
}

/**
 * The page's edit merged into the document element by element (H1 of spike
 * #3037): each text is read as a tree of nodes keyed by id, a node only one
 * side changed is taken from that side, and a node both changed is merged by
 * line within it, then tag by tag (H2, `mergeTagLine`) and a shape's label
 * relative to its owner (H3, `mergedLabelBounds`). The peer's order stands;
 * a node our side added goes where its line merge places it in its parent.
 * Refused: a node one side deleted and the other changed, a property both
 * changed differently, a text it cannot read as such a tree, and a changed id.
 */
export function elementKeyedMerge({ base, ours, theirs }: ElementKeyedSides): ElementKeyedMerge {
    const [baseTree, ourTree, theirTree] = [base, ours, theirs].map(nodeTree);
    if (!baseTree || !ourTree || !theirTree) return conflict("unreadable");
    const renamed = renamedBpmnIds(baseTree.drawn, [ourTree.drawn, theirTree.drawn]).flatMap(
        (renames) => [...renames.keys()],
    );
    if (renamed.length > 0) return conflict("renamedId", renamed);

    const deletedButChanged = [...baseTree.nodes.keys()].filter((key) => {
        const [inOurs, inTheirs] = [ourTree.nodes.has(key), theirTree.nodes.has(key)];
        if (key === ROOT || inOurs === inTheirs) return false;
        return subtreeText(inOurs ? ourTree : theirTree, key) !== subtreeText(baseTree, key);
    });
    if (deletedButChanged.length > 0) return conflict("deleteModify", deletedButChanged);

    // Whether a side changed the name of the element a DI node draws, which sets its label's size.
    const nameOf = (tree: NodeTree, key: string) => {
        const element = tree.drawn.get(key);
        const line = element === undefined ? undefined : tree.nodes.get(element)?.[0];
        return line === undefined ? undefined : xmlAttribute(line, "name");
    };
    const renamedBy = (tree: NodeTree, key: string) => nameOf(tree, key) !== nameOf(baseTree, key);
    const merged = new Map<string, readonly string[]>();
    const keys = new Set([...theirTree.nodes.keys(), ...ourTree.nodes.keys()]);
    for (const key of keys) {
        const [baseLines, ourLines, theirLines] = [baseTree, ourTree, theirTree].map((tree) =>
            tree.nodes.get(key),
        );
        if (baseLines && (!ourLines || !theirLines)) continue;
        const lines =
            !ourLines || !theirLines
                ? (ourLines ?? theirLines)!
                : mergedNode(key, baseLines ?? [], ourLines, theirLines, {
                      ours: renamedBy(ourTree, key),
                      theirs: renamedBy(theirTree, key),
                  });
        if (!Array.isArray(lines)) return lines as Conflict;
        merged.set(key, lines);
    }
    const placed = new Set<string>();
    const text = expanded(merged, ROOT, placed);
    if (!text || placed.size !== merged.size - 1) return conflict("sameLines");
    return { kind: "merged", text: text.join("\n") };
}
