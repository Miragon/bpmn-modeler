import { idOf, idsOf, type ModdleElement, moddleElements } from "@miragon/bpmn-modeler-diff/domain";

import { isTakenList, type PeerChange, type TakenValue } from "./peerChange";

/*
 * Which local undo steps a peer's patched change leaves safe to undo and redo.
 * A step keeps its elements as objects, so an id alone does not say that it
 * reaches the one the canvas draws now.
 * A step conflicts when the change, with its cascades, hits (1) the existence of
 * an element the step names, its container, its host and the ends of its flow
 * included, of anything that element brings back with it or of anything it then
 * refers to,
 * (2) the geometry of an element a geometry command holds, both ends of a held
 * connection included, since reverting a layout or a label resize is absolute,
 * (3) the same property key on the same element as a property command, or the
 * same flow node in the same lane as a lane update, or
 * (4) what hangs on an element the step creates, deletes, replaces, moves or
 * resizes, or on something that comes with it: the peer put something into it,
 * connected, attached or listed it, or refers to it.
 * A command that creates, deletes or replaces an element holds every aspect of
 * it: undoing it drops whatever the peer changed there. One that puts an
 * element into a parent or onto a host, or takes it out, holds that parent's or
 * host's geometry: it places the element at absolute coordinates. The order of
 * a list is no aspect: a step beside a reordered one stays.
 */

/** An element a command's context names, by id: a label by its target's. */
export interface HeldElement {
    /** The context key it was found under. */
    readonly key: string;
    readonly id: string;
    /** A connection's source and target ids; none for a shape. */
    readonly ends: readonly string[];
    /** What comes and goes with it: its DI, what it contains and a group's category value. */
    readonly brings?: () => Brought;
}

/** What an undo or a redo puts back or takes away together. */
export interface Brought {
    readonly ids: readonly string[];
    /** The ids of the elements these refer to. */
    readonly references: readonly string[];
}

/** A property a command stores an old and a new value of; a lane update, one per member it moves. */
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
    /** What comes and goes with the old and new values of its properties. */
    readonly brings?: () => Brought;
}

/** What one action holds, by aspect. */
export interface Holdings {
    /** What it names: it holds the object, not the element that took its place. */
    readonly existence: ReadonlySet<string>;
    readonly geometry: ReadonlySet<string>;
    /** What the action moves, resizes or swaps itself, not a container it places into or a connection's end. */
    readonly subjects: ReadonlySet<string>;
    /** `id#key`, as `propertyAspect` writes it. */
    readonly properties: ReadonlySet<string>;
    /** Every aspect of these. */
    readonly whole: ReadonlySet<string>;
}

/** What a peer's change touched, cascades included. */
export interface PeerAspects {
    readonly existence: ReadonlySet<string>;
    readonly geometry: ReadonlySet<string>;
    /**
     * What the change adds something to or takes something from: a container
     * its content, a flow node its flow or its lane, a host its boundary event,
     * and whatever it newly refers to.
     */
    readonly joined: ReadonlySet<string>;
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

/** The key of one flow node's membership in a lane, which a step and a peer may each change. */
export const laneMemberKey = (flowNodeId: string): string => `flowNodeRef ${flowNodeId}`;

const PROPERTY_COMMANDS: ReadonlySet<string> = new Set([
    "element.updateProperties",
    "element.updateModdleProperties",
    "element.updateLabel",
]);

// They hold elements only to find them; what they write is the lane members and the ids they name.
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

// bpmn-js takes a condition off a flow whose new source allows none, and a default flow off its
// source, without a command that names either.
const RECONNECT_WRITES: Readonly<Record<string, string>> = {
    connection: "conditionExpression",
    oldSource: "default",
    newSource: "default",
};

// Parents, hosts and roots, by the old and the new side of a move between them.
const CONTAINER_PAIRS: readonly (readonly [string, string])[] = [
    ["oldParent", "newParent"],
    ["oldHost", "newHost"],
    ["oldRoot", "newRoot"],
];

// A swap of a process for a collaboration takes along only what the root held when it ran.
const ROOT_KEYS: ReadonlySet<string> = new Set(["oldRoot", "newRoot"]);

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

/** The properties an action writes, its command's own and those bpmn-js adds to it. */
function propertiesWritten(action: StackAction): Set<string> {
    const named = action.properties.filter(({ di }) => !di);
    const added =
        action.command === "connection.reconnect"
            ? action.held.filter(({ key }) => key in RECONNECT_WRITES)
            : [];
    return new Set([
        ...named.map(({ owner, key }) => propertyAspect(owner, key)),
        ...added.map(({ key, id }) => propertyAspect(id, RECONNECT_WRITES[key]!)),
    ]);
}

/** What one action holds, by its command; an unknown command holds every aspect of what it names. */
export function actionHoldings(action: StackAction): Holdings {
    const existence = new Set(action.held.map(({ id }) => id));
    const geometry = new Set(action.properties.filter(({ di }) => di).map(({ owner }) => owner));
    const subjects = new Set<string>();
    const properties = propertiesWritten(action);
    const whole = new Set<string>();
    const holdings = { existence, geometry, subjects, properties, whole };
    const bring = (brought: Brought | undefined): void => {
        for (const id of brought?.ids ?? []) whole.add(id);
        for (const id of brought?.references ?? []) existence.add(id);
    };
    bring(action.brings?.());
    if (PROPERTY_COMMANDS.has(action.command) || BOOKKEEPING_COMMANDS.has(action.command)) {
        return holdings;
    }
    const wholes = WHOLE_SUBJECTS[action.command];
    const known = wholes !== undefined || GEOMETRY_COMMANDS.has(action.command);
    for (const id of containersPlaced(action)) geometry.add(id);
    for (const { key, id } of action.held) if (ROOT_KEYS.has(key)) subjects.add(id);
    for (const element of action.held) {
        if (PARENT_KEYS.has(element.key)) continue;
        if (!known || wholes?.includes(element.key)) {
            whole.add(element.id);
            bring(element.brings?.());
        } else if (END_KEYS.has(element.key)) {
            geometry.add(element.id);
        } else if (!wholes) {
            geometry.add(element.id);
            subjects.add(element.id);
        }
        for (const end of element.ends) geometry.add(end);
    }
    return holdings;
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
            intersects(peer.joined, held.subjects) ||
            intersects(peer.joined, held.whole) ||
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

/** What the canvas patch changed besides the edits, by element id. */
export interface PatchCascade {
    /** Labels it placed anew. */
    readonly placed: ReadonlySet<string>;
    /** Elements it drew, dropped or drew anew: a step may hold the shape that is gone. */
    readonly redrawn: ReadonlySet<string>;
    /** What a dropped or drawn element hangs on: its container, ends and host. */
    readonly joined: ReadonlySet<string>;
}

/** A list's members that only one side holds. */
const joinedOrLeft = (
    before: readonly ModdleElement[],
    members: readonly ModdleElement[],
): ModdleElement[] => [
    ...members.filter((member) => !before.includes(member)),
    ...before.filter((member) => !members.includes(member)),
];

/** The elements a taken value refers to, those inside its copies included. */
function referencedIn(value: TakenValue): ModdleElement[] {
    if (isTakenList(value)) return value.flatMap(referencedIn);
    if (typeof value !== "object") return [];
    if (value.kind === "copy") return Object.values(value.properties).flatMap(referencedIn);
    return value.contained ? [] : [value.element];
}

/**
 * What a patch changes, by aspect: its edits plus what the canvas patch
 * changed besides them. A changed property reports every key it touches,
 * those of the lists that hold its element included.
 */
export function peerAspectsOf(
    change: Extract<PeerChange, { kind: "patch" }>,
    cascade: PatchCascade,
): PeerReport {
    const comeOrGone = [
        ...(change.structure?.created ?? []).map(({ incoming }) => incoming),
        ...(change.structure?.removed ?? []),
    ];
    const existence = new Set([...cascade.redrawn, ...idsOf(comeOrGone)]);
    const geometry = new Set([...cascade.placed, ...existence]);
    // A flow node loses its lane when a step takes back what put it there.
    const joined = new Set([
        ...cascade.joined,
        ...comeOrGone.flatMap((element) => idsOf(moddleElements(element.flowNodeRef))),
        ...(change.structure?.created ?? []).flatMap(({ content }) =>
            idsOf(Object.values(content).flatMap(referencedIn)),
        ),
    ]);
    const properties = new Set<string>();
    for (const edit of change.edits) {
        if (edit.kind === "list") {
            if (edit.property !== "flowNodeRef") continue;
            const members = idsOf(joinedOrLeft(edit.before, edit.members));
            for (const lane of idsOf([edit.owner])) {
                for (const id of [lane, ...members]) joined.add(id);
                for (const id of members) properties.add(propertyAspect(lane, laneMemberKey(id)));
            }
            continue;
        }
        if (edit.kind === "property") {
            if (!edit.repointed) for (const id of idsOf(referencedIn(edit.value))) joined.add(id);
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
    return { kind: "complete", aspects: { existence, geometry, joined, properties } };
}
