import { renamedBpmnIds } from "./bpmnNodeOwner";
import {
    childIdOf,
    type ElementNodeTree,
    elementNodeTree,
    ROOT_NODE,
    subtreeLines,
    textRanges,
} from "./elementNodes";
import { mergedLabelBounds, type Renamed } from "./labelBoundsMerge";
import { lineChanges, lineMergeOf, patchText } from "./lineMerge";
import { heldOnceKind } from "./oneProperty";
import { changedApartIn } from "./oneValueText";
import { boxIn, boxOf, type RouteBox as Box } from "./routeRelay";
import { type AttributeValues, type ClashResolver, mergeTagLine } from "./tagAttributeMerge";
import { MASKED } from "./textReading";
import type { ThreeSides } from "./threeSides";
import { xmlAttribute, xmlTags } from "./xmlTags";

type ElementKeyedConflict =
    /** Both sides changed one attribute, text, bounds, route or label of an element differently. */
    | "sameProperty"
    /** Both sides changed the same lines of one element, and no tag merge aligns them. */
    | "sameLines"
    /** One side deleted an element the other changed, its subtree included. */
    | "deleteModify"
    /** A text holds an id twice or tags the reader cannot place. */
    | "unreadable"
    /** A side changed the id of an element a DI node draws. */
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

type Lines = readonly string[];

const LINE_MERGE = { sameOnce: true, slideDown: true, sameStartClash: true } as const;
const BOUNDS = /<(?:[\w.-]+:)?Bounds\s([^>]*)\/?>/;
const SHAPE = /^\s*<(?:[\w.-]+:)?BPMNShape\s/;
const EDGE = /^\s*<(?:[\w.-]+:)?BPMNEdge\s/;
const WAYPOINT = /<(?:[\w.-]+:)?waypoint\s/;
const LABEL_START = /<(?:[\w.-]+:)?BPMNLabel[\s>/]/;
const readable = (box: Box): Box | undefined =>
    [box.x, box.y, box.width, box.height].every(Number.isFinite) ? box : undefined;

/** The bounds a line holds. */
export function boundsIn(line: string | undefined): Box | undefined {
    const attributes = line === undefined ? undefined : BOUNDS.exec(line)?.[1];
    return attributes === undefined ? undefined : readable(boxIn(` ${attributes}`));
}

interface LineHunk {
    readonly start: number;
    readonly end: number;
    readonly lines: Lines;
    readonly ours: boolean;
}

function hunksOf(base: Lines, side: Lines, ours: boolean): LineHunk[] | undefined {
    return lineChanges(base.join("\n"), side.join("\n"))?.map(({ line, removed, added }) => ({
        start: line - 1,
        end: line - 1 + removed.length,
        lines: added,
        ours,
    }));
}

const clash = (a: LineHunk, b: LineHunk): boolean =>
    (a.start < b.end && b.start < a.end) ||
    (a.start === a.end && b.start === b.end && a.start === b.start);

const sameHunk = (a: LineHunk, b: LineHunk): boolean =>
    a.start === b.start &&
    a.end === b.end &&
    a.lines.length === b.lines.length &&
    a.lines.every((line, index) => line === b.lines[index]);

/** The line of a shape's external label bounds: the first bounds after the label's start. */
function labelBoundsAt(lines: Lines): number | undefined {
    if (!SHAPE.test(lines[0] ?? "")) return undefined;
    const label = lines.findIndex((line) => LABEL_START.test(line));
    if (label < 0) return undefined;
    const at = lines.findIndex((line, index) => index > label && BOUNDS.test(line));
    return at < 0 ? undefined : at;
}

/** A shape's label bounds both sides changed: as bpmn-js lays them (`mergedLabelBounds`), else a clash. */
function labelResolver(node: ThreeSides<Lines>, renamed: Renamed): ClashResolver {
    const ownerOf = (lines: Lines) => boundsIn(lines.find((line) => BOUNDS.test(line)));
    const labelOf = (values: AttributeValues) => readable(boxOf((name) => values[name]));
    return (localName, sides) => {
        if (localName !== "Bounds") return undefined;
        const owner = {
            base: ownerOf(node.base),
            ours: ownerOf(node.ours),
            theirs: ownerOf(node.theirs),
        };
        const label = {
            base: labelOf(sides.base),
            ours: labelOf(sides.ours),
            theirs: labelOf(sides.theirs),
        };
        if (!owner.base || !owner.ours || !owner.theirs) return "clash";
        if (!label.base || !label.ours || !label.theirs) return "clash";
        const merged = mergedLabelBounds(
            owner as ThreeSides<Box>,
            label as ThreeSides<Box>,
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
 * A node's lines both sides changed where the line merge clashes: its start
 * tag both replaced is merged tag by tag (`mergeTagLine`), and a shape's label
 * bounds as bpmn-js lays them. Any other clash is a conflict: a line without
 * an id has no identity of its own, so its two edits may be edits of two
 * different entries. Hunks stay where the diff placed them, without the line
 * merge's slide: a slide only moves an insertion over lines it repeats, which
 * writes the same text, and two insertions at one point refuse here whatever
 * they start with.
 */
function alignedMerge(key: string, node: ThreeSides<Lines>, renamed: Renamed): Lines | Conflict {
    const ourHunks = hunksOf(node.base, node.ours, true);
    const theirHunks = hunksOf(node.base, node.theirs, false);
    if (!ourHunks || !theirHunks) return conflict("sameLines", [key]);
    const hunks = [...theirHunks, ...ourHunks].sort((a, b) => a.start - b.start || a.end - b.end);
    const out: string[] = [];
    let at = 0;
    for (let index = 0; index < hunks.length;) {
        const cluster = [hunks[index++]];
        while (index < hunks.length && cluster.some((hunk) => clash(hunk, hunks[index]))) {
            cluster.push(hunks[index++]);
        }
        const start = cluster[0].start;
        const end = Math.max(...cluster.map((hunk) => hunk.end));
        out.push(...node.base.slice(at, start));
        at = end;
        if (cluster.length === 1 || (cluster.length === 2 && sameHunk(cluster[0], cluster[1]))) {
            out.push(...cluster[0].lines);
            continue;
        }
        const theirHunk = cluster.find((hunk) => !hunk.ours);
        const ourHunk = cluster.find((hunk) => hunk.ours);
        if (cluster.length !== 2 || !theirHunk || !ourHunk || !replacedAlike(ourHunk, theirHunk)) {
            return conflict("sameLines", [key]);
        }
        const merged = replacedLines(key, node, { ours: ourHunk, theirs: theirHunk }, renamed);
        if (!Array.isArray(merged)) return merged as Conflict;
        out.push(...merged);
    }
    out.push(...node.base.slice(at));
    return out;
}

/** Whether both hunks replace the same lines one for one. */
const replacedAlike = (a: LineHunk, b: LineHunk): boolean =>
    a.start === b.start &&
    a.end === b.end &&
    a.lines.length === a.end - a.start &&
    b.lines.length === b.end - b.start;

/** Lines both sides replaced one for one, merged tag by tag on the start tag and the label bounds only. */
function replacedLines(
    key: string,
    node: ThreeSides<Lines>,
    hunks: Omit<ThreeSides<LineHunk>, "base">,
    renamed: Renamed,
): Lines | Conflict {
    const labelAt = labelBoundsAt(node.base);
    const out: string[] = [];
    for (let line = hunks.ours.start; line < hunks.ours.end; line++) {
        if (line !== 0 && line !== labelAt) return conflict("sameLines", [key]);
        const merged = mergeTagLine(
            node.base[line],
            hunks.ours.lines[line - hunks.ours.start],
            hunks.theirs.lines[line - hunks.theirs.start],
            line === labelAt ? labelResolver(node, renamed) : undefined,
        );
        if (merged.kind === "notAligned") return conflict("sameLines", [key]);
        if (merged.kind === "conflict") return conflict("sameProperty", [key]);
        out.push(merged.line);
    }
    return out;
}

/** A drawing's own geometry: a shape's bounds, an edge's route. */
function geometryOf(lines: Lines): string {
    if (SHAPE.test(lines[0] ?? "")) return lines.find((line) => BOUNDS.test(line)) ?? "";
    return lines.filter((line) => WAYPOINT.test(line)).join("\n");
}

/** The lines of a drawing's external label, from its start tag on. */
function labelOf(lines: Lines): string | undefined {
    const at = lines.findIndex((line) => LABEL_START.test(line));
    return at < 0 ? undefined : lines.slice(at).join("\n");
}

const bothChanged = <T>({ base, ours, theirs }: ThreeSides<T>): boolean =>
    ours !== base && theirs !== base && ours !== theirs;

/**
 * A drawing's bounds or route is one value, never merged coordinate by
 * coordinate; an edge's label too, as no rule places it against its route.
 * A label one side added or removed is refused where the other side changed
 * the geometry it belongs to.
 */
function drawingConflict(key: string, node: ThreeSides<Lines>): Conflict | undefined {
    const edge = EDGE.test(node.base[0] ?? "");
    if (!edge && !SHAPE.test(node.base[0] ?? "")) return undefined;
    const geometry = {
        base: geometryOf(node.base),
        ours: geometryOf(node.ours),
        theirs: geometryOf(node.theirs),
    };
    const label = {
        base: labelOf(node.base),
        ours: labelOf(node.ours),
        theirs: labelOf(node.theirs),
    };
    const addedOrRemoved = (side: string | undefined) =>
        (side === undefined) !== (label.base === undefined);
    const refused =
        bothChanged(geometry) ||
        (edge && label.base !== undefined && bothChanged(label)) ||
        (addedOrRemoved(label.ours) && geometry.theirs !== geometry.base) ||
        (addedOrRemoved(label.theirs) && geometry.ours !== geometry.base);
    return refused ? conflict("sameProperty", [key]) : undefined;
}

/** The lines a side wrote anew of each kind an element holds once (`heldOnceKind`), a child by its start tag. */
function heldOnceWritten(base: Lines, side: Lines, tree: ElementNodeTree): Map<string, string[]> {
    const before = new Set(base);
    const written = new Map<string, string[]>();
    for (const line of side) {
        if (before.has(line)) continue;
        const child = childIdOf(line);
        const own = child === undefined ? line : (tree.nodes.get(child)?.[0] ?? line);
        const tag = xmlTags(own).next();
        const kind = tag.done || tag.value.closing ? undefined : heldOnceKind(tag.value.localName);
        if (kind) written.set(kind, [...(written.get(kind) ?? []), own]);
    }
    return written;
}

/** Whether both sides wrote a different child of one kind the element holds once. */
function bothWroteHeldOnce(node: ThreeSides<Lines>, trees: ThreeSides<ElementNodeTree>): boolean {
    const ours = heldOnceWritten(node.base, node.ours, trees.ours);
    const theirs = heldOnceWritten(node.base, node.theirs, trees.theirs);
    return [...ours].some(([kind, lines]) => {
        const other = theirs.get(kind);
        return other !== undefined && other.join("\n") !== lines.join("\n");
    });
}

/** Whether each side changed one text that runs over lines otherwise (`changedApartIn`). */
function bothChangedText(node: ThreeSides<Lines>): boolean {
    const texts = textRanges(node.base);
    if (texts.length === 0) return false;
    return changedApartIn(
        texts,
        hunksOf(node.base, node.ours, true) ?? [],
        hunksOf(node.base, node.theirs, false) ?? [],
        sameHunk,
    );
}

function mergedNode(
    key: string,
    node: ThreeSides<Lines>,
    trees: ThreeSides<ElementNodeTree>,
): Lines | Conflict {
    const base = node.base.join("\n");
    const ours = node.ours.join("\n");
    const theirs = node.theirs.join("\n");
    if (ours === base || ours === theirs) return node.theirs;
    if (theirs === base) return node.ours;
    if (node.base.length === 0) return conflict("sameLines", [key]);
    return mergedAroundSections(key, node, trees);
}

/** The lines a node's masked lines mark (`MASKED`): a section's. */
const sectionLines = (lines: Lines, read: Lines): Lines =>
    lines.filter((_line, at) => read[at].includes(MASKED));

/**
 * A node both changed is merged on its lines as read (`TextReading.read`),
 * so markup inside a section is text, and each section line is
 * put back in the order the base holds them. Where a side changed, added,
 * removed or reordered a section line, the edits touch it, and it is refused:
 * a section has no id that tells which edit is whose.
 */
function mergedAroundSections(
    key: string,
    node: ThreeSides<Lines>,
    trees: ThreeSides<ElementNodeTree>,
): Lines | Conflict {
    const readOf = (tree: ElementNodeTree, lines: Lines) => tree.masked.get(key) ?? lines;
    const read = {
        base: readOf(trees.base, node.base),
        ours: readOf(trees.ours, node.ours),
        theirs: readOf(trees.theirs, node.theirs),
    };
    const sections = sectionLines(node.base, read.base);
    const same = (lines: Lines, readLines: Lines) =>
        sectionLines(lines, readLines).join("\n") === sections.join("\n");
    if (!same(node.ours, read.ours) || !same(node.theirs, read.theirs)) {
        return conflict("sameLines", [key]);
    }
    const merged = mergedReadLines(key, read, trees);
    if (!Array.isArray(merged)) return merged as Conflict;
    const mergedLines = merged as Lines;
    const placed = sectionLines(mergedLines, mergedLines);
    if (placed.join("\n") !== sectionLines(read.base, read.base).join("\n")) {
        return conflict("sameLines", [key]);
    }
    let next = 0;
    return mergedLines.map((line) => (line.includes(MASKED) ? sections[next++] : line));
}

function mergedReadLines(
    key: string,
    node: ThreeSides<Lines>,
    trees: ThreeSides<ElementNodeTree>,
): Lines | Conflict {
    const refused = drawingConflict(key, node);
    if (refused) return refused;
    if (bothWroteHeldOnce(node, trees) || bothChangedText(node)) {
        return conflict("sameProperty", [key]);
    }
    const base = node.base.join("\n");
    const ours = node.ours.join("\n");
    const theirs = node.theirs.join("\n");
    const outcome = lineMergeOf(base, theirs, ours, LINE_MERGE);
    if (outcome.kind === "merged") return patchText(theirs, outcome.hunks).split("\n");
    if (outcome.kind === "lineBound") return conflict("sameLines", [key]);
    return alignedMerge(key, node, renamesOf(trees, key));
}

/** Whether a side changed the name of the element a DI node draws, which sets its label's size. */
function renamesOf(trees: ThreeSides<ElementNodeTree>, key: string): Renamed {
    const nameIn = (tree: ElementNodeTree) => {
        const element = tree.drawn.get(key);
        const line = element === undefined ? undefined : tree.nodes.get(element)?.[0];
        return line === undefined ? undefined : xmlAttribute(line, "name");
    };
    const base = nameIn(trees.base);
    return { ours: nameIn(trees.ours) !== base, theirs: nameIn(trees.theirs) !== base };
}

/** The nodes one side deleted that the other side changed, their subtrees included. */
function deletedButChanged(trees: ThreeSides<ElementNodeTree>): string[] {
    return [...trees.base.nodes.keys()].filter((key) => {
        const [inOurs, inTheirs] = [trees.ours.nodes.has(key), trees.theirs.nodes.has(key)];
        if (key === ROOT_NODE || inOurs === inTheirs) return false;
        const kept = inOurs ? trees.ours : trees.theirs;
        return (
            subtreeLines(kept.nodes, key)?.join("\n") !==
            subtreeLines(trees.base.nodes, key)?.join("\n")
        );
    });
}

/**
 * The page's edit merged into the document element by element: each text is
 * read as a tree of nodes keyed by id (`elementNodeTree`), a node only one
 * side changed is taken from that side, and a node both changed is merged by
 * line within it, then tag by tag (`mergeTagLine`), a shape's label as bpmn-js
 * lays it (`mergedLabelBounds`). The peer's order stands; a node our side added
 * goes where its line merge places it in its parent. Refused: a node one side
 * deleted and the other changed, a node both added differently, a property
 * both changed differently (a drawing's bounds, route or edge label as one
 * value, attributes of one property, two children an element holds once), a
 * line without an id both changed, a changed id of a drawn element, a section
 * (a comment, CDATA, a processing instruction) of a node both changed that either side touched
 * (`mergedAroundSections`), and a text it cannot read as such a tree. A
 * changed id of another element reads as a delete and an add; a reference
 * left to the old id is the gate's to refuse.
 */
export function elementKeyedMerge(texts: ThreeSides<string>): ElementKeyedMerge {
    const base = elementNodeTree(texts.base);
    const ours = elementNodeTree(texts.ours);
    const theirs = elementNodeTree(texts.theirs);
    if (!base || !ours || !theirs) return conflict("unreadable");
    const trees = { base, ours, theirs };
    const renamedIds = renamedBpmnIds(base.drawn, [ours.drawn, theirs.drawn]).flatMap((renames) => [
        ...renames.keys(),
    ]);
    if (renamedIds.length > 0) return conflict("renamedId", renamedIds);
    const deleted = deletedButChanged(trees);
    if (deleted.length > 0) return conflict("deleteModify", deleted);

    const merged = new Map<string, Lines>();
    for (const key of new Set([...theirs.nodes.keys(), ...ours.nodes.keys()])) {
        const [baseLines, ourLines, theirLines] = [base, ours, theirs].map((tree) =>
            tree.nodes.get(key),
        );
        if (baseLines && (!ourLines || !theirLines)) continue;
        const lines =
            ourLines && theirLines
                ? mergedNode(
                      key,
                      { base: baseLines ?? [], ours: ourLines, theirs: theirLines },
                      trees,
                  )
                : (ourLines ?? theirLines)!;
        if (!Array.isArray(lines)) return lines as Conflict;
        merged.set(key, lines);
    }
    const placed = new Set<string>();
    const text = subtreeLines(merged, ROOT_NODE, placed);
    if (!text || placed.size !== merged.size - 1) return conflict("sameLines");
    return { kind: "merged", text: text.join("\n") };
}
