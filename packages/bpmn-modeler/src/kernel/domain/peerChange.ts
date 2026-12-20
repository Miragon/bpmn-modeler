import {
    containmentProperties,
    isModdleElement,
    type ModdleElement,
    moddleElements,
    walkContainment,
} from "@miragon/bpmn-modeler-diff/domain";

import { drawnElementOf, keyOf } from "./elementKey";
import { HeldProperties, type HeldPropertyEdit } from "./heldProperties";

export { isTakenList, type TakenValue } from "./heldProperties";

/*
 * What a peer's text changes against the live definitions, as far as the canvas
 * patch covers it: a rename, a move, a resize, changed waypoints or label
 * bounds, the order of a list, and any property of a business object that the
 * import does not read to build the canvas (documentation, extension elements,
 * a condition, a script, an attribute). Whether such a property changes how
 * its element is drawn is left to the canvas patch, which renders it; whatever
 * else differs is caught after the patch, when the export no longer equals our
 * own serialization of the incoming text.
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
          /** A list of live elements in the incoming order, members of a lane's `flowNodeRef` included. */
          readonly kind: "list";
          readonly owner: E;
          readonly property: string;
          readonly members: readonly E[];
      }
    | HeldPropertyEdit<E>;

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

/** The live elements of an incoming list, in its order; `undefined` when one has no live twin. */
function liveMembers(
    incoming: unknown,
    live: ReadonlyMap<string, ModdleElement>,
): ModdleElement[] | undefined {
    const members: ModdleElement[] = [];
    for (const member of Array.isArray(incoming) ? incoming : []) {
        const key = isModdleElement(member) ? keyOf(member) : undefined;
        const twin = key === undefined ? undefined : live.get(key);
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
    /** Why a property cannot be patched; reported after an element added or removed, which says more. */
    refusal: string | undefined;

    constructor(private readonly live: ReadonlyMap<string, ModdleElement>) {
        this.held = new HeldProperties(live);
    }

    /** The reason the full import must run, or nothing when the pair is covered. */
    pair(current: ModdleElement, next: ModdleElement): string | undefined {
        const key = keyOf(next)!;
        if (current.$type !== next.$type) return `${key} changed its type`;
        if (parentKeyOf(current) !== parentKeyOf(next)) {
            return `${key} moved to another container`;
        }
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
        const listed = this.lists(current, next);
        this.refusal ??= this.held.compare(key, current, next, listed);
        return undefined;
    }

    private di(key: string, current: ModdleElement, next: ModdleElement): string | undefined {
        const drawn = drawnElementOf(next)?.id;
        if (drawn === undefined || drawn !== drawnElementOf(current)?.id) {
            return `${key} draws another element`;
        }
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
        const planeElement = liveMembers(next.planeElement, this.live);
        if (!planeElement) return `${key} lists a DI element the diagram lacks`;
        this.planes.push({ plane: current, planeElement });
        return undefined;
    }

    /** Finds lists of elements with keys in another order; @returns The properties it compared. */
    private lists(current: ModdleElement, next: ModdleElement): ReadonlySet<string> {
        const listed = new Set<string>();
        const properties = [...containmentProperties(next), ...REFERENCE_LISTS];
        for (const property of properties) {
            if (!Array.isArray(next[property]) && !Array.isArray(current[property])) continue;
            const members = liveMembers(next[property], this.live);
            const before = Array.isArray(current[property]) ? (current[property] as unknown[]) : [];
            // A list with a member that has no key is compared as a value.
            if (!members || !before.every((member) => isModdleElement(member) && keyOf(member))) {
                continue;
            }
            listed.add(property);
            if (!sameMembers(moddleElements(current[property]), members)) {
                this.edits.push({ kind: "list", owner: current, property, members });
            }
        }
        return listed;
    }
}

/**
 * The patch that turns the live definitions into the incoming ones, or the
 * reason the full import must run instead: an element added, removed, re-typed
 * or moved to another container, a DI element that draws another element, or
 * a changed property the import reads or the live definitions cannot take.
 */
export function comparePeerChange(live: ModdleElement, incoming: ModdleElement): PeerChange {
    const liveByKey = indexByKey(live);
    if (typeof liveByKey === "string") return full(`${liveByKey} is not unique`);
    const incomingByKey = indexByKey(incoming);
    if (typeof incomingByKey === "string") return full(`${incomingByKey} is not unique`);
    const comparison = new Comparison(liveByKey);
    for (const [key, next] of incomingByKey) {
        const current = liveByKey.get(key);
        if (!current) return full(`${key} is new`);
        const reason = comparison.pair(current, next);
        if (reason) return full(reason);
    }
    for (const key of liveByKey.keys()) {
        if (!incomingByKey.has(key)) return full(`${key} is gone`);
    }
    if (comparison.refusal) return full(comparison.refusal);
    const { edits, planes, touchedIds, held } = comparison;
    return {
        kind: "patch",
        edits: [...edits, ...held.found],
        planes,
        touchedIds: new Set([...touchedIds, ...held.touched]),
        holdingIds: held.touched,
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
