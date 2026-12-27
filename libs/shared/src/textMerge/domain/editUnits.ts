import type { CrossingEditSides } from "./crossingEdit";
import { boundsIn } from "./elementKeyedMerge";
import {
    childIdOf,
    childLine,
    type ElementNodeTree,
    elementNodeTree,
    ROOT_NODE,
    subtreeLines,
} from "./elementNodes";
import { MASKED, withTextReadings } from "./textReading";

/** Elements of an edit that only stay meaningful together. */
export interface EditUnit {
    readonly elementIds: ReadonlySet<string>;
}

export interface EditUnits {
    readonly units: readonly EditUnit[];
    /** The units the document's change can clash with: it changed what they hold, name or lie in, or names them. */
    readonly suspects: readonly EditUnit[];
    /** The base with only these units of the page's edit; `undefined` where they cannot be written apart. */
    textWith(units: readonly EditUnit[]): string | undefined;
}

/** A text's tree with what this module asks of it: each node's parent and its lines without its children. */
interface Side {
    readonly tree: ElementNodeTree;
    readonly parentOf: ReadonlyMap<string, string>;
    /** A node's own lines as read. */
    own(key: string): readonly string[] | undefined;
}

const DIAGRAM_FRAME = /^\s*<(?:[\w.-]+:)?BPMN(?:Plane|Diagram)[\s>/]/;
const PARTICIPANT = /^\s*<(?:[\w.-]+:)?participant\s/;
const LANE = /^\s*<(?:[\w.-]+:)?lane\s/;
const PROCESS = /^\s*<(?:[\w.-]+:)?process[\s>/]/;
const REFERENCES = /=\s*"([^"]*)"|=\s*'([^']*)'|>([^<>]+)</g;

function sideOf(text: string): Side | undefined {
    const tree = elementNodeTree(text);
    if (!tree) return undefined;
    const parentOf = new Map<string, string>();
    for (const [key, lines] of tree.nodes) {
        for (const line of lines) {
            const child = childIdOf(line);
            if (child !== undefined) parentOf.set(child, key);
        }
    }
    const own = (key: string) =>
        (tree.masked.get(key) ?? tree.nodes.get(key))?.filter(
            (line) => childIdOf(line) === undefined,
        );
    return { tree, parentOf, own };
}

const keysOf = (...sides: Side[]): Set<string> =>
    new Set(sides.flatMap(({ tree }) => [...tree.nodes.keys()]));

function* ancestorsOf(key: string, { parentOf }: Side): Generator<string> {
    for (let at = parentOf.get(key); at !== undefined; at = parentOf.get(at)) yield at;
}

const UNREAD_CONTENT = /<!\[CDATA\[|<\?/;

/** A node's own text without its comments: the page's export drops them, which is no edit. */
function ownText({ tree, own }: Side, key: string): string | undefined {
    const text = tree.nodes
        .get(key)
        ?.filter((line) => childIdOf(line) === undefined)
        .join("\n");
    if (text === undefined || !tree.masked.has(key) || UNREAD_CONTENT.test(text)) return text;
    return own(key)
        ?.flatMap((line) => {
            if (!line.includes(MASKED)) return [line];
            const rest = line.replaceAll(MASKED, "").trimEnd();
            return rest === "" ? [] : [rest];
        })
        .join("\n");
}

/** The nodes whose own text or parent differ, those only one side has included. */
function changedNodes(from: Side, to: Side): Set<string> {
    return new Set(
        [...keysOf(from, to)].filter(
            (key) =>
                ownText(from, key) !== ownText(to, key) ||
                from.parentOf.get(key) !== to.parentOf.get(key),
        ),
    );
}

/**
 * The element a node counts for: a DI node for the one it draws, an undrawn
 * child, such as an event definition, for the drawn element around it.
 */
function elementReader(sides: readonly Side[]): (key: string, side: Side) => string {
    const drawn = new Set(sides.flatMap(({ tree }) => [...tree.drawn.values()]));
    return (key, side) => {
        const element = side.tree.drawn.get(key) ?? key;
        if (drawn.has(element)) return element;
        for (const ancestor of ancestorsOf(element, side)) if (drawn.has(ancestor)) return ancestor;
        return element;
    };
}

/** What a node's own lines may name: each attribute value and text, a qualified name also without its prefix. */
function namedIn(lines: readonly string[] = []): Set<string> {
    const named = new Set<string>();
    for (const [, double, single, text] of lines.join("\n").matchAll(REFERENCES)) {
        const value = (double ?? single ?? text).trim();
        named.add(value);
        named.add(value.slice(value.indexOf(":") + 1));
    }
    return named;
}

/** Sets joined by the links between their members. */
class Links {
    private readonly parents = new Map<string, string>();

    rootOf(id: string): string {
        let root = id;
        for (let up = this.parents.get(root); up !== undefined; up = this.parents.get(root)) {
            root = up;
        }
        return root;
    }

    link(a: string, b: string): void {
        const [rootA, rootB] = [this.rootOf(a), this.rootOf(b)];
        if (rootA !== rootB) this.parents.set(rootA, rootB);
    }

    linkAll(ids: readonly string[]): void {
        for (const id of ids) this.link(ids[0], id);
    }
}

/** What both the links and the suspects read of an edit. */
interface Edit {
    readonly base: Side;
    readonly ours: Side;
    readonly changed: ReadonlySet<string>;
    /** The changed elements, each with its nodes: its own, its undrawn children's and its drawings. */
    readonly nodesOf: ReadonlyMap<string, readonly string[]>;
    elementsOf(key: string): string[];
}

function editOf(base: Side, ours: Side): Edit {
    const elementIn = elementReader([base, ours]);
    const elementsOf = (key: string) => [
        ...new Set(
            [base, ours].flatMap((side) =>
                side.tree.nodes.has(key) ? [elementIn(key, side)] : [],
            ),
        ),
    ];
    const changed = changedNodes(base, ours);
    const nodesOf = new Map<string, string[]>();
    for (const key of changed) for (const element of elementsOf(key)) nodesOf.set(element, []);
    for (const key of keysOf(base, ours)) {
        for (const element of elementsOf(key)) nodesOf.get(element)?.push(key);
    }
    return { base, ours, changed, nodesOf, elementsOf };
}

/** How far a shape moved, or `undefined` where it did not or is no shape both texts hold. */
function shiftOf(key: string, { base, ours }: Edit): string | undefined {
    if (!base.tree.drawn.has(key) || !ours.tree.drawn.has(key)) return undefined;
    const [before, after] = [base, ours].map((side) => {
        // A shape's own bounds stand before its label's.
        return side
            .own(key)
            ?.map(boundsIn)
            .find((bounds) => bounds !== undefined);
    });
    if (!before || !after) return undefined;
    const [dx, dy] = [after.x - before.x, after.y - before.y].map((d) => Math.round(d * 100) / 100);
    return dx === 0 && dy === 0 ? undefined : `${dx} ${dy}`;
}

/**
 * The changed elements joined where one without the other would be broken or
 * a drawing neither person made: a reference the edit wrote or removed, a
 * container it added, deleted or moved something into, and, between two whose
 * drawings changed, any reference, any container, a pool or lane with what is
 * in its process, and one shift of several shapes, as one gesture makes it.
 */
function linksOf(edit: Edit): Links {
    const { base, ours, changed, elementsOf } = edit;
    const links = new Links();
    const drawings = [...changed].filter((key) =>
        [base, ours].some(({ tree }) => tree.drawn.has(key)),
    );
    const redrawn = new Set(drawings.flatMap(elementsOf));
    for (const key of changed) links.linkAll(elementsOf(key));
    linkReferences(edit, redrawn, links);
    linkContainers(edit, redrawn, links);
    for (const side of [base, ours]) linkFrames(side, redrawn, links);
    linkShifts(edit, drawings, links);
    return links;
}

function linkReferences(
    { base, ours, nodesOf }: Edit,
    redrawn: ReadonlySet<string>,
    links: Links,
): void {
    for (const [element, keys] of nodesOf) {
        for (const key of keys) {
            const [before, after] = [base, ours].map((side) => namedIn(side.own(key)));
            for (const named of new Set([...before, ...after])) {
                if (!nodesOf.has(named)) continue;
                const written = before.has(named) !== after.has(named);
                const bothRedrawn = redrawn.has(element) && redrawn.has(named);
                if (written || bothRedrawn) links.link(element, named);
            }
        }
    }
}

function linkContainers(
    { base, ours, nodesOf }: Edit,
    redrawn: ReadonlySet<string>,
    links: Links,
): void {
    const onlyOneHolds = (key: string) => base.tree.nodes.has(key) !== ours.tree.nodes.has(key);
    for (const [element, keys] of nodesOf) {
        for (const key of keys) {
            const moved = base.parentOf.get(key) !== ours.parentOf.get(key);
            for (const container of [base, ours].flatMap((side) => [...ancestorsOf(key, side)])) {
                if (!nodesOf.has(container)) continue;
                const bothRedrawn = redrawn.has(element) && redrawn.has(container);
                if (moved || onlyOneHolds(container) || bothRedrawn) links.link(element, container);
            }
        }
    }
}

function linkShifts(edit: Edit, drawings: readonly string[], links: Links): void {
    const byShift = new Map<string, string[]>();
    for (const key of drawings) {
        const shift = shiftOf(key, edit);
        if (shift) byShift.set(shift, [...(byShift.get(shift) ?? []), ...edit.elementsOf(key)]);
    }
    for (const elements of byShift.values()) links.linkAll(elements);
}

/** Links each redrawn pool and lane with every redrawn element of its process. */
function linkFrames(side: Side, redrawn: ReadonlySet<string>, links: Links): void {
    const startOf = (key: string) => side.own(key)?.[0] ?? "";
    const processOf = (key: string) =>
        [...ancestorsOf(key, side)].find((ancestor) => PROCESS.test(startOf(ancestor)));
    const frames = new Map<string, string>();
    for (const element of redrawn) {
        if (PARTICIPANT.test(startOf(element))) {
            for (const named of namedIn([startOf(element)])) {
                if (PROCESS.test(startOf(named))) frames.set(element, named);
            }
        } else if (LANE.test(startOf(element))) {
            const process = processOf(element);
            if (process !== undefined) frames.set(element, process);
        }
    }
    for (const [frame, process] of frames) {
        for (const element of redrawn) {
            if (processOf(element) === process || frames.get(element) === process) {
                links.link(frame, element);
            }
        }
    }
}

/** The elements the document's change touched or names, and whether a unit holds, names or lies in one. */
function suspectReader(edit: Edit, theirs: Side): (unit: EditUnit) => boolean {
    const { base, ours, nodesOf } = edit;
    const elementIn = elementReader([base, theirs]);
    const touched = new Set<string>();
    const named = new Set<string>();
    for (const key of changedNodes(base, theirs)) {
        touched.add(key);
        for (const side of [base, theirs]) {
            if (!side.tree.nodes.has(key)) continue;
            touched.add(elementIn(key, side));
            for (const name of namedIn(side.own(key))) named.add(name);
        }
    }
    return ({ elementIds }) =>
        [...elementIds].some((element) => {
            if (touched.has(element) || named.has(element)) return true;
            return nodesOf
                .get(element)!
                .some((key) =>
                    [base, ours].some(
                        (side) =>
                            [...namedIn(side.own(key))].some((name) => touched.has(name)) ||
                            [...ancestorsOf(key, side)].some((ancestor) => touched.has(ancestor)),
                    ),
                );
        });
}

/**
 * The base with the kept nodes as the page's text holds them. Each node's
 * lines come whole from one side, and so does each node's place: a child its
 * parent's lines lack goes after its nearest neighbour there, else after the
 * line that opens the parent.
 */
function baseWith(kept: (key: string) => boolean, { base, ours }: Edit): string | undefined {
    const sideOfNode = (key: string) => (kept(key) ? ours : base);
    const nodes = new Map<string, string[]>();
    const childrenOf = new Map<string, Set<string>>();
    for (const key of keysOf(base, ours)) {
        const side = sideOfNode(key);
        const lines = side.tree.nodes.get(key);
        if (!lines) continue;
        nodes.set(key, [...lines]);
        const parent = side.parentOf.get(key);
        if (parent === undefined) continue;
        const children = childrenOf.get(parent) ?? new Set();
        childrenOf.set(parent, children.add(key));
    }
    for (const [key, lines] of nodes) {
        const children = childrenOf.get(key) ?? new Set();
        const written = lines.filter((line) => {
            const child = childIdOf(line);
            return child === undefined || children.has(child);
        });
        const writtenLines = new Set(written);
        for (const child of children) {
            if (writtenLines.has(childLine(child))) continue;
            // A parent on one line has no place for a child.
            if (written.length < 2) return undefined;
            const from = sideOfNode(child).tree.nodes.get(key) ?? [];
            const before = from.slice(0, from.indexOf(childLine(child))).reverse();
            const after = before.find((line) => writtenLines.has(line));
            const at = after === undefined ? 1 : written.lastIndexOf(after) + 1;
            written.splice(Math.min(at, written.length - 1), 0, childLine(child));
            writtenLines.add(childLine(child));
        }
        nodes.set(key, written);
    }
    const placed = new Set<string>();
    const text = subtreeLines(nodes, ROOT_NODE, placed);
    return text && placed.size === nodes.size - 1 ? text.join("\n") : undefined;
}

/**
 * The page's edit taken apart into units that can be kept or dropped alone,
 * or `undefined` where it cannot be: a text the element merge's reader cannot
 * place, a change of the definitions, a diagram or a plane, on which every
 * element may depend, or one unit alone. Every side is read with LF line
 * endings.
 */
export function editUnitsOf(sides: CrossingEditSides): EditUnits | undefined {
    return withTextReadings(() => unitsOf(sides));
}

function unitsOf(sides: CrossingEditSides): EditUnits | undefined {
    const [base, ours, theirs] = [sides.base, sides.ours, sides.theirs].map(sideOf);
    if (!base || !ours || !theirs) return undefined;
    const edit = editOf(base, ours);
    const frameChanged = [...edit.changed].some((key) => {
        const isRoot = key === ROOT_NODE || base.parentOf.get(key) === ROOT_NODE;
        const inBoth = base.tree.nodes.has(key) && ours.tree.nodes.has(key);
        return isRoot || (inBoth && DIAGRAM_FRAME.test(base.own(key)?.[0] ?? ""));
    });
    if (frameChanged) return undefined;
    const links = linksOf(edit);
    const members = new Map<string, Set<string>>();
    for (const element of edit.nodesOf.keys()) {
        const root = links.rootOf(element);
        members.set(root, (members.get(root) ?? new Set()).add(element));
    }
    if (members.size < 2) return undefined;
    const units = [...members.values()].map((elementIds) => ({ elementIds }));
    return {
        units,
        suspects: units.filter(suspectReader(edit, theirs)),
        textWith: (kept) => {
            const keeps = (key: string) =>
                edit
                    .elementsOf(key)
                    .some((element) => kept.some(({ elementIds }) => elementIds.has(element)));
            return baseWith((key) => edit.changed.has(key) && keeps(key), edit);
        },
    };
}
