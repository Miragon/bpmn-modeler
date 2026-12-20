import { idOf, type ModdleElement, moddleElements } from "@miragon/bpmn-modeler-diff/domain";

import type { PeerChange } from "./peerChange";

/*
 * Which local undo steps a peer's patched change leaves safe to undo and redo.
 * A step conflicts when the change, with its cascades, hits (1) the existence of
 * an element the step holds, (2) the geometry of an element a geometry command
 * holds, both ends of a held connection included, since reverting a layout or a
 * label resize is absolute, or (3) the same property key on the same element as
 * a property command. A command that creates, deletes or replaces an element
 * holds every aspect of it: undoing it drops whatever the peer changed there.
 * One that puts an element into a parent or onto a host, or takes it out,
 * holds that parent's or host's geometry: it places the element at absolute
 * coordinates.
 */

/** An element a command's context names, by id: a label by its target's. */
export interface HeldElement {
    /** The context key it was found under. */
    readonly key: string;
    readonly id: string;
    /** A connection's source and target ids; none for a shape. */
    readonly ends: readonly string[];
}

/** A property a property command stores an old and a new value of. */
export interface HeldProperty {
    /** The id of the element that owns it. */
    readonly owner: string;
    readonly key: string;
    /** It sits on the owner's DI, which the owner's geometry lives in. */
    readonly di: boolean;
}

/** One action of the command stack, as its reader found it. */
export interface StackAction {
    readonly command: string;
    readonly held: readonly HeldElement[];
    readonly properties: readonly HeldProperty[];
}

/** What one action holds, by aspect. */
export interface Holdings {
    readonly existence: ReadonlySet<string>;
    readonly geometry: ReadonlySet<string>;
    /** `id#key`, as `propertyAspect` writes it. */
    readonly properties: ReadonlySet<string>;
    /** Every aspect of these. */
    readonly whole: ReadonlySet<string>;
}

/** What a peer's change touched, cascades included. */
export interface PeerAspects {
    readonly existence: ReadonlySet<string>;
    readonly geometry: ReadonlySet<string>;
    /** `id#key`, as `propertyAspect` writes it. */
    readonly properties: ReadonlySet<string>;
}

/** One undo step: the actions one id groups on the stack, and on which side of it they are. */
export interface HistoryStep {
    readonly holdings: readonly Holdings[];
    readonly undoable: boolean;
}

/** How many undo steps (the oldest) and redo steps (the last) a change makes unsafe. */
export interface HistoryTrim {
    readonly dropUndo: number;
    readonly dropRedo: number;
}

export type PeerReport =
    | { readonly kind: "complete"; readonly aspects: PeerAspects }
    | { readonly kind: "incomplete"; readonly reason: string };

/** XML ids cannot hold `#`, so the first one splits owner and key. */
const propertyAspect = (id: string, key: string): string => `${id}#${key}`;

const PROPERTY_COMMANDS: ReadonlySet<string> = new Set([
    "element.updateProperties",
    "element.updateModdleProperties",
    "element.updateLabel",
]);

// They hold elements only to find them and change only references a patch never writes.
const BOOKKEEPING_COMMANDS: ReadonlySet<string> = new Set([
    "id.updateClaim",
    "lane.updateRefs",
    "group.updateRefs",
]);

// What each creates, deletes or replaces, by context key.
const WHOLE_SUBJECTS: Readonly<Record<string, readonly string[]>> = {
    "shape.create": ["shape"],
    "shape.delete": ["shape"],
    "shape.append": ["shape", "connection"],
    "shape.replace": ["oldShape", "newShape"],
    "connection.create": ["connection"],
    "connection.delete": ["connection"],
    "elements.create": ["elements"],
    "elements.delete": ["elements"],
    "label.create": ["shape", "labelTarget"],
    "label.delete": ["shape", "labelTarget"],
};

const GEOMETRY_COMMANDS: ReadonlySet<string> = new Set([
    "shape.move",
    "shape.resize",
    "elements.move",
    "elements.align",
    "elements.distribute",
    "connection.move",
    "connection.layout",
    "connection.updateWaypoints",
    "connection.reconnect",
    "element.updateAttachment",
    "spaceTool",
    "lane.add",
    "lane.resize",
    "lane.split",
]);

// A connection's ends as a context names them; an undone create has cleared the connection's own.
const END_KEYS: ReadonlySet<string> = new Set([
    "source",
    "target",
    "newSource",
    "newTarget",
    "oldSource",
    "oldTarget",
]);

// Parents, hosts and roots, by the old and the new side of a move between them.
const CONTAINER_PAIRS: readonly (readonly [string, string])[] = [
    ["oldParent", "newParent"],
    ["oldHost", "newHost"],
    ["oldRoot", "newRoot"],
];

const PARENT_KEYS: ReadonlySet<string> = new Set([
    "parent",
    "connectionParent",
    "host",
    "rootElement",
    ...CONTAINER_PAIRS.flat(),
]);

// They move an element by a delta, so they place it against a container only when they change it.
const CONTAINER_CHANGES: ReadonlySet<string> = new Set([
    "shape.move",
    "connection.move",
    "element.updateAttachment",
]);

/** The containers an action places an element against: every one it names, or those it changes. */
function containersPlaced(action: StackAction): string[] {
    const containers = action.held.filter((element) => PARENT_KEYS.has(element.key));
    if (!CONTAINER_CHANGES.has(action.command)) {
        // Another geometry command moves by a delta or nests the moves that change a container.
        return GEOMETRY_COMMANDS.has(action.command) ? [] : containers.map(({ id }) => id);
    }
    const idUnder = (key: string) => containers.find((element) => element.key === key)?.id;
    return CONTAINER_PAIRS.flatMap(([before, after]) =>
        idUnder(before) === idUnder(after)
            ? []
            : containers
                  .filter((element) => element.key === before || element.key === after)
                  .map(({ id }) => id),
    );
}

/** What one action holds, by its command; an unknown command holds every aspect of what it names. */
export function actionHoldings(action: StackAction): Holdings {
    const existence = new Set<string>();
    const geometry = new Set<string>();
    const properties = new Set<string>();
    const whole = new Set<string>();
    const held = action.held.filter((element) => !PARENT_KEYS.has(element.key));
    for (const element of held) existence.add(element.id);
    if (PROPERTY_COMMANDS.has(action.command)) {
        for (const { owner, key, di } of action.properties) {
            if (di) geometry.add(owner);
            else properties.add(propertyAspect(owner, key));
        }
        return { existence, geometry, properties, whole };
    }
    if (BOOKKEEPING_COMMANDS.has(action.command)) {
        return { existence, geometry, properties, whole };
    }
    const subjects = WHOLE_SUBJECTS[action.command];
    const known = subjects !== undefined || GEOMETRY_COMMANDS.has(action.command);
    for (const id of containersPlaced(action)) geometry.add(id);
    for (const element of held) {
        if (!known || subjects?.includes(element.key)) whole.add(element.id);
        else if (!subjects || END_KEYS.has(element.key)) geometry.add(element.id);
        for (const end of element.ends) geometry.add(end);
    }
    return { existence, geometry, properties, whole };
}

const intersects = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean =>
    [...left].some((value) => right.has(value));

const ownerOf = (aspect: string): string => aspect.slice(0, aspect.indexOf("#"));

/** Whether undoing or redoing a step would revert or drop part of the peer's change. */
export function stepConflicts(holdings: readonly Holdings[], peer: PeerAspects): boolean {
    return holdings.some(
        (held) =>
            intersects(peer.existence, held.existence) ||
            intersects(peer.existence, held.whole) ||
            intersects(peer.geometry, held.geometry) ||
            intersects(peer.geometry, held.whole) ||
            intersects(peer.properties, held.properties) ||
            [...peer.properties].some((aspect) => held.whole.has(ownerOf(aspect))),
    );
}

/**
 * Drops the newest conflicting undo step and every older one, and the first
 * conflicting redo step and every later one: what stays holds nothing the
 * peer changed, and undoes or redoes in the order it was made.
 */
export function trimmedHistory(steps: readonly HistoryStep[], peer: PeerAspects): HistoryTrim {
    const undo = steps.filter((step) => step.undoable);
    const redo = steps.filter((step) => !step.undoable);
    const conflicts = (step: HistoryStep) => stepConflicts(step.holdings, peer);
    const newestUndo = undo.findLastIndex(conflicts);
    const firstRedo = redo.findIndex(conflicts);
    return {
        dropUndo: newestUndo + 1,
        dropRedo: firstRedo < 0 ? 0 : redo.length - firstRedo,
    };
}

// A patch lists a plane only when the live one holds the same DI elements: one added or removed imports.
const sameOrder = (live: readonly ModdleElement[], incoming: readonly ModdleElement[]): boolean =>
    incoming.every((member, index) => member === live[index]);

/**
 * What a patch changes, by aspect: its edits plus the geometry the canvas
 * patch changed besides them (`cascade`, labels it placed anew). A changed
 * property reports every key it touches, those of the lists that hold its
 * element included. A reordered list or plane has no aspect a step holds, so
 * it cannot be reported.
 */
export function peerAspectsOf(
    change: Extract<PeerChange, { kind: "patch" }>,
    cascade: ReadonlySet<string>,
): PeerReport {
    const geometry = new Set(cascade);
    const properties = new Set<string>();
    for (const edit of change.edits) {
        if (edit.kind === "list") {
            return {
                kind: "incomplete",
                reason: `${idOf(edit.owner)}.${edit.property} is reordered`,
            };
        }
        if (edit.kind === "property") {
            for (const { owner, key } of edit.keys) {
                const id = idOf(owner);
                if (id === undefined) {
                    return { kind: "incomplete", reason: `${key} has an owner without an id` };
                }
                properties.add(propertyAspect(id, key));
            }
            continue;
        }
        const id = idOf(edit.kind === "name" ? edit.element : edit.di.bpmnElement);
        if (id === undefined)
            return { kind: "incomplete", reason: `a ${edit.kind} edit has no id` };
        if (edit.kind === "name") properties.add(propertyAspect(id, "name"));
        else geometry.add(id);
    }
    for (const { plane, planeElement } of change.planes) {
        if (!sameOrder(moddleElements(plane.planeElement), planeElement)) {
            return { kind: "incomplete", reason: `${idOf(plane)} is reordered` };
        }
    }
    // A patch never adds or removes an element (that takes the full import), so it reports no
    // existence; the rule keeps the aspect for a change that could.
    return { kind: "complete", aspects: { existence: new Set(), geometry, properties } };
}
