import {
    containmentProperties,
    isModdleElement,
    type ModdleElement,
    moddleElements,
    ownAttributeEntries,
    walkContainment,
} from "@miragon/bpmn-modeler-diff/domain";

import { drawnElementOf, keyOf } from "./elementKey";
import { HeldProperties, type HeldPropertyEdit, type TakenValue } from "./heldProperties";
import { peerTwinsOf } from "./peerTwins";

export { isTakenList, type TakenValue } from "./heldProperties";

/*
 * What a peer's text changes against the live definitions, as far as the canvas
 * patch covers it: an element added, removed, of another type, in another
 * container or with other ends, a rename, a move, a resize, changed waypoints
 * or label bounds, the members and the order of a list, and any property of a
 * business object that the import does not read to build the canvas
 * (documentation, extension elements, a condition, a script, an attribute).
 * Whether such a property changes how its element is drawn is left to the
 * canvas patch, which renders it; whatever else differs is caught after the
 * patch, when the export no longer equals our own serialization of the
 * incoming text.
 */

export interface Bounds {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export interface Point {
    readonly x: number;
    readonly y: number;
}

/** One difference the patch writes into the live element it names. */
export type PeerEdit<E = ModdleElement> =
    | { readonly kind: "name"; readonly element: E; readonly name: string | undefined }
    | { readonly kind: "bounds"; readonly di: E; readonly bounds: Bounds }
    | { readonly kind: "waypoints"; readonly di: E; readonly waypoints: readonly Point[] }
    | {
          readonly kind: "label";
          readonly di: E;
          /** The incoming `bpmndi:BPMNLabel`; none when the incoming DI has none. */
          readonly label: { readonly bounds: Bounds | undefined } | undefined;
      }
    | {
          /** A list of elements as the text lists them, members of a lane's `flowNodeRef` included. */
          readonly kind: "list";
          readonly owner: E;
          readonly property: string;
          readonly members: readonly E[];
          readonly before: readonly E[];
      }
    | HeldPropertyEdit<E>;

/** An element of the text without a live twin: `element` was made for it and takes `content`. */
interface CreatedElement<E = ModdleElement> {
    readonly element: E;
    readonly content: Readonly<Record<string, TakenValue<E>>>;
    readonly attrs: Readonly<Record<string, string>>;
    /** What holds it after the patch; none when that has no key. */
    readonly parent: E | undefined;
    readonly incoming: E;
}

/** What a patch adds, removes and replaces. */
export interface Structure<E = ModdleElement> {
    readonly created: readonly CreatedElement<E>[];
    /** Live elements the text no longer holds, or holds as another type. */
    readonly removed: readonly E[];
    /** The keys of live elements the import would draw in another place or between other ends. */
    readonly redrawn: ReadonlySet<string>;
    /** Live elements with what holds them after the patch, when that is another element. */
    readonly moved: readonly { readonly element: E; readonly parent: E }[];
    /** The element each key of the text stands for after the patch. */
    readonly twins: ReadonlyMap<string, E>;
}

/** A live plane's DI elements in the order the incoming plane lists them. */
interface PlaneOrder<E = ModdleElement> {
    readonly plane: E;
    readonly planeElement: readonly E[];
}

export type PeerChange<E = ModdleElement> =
    | {
          readonly kind: "patch";
          readonly edits: readonly PeerEdit<E>[];
          readonly planes: readonly PlaneOrder<E>[];
          /** The ids of the elements whose name, DI or held properties the patch changes, with their owners. */
          readonly touchedIds: ReadonlySet<string>;
          /** The ids of the elements whose held properties the patch changes, with their owners. */
          readonly holdingIds: ReadonlySet<string>;
          /** None when every element stays and keeps its place. */
          readonly structure?: Structure<E>;
      }
    | { readonly kind: "full"; readonly reason: string };

const SHAPE = "bpmndi:BPMNShape";
const EDGE = "bpmndi:BPMNEdge";
const PLANE = "bpmndi:BPMNPlane";

// A reference list the patch rewrites; bpmn-js keeps each flow node's `lanes` as its inverse.
const REFERENCE_LISTS: readonly string[] = ["flowNodeRef"];

function full(reason: string): PeerChange {
    return { kind: "full", reason };
}

function indexByKey(root: ModdleElement): Map<string, ModdleElement> | string {
    const byKey = new Map<string, ModdleElement>();
    let duplicate: string | undefined;
    walkContainment(root, (element) => {
        const key = keyOf(element);
        if (key === undefined) return;
        if (byKey.has(key)) duplicate ??= key;
        byKey.set(key, element);
    });
    return duplicate ?? byKey;
}

function parentKeyOf(element: ModdleElement): string | undefined {
    return isModdleElement(element.$parent) ? keyOf(element.$parent) : undefined;
}

function boundsOf(value: unknown): Bounds | undefined {
    if (!isModdleElement(value)) return undefined;
    const { x, y, width, height } = value as unknown as Bounds;
    return { x, y, width, height };
}

function sameBounds(left: Bounds | undefined, right: Bounds | undefined): boolean {
    if (!left || !right) return left === right;
    return (
        left.x === right.x &&
        left.y === right.y &&
        left.width === right.width &&
        left.height === right.height
    );
}

function pointsOf(value: unknown): Point[] {
    return moddleElements(value).map((point) => ({
        x: point.x as number,
        y: point.y as number,
    }));
}

function samePoints(left: readonly Point[], right: readonly Point[]): boolean {
    return (
        left.length === right.length &&
        left.every((point, index) => point.x === right[index].x && point.y === right[index].y)
    );
}

const labelOf = (di: ModdleElement): ModdleElement | undefined =>
    isModdleElement(di.label) ? di.label : undefined;

/**
 * Whether the text sets a DI attribute, such as a colour, that `current` has
 * not. One only `current` has can be a running token simulation's own.
 */
function setsAttribute(current: ModdleElement, next: ModdleElement): boolean {
    const held = new Map([...ownAttributeEntries(current)].map(({ name, value }) => [name, value]));
    return [...ownAttributeEntries(next)].some(
        ({ property, name, value }) => !property?.isReference && held.get(name) !== value,
    );
}

/** The twins of an incoming list, in its order; `undefined` when a member has no key. */
function twinsIn(
    incoming: unknown,
    twins: ReadonlyMap<string, ModdleElement>,
): ModdleElement[] | undefined {
    const members: ModdleElement[] = [];
    for (const member of Array.isArray(incoming) ? incoming : []) {
        const key = isModdleElement(member) ? keyOf(member) : undefined;
        const twin = key === undefined ? undefined : twins.get(key);
        if (!twin) return undefined;
        members.push(twin);
    }
    return members;
}

const sameMembers = (left: readonly ModdleElement[], right: readonly ModdleElement[]): boolean =>
    left.length === right.length && left.every((member, index) => member === right[index]);

class Comparison {
    readonly edits: PeerEdit[] = [];
    readonly held: HeldProperties;
    readonly planes: PlaneOrder[] = [];
    readonly touchedIds = new Set<string>();
    readonly redrawn = new Set<string>();
    readonly moved: { readonly element: ModdleElement; readonly parent: ModdleElement }[] = [];

    /** @param replaced Whether a reference the text left alone may name an element that makes way. */
    constructor(
        private readonly twins: ReadonlyMap<string, ModdleElement>,
        replaced: boolean,
    ) {
        this.held = new HeldProperties(twins, replaced);
    }

    /** The reason the full import must run, or nothing when the pair is covered. */
    pair(current: ModdleElement, next: ModdleElement): string | undefined {
        const key = keyOf(next)!;
        if (parentKeyOf(current) !== parentKeyOf(next)) this.redrawn.add(key);
        const parent = this.parentOf(next);
        if (parent && current.$parent !== parent) this.moved.push({ element: current, parent });
        if (next.$type === SHAPE || next.$type === EDGE) return this.di(key, current, next);
        if (next.$type === PLANE) return this.plane(key, current, next);
        if (current.name !== next.name) {
            this.edits.push({
                kind: "name",
                element: current,
                name: next.name as string | undefined,
            });
            this.touchedIds.add(key);
        }
        return this.held.compare(key, current, next, this.lists(key, current, next));
    }

    /** What holds the text's element after the patch; none when that has no key. */
    parentOf(next: ModdleElement): ModdleElement | undefined {
        const key = parentKeyOf(next);
        return key === undefined ? undefined : this.twins.get(key);
    }

    private di(key: string, current: ModdleElement, next: ModdleElement): string | undefined {
        const drawn = drawnElementOf(next)?.id;
        if (drawn === undefined) return `${key} draws nothing`;
        const touch = (edit: PeerEdit): void => {
            this.edits.push(edit);
            this.touchedIds.add(drawn);
        };
        if (next.$type === SHAPE) {
            const bounds = boundsOf(next.bounds);
            if (!bounds || !boundsOf(current.bounds)) return `${key} has no bounds`;
            if (!sameBounds(boundsOf(current.bounds), bounds)) {
                touch({ kind: "bounds", di: current, bounds });
            }
        } else {
            const waypoints = pointsOf(next.waypoint);
            // The import draws such an edge between its ends' centres, which the patch does not.
            if (waypoints.length < 2) return `${key} has fewer than two waypoints`;
            if (!samePoints(pointsOf(current.waypoint), waypoints)) {
                touch({ kind: "waypoints", di: current, waypoints });
            }
        }
        const [label, nextLabel] = [labelOf(current), labelOf(next)];
        if (
            Boolean(label) !== Boolean(nextLabel) ||
            !sameBounds(boundsOf(label?.bounds), boundsOf(nextLabel?.bounds))
        ) {
            touch({
                kind: "label",
                di: current,
                label: nextLabel && { bounds: boundsOf(nextLabel.bounds) },
            });
        }
        return undefined;
    }

    private plane(key: string, current: ModdleElement, next: ModdleElement): string | undefined {
        const planeElement = twinsIn(next.planeElement, this.twins);
        if (!planeElement) return `${key} lists a DI element without a key`;
        this.planes.push({ plane: current, planeElement });
        return undefined;
    }

    /** Finds lists of elements with keys that differ; @returns The properties it compared. */
    private lists(key: string, current: ModdleElement, next: ModdleElement): ReadonlySet<string> {
        const listed = new Set<string>();
        const properties = [...containmentProperties(next), ...REFERENCE_LISTS];
        for (const property of properties) {
            if (!Array.isArray(next[property]) && !Array.isArray(current[property])) continue;
            const members = twinsIn(next[property], this.twins);
            const listedNow = Array.isArray(current[property])
                ? (current[property] as unknown[])
                : [];
            // A list with a member that has no key is compared as a value.
            if (
                !members ||
                !listedNow.every((member) => isModdleElement(member) && keyOf(member))
            ) {
                continue;
            }
            listed.add(property);
            const before = moddleElements(listedNow);
            if (sameMembers(before, members)) continue;
            this.edits.push({ kind: "list", owner: current, property, members, before });
            // An event shows the marker of its first definition.
            if (property === "eventDefinitions") this.redrawn.add(key);
        }
        return listed;
    }
}

/**
 * The patch that turns the live definitions into the incoming ones, or the
 * reason the full import must run instead: a root element nothing shows was
 * added or removed, or the live definitions cannot take a value.
 * @param create Makes an empty element of the live model, for one the text adds
 *   or holds as another type.
 */
export function comparePeerChange(
    live: ModdleElement,
    incoming: ModdleElement,
    create: (type: string) => ModdleElement,
): PeerChange {
    return compared(live, incoming, create, false);
}

/** @param relinked Checks the references the text left alone even when it adds and removes nothing. */
function compared(
    live: ModdleElement,
    incoming: ModdleElement,
    create: (type: string) => ModdleElement,
    relinked: boolean,
): PeerChange {
    const liveByKey = indexByKey(live);
    if (typeof liveByKey === "string") return full(`${liveByKey} is not unique`);
    const incomingByKey = indexByKey(incoming);
    if (typeof incomingByKey === "string") return full(`${incomingByKey} is not unique`);
    const peerTwins = peerTwinsOf(liveByKey, incomingByKey, create);
    if (typeof peerTwins === "string") return full(peerTwins);

    const { twins, removed } = peerTwins;
    const comparison = new Comparison(twins, relinked || removed.length > 0);
    const created: CreatedElement[] = [];
    const di: [ModdleElement, ModdleElement][] = [];
    for (const [key, next] of incomingByKey) {
        const element = twins.get(key)!;
        if (peerTwins.created.has(key)) {
            const content = comparison.held.contentOf(key, next);
            if (typeof content === "string") return full(content);
            created.push({
                element,
                content,
                attrs: { ...next.$attrs },
                parent: comparison.parentOf(next),
                incoming: next,
            });
            continue;
        }
        if (next.$type === SHAPE || next.$type === EDGE) di.push([element, next]);
        const reason = comparison.pair(element, next);
        if (reason) return full(reason);
    }
    const { edits, planes, touchedIds, held, moved } = comparison;
    const redrawn = new Set([...comparison.redrawn, ...held.redrawn]);
    const structural = created.length + removed.length + redrawn.size + moved.length > 0;
    // The export check refuses it too, but only after the patch dropped and drew elements.
    const dressed = structural && di.find(([current, next]) => setsAttribute(current, next));
    if (dressed) return full(`${keyOf(dressed[1])} gets an attribute the patch does not write`);
    return {
        kind: "patch",
        edits: [...edits, ...held.found],
        planes,
        touchedIds: new Set([...touchedIds, ...held.touched]),
        holdingIds: held.touched,
        ...(structural && { structure: { created, removed, redrawn, moved, twins } }),
    };
}

/**
 * Whether a patch left the model as the full import would: our export of the
 * patched diagram equals our own serialization of the incoming text. Not the
 * incoming bytes, which another serializer orders otherwise. Both sides come
 * from our serializer, which writes LF, so a CR is part of a value and counts.
 */
export function patchHolds(exported: string, expected: string): boolean {
    return exported === expected;
}

/**
 * Whether a structural patch linked the live definitions as the import would:
 * every element with a key is held by, drawn for and referenced as the one
 * object that stands for it. An export writes a link as an id or as a place in
 * the text, so it cannot tell a link to a stale object, or none at all.
 */
export function patchLinksHold(live: ModdleElement, incoming: ModdleElement): boolean {
    const nothingTaken = ($type: string): ModdleElement => ({ $type }) as ModdleElement;
    const left = compared(live, incoming, nothingTaken, true);
    return left.kind === "patch" && left.edits.length === 0 && !left.structure;
}
