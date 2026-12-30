import { changedReason, FAILED, goneReason } from "./lossWording";

/** The drag diagram-js runs, by its event prefix. */
export interface DragDescriptor {
    readonly prefix: string;
    /** A create that appends to an existing element. */
    readonly hasSource: boolean;
}

interface CarriedDrag {
    /** How a warning names the gesture and its element, e.g. "move of"; only a drag that can lose its element has them. */
    readonly words?: string;
    readonly holdsExistingElements: boolean;
}

// Each one is restarted through its own tool on the re-imported elements.
const CARRIED = {
    "shape.move": { words: "move of", holdsExistingElements: true },
    "connect": { words: "connection from", holdsExistingElements: true },
    "resize": { words: "resize of", holdsExistingElements: true },
    "bendpoint.move": { words: "bendpoint move on", holdsExistingElements: true },
    "connectionSegment.move": { words: "segment move on", holdsExistingElements: true },
    // Its elements are picked on its first move, from the diagram it then shows.
    "spaceTool": { holdsExistingElements: true },
    // Only an append holds an existing element, its source.
    "create": { words: "append to", holdsExistingElements: false },
    // Waits for a press; its hover would still name a removed element.
    "global-connect": { holdsExistingElements: false },
} as const satisfies Readonly<Record<string, CarriedDrag>>;

export type CarriedDragPrefix = keyof typeof CARRIED;

/** What an import of an outside change does with the drag that runs when it clears the diagram. */
export type DragAcrossImport =
    | { readonly kind: "carry"; readonly prefix: CarriedDragPrefix }
    | { readonly kind: "keep" }
    | { readonly kind: "end" };

// They read no element before their release, or read them anew from the registry then.
const KEPT: ReadonlySet<string> = new Set([
    "hand",
    "hand.move",
    "lasso",
    "lasso.selection",
    "spaceTool.selection",
]);

function isCarried(prefix: string): prefix is CarriedDragPrefix {
    return Object.hasOwn(CARRIED, prefix);
}

/** What a drag's tool keeps on `dragging.context().data`. */
export interface DragData {
    readonly shape?: unknown;
    readonly context?: Readonly<Record<string, unknown>>;
}

// Where each drag's own tool keeps the element it acts on.
const HELD_ELEMENT: Readonly<Record<CarriedDragPrefix, (data: DragData) => unknown>> = {
    "shape.move": (data) => data.shape,
    "connect": (data) => data.context?.start,
    "resize": (data) => data.context?.shape,
    "bendpoint.move": (data) => data.context?.connection,
    "connectionSegment.move": (data) => data.context?.connection,
    "spaceTool": () => undefined,
    // Only an append has one, its source.
    "create": (data) => data.context?.source,
    "global-connect": () => undefined,
};

/** The element the drag acts on; a drag no rule knows names its shape, if it has one. */
export function heldElementOf(prefix: string, data: DragData): unknown {
    return isCarried(prefix) ? HELD_ELEMENT[prefix](data) : (data.shape ?? data.context?.shape);
}

// A space tool drag picks its shapes on its first move; diagram-js cancels a create on any change.
const HOLDS_UNKNOWN: ReadonlySet<string> = new Set(["spaceTool", "create"]);

/**
 * The elements a running drag acts on, which a patch must not change under it;
 * `undefined` when that is not known, as for a drag no rule knows.
 */
export function elementsHeldByDrag(prefix: string, data: DragData): readonly unknown[] | undefined {
    if (KEPT.has(prefix)) return [];
    if (!isCarried(prefix) || HOLDS_UNKNOWN.has(prefix)) return undefined;
    const moved = prefix === "shape.move" ? (data.context?.shapes as unknown[] | undefined) : [];
    return [HELD_ELEMENT[prefix](data), ...(moved ?? [])].filter(
        (element) => element !== undefined,
    );
}

function carried(prefix: string): CarriedDrag | undefined {
    return isCarried(prefix) ? CARRIED[prefix] : undefined;
}

/** A drag no rule knows may hold removed elements, so it ends. */
export function dragAcrossImport(prefix: string): DragAcrossImport {
    if (isCarried(prefix)) {
        return { kind: "carry", prefix };
    }
    return { kind: KEPT.has(prefix) ? "keep" : "end" };
}

/** Whether the drag acts on elements the diagram had before it started; a drag no rule knows counts. */
export function holdsExistingElements({ prefix, hasSource }: DragDescriptor): boolean {
    const drag = carried(prefix);
    if (!drag) {
        return !KEPT.has(prefix);
    }
    return drag.holdsExistingElements || hasSource;
}

/** The words a warning names a carried drag with, or `undefined` for a drag no rule knows. */
function carriedDragWords(prefix: string): string | undefined {
    return carried(prefix)?.words;
}

/**
 * Whether a waypoint or segment grabbed by its index means the same grab on the
 * re-imported connection: the index also picks the drag (a reconnect at either end,
 * a waypoint update between), so only an unchanged waypoint count keeps both.
 */
export function waypointGrabCarries(waypointsAtPress: number, liveWaypoints: number): boolean {
    return waypointsAtPress === liveWaypoints;
}

interface Point {
    readonly x: number;
    readonly y: number;
}

/** `point` moved by the offset its shape moved from `before` to `after`. */
export function followShape(point: Point, before: Partial<Point>, after: Partial<Point>): Point {
    return {
        x: point.x + (after.x ?? 0) - (before.x ?? 0),
        y: point.y + (after.y ?? 0) - (before.y ?? 0),
    };
}

/** A drag the import ended. */
export type GestureLoss = LostElementGesture | FailedImportGesture | UnknownGesture;

interface EndedGesture {
    readonly kind: "gesture";
    /** The drag's diagram-js event prefix. */
    readonly drag: string;
}

/** A drag's element that is gone or can no longer take the drag. */
export interface LostElement {
    readonly elementId: string;
    readonly reason: "gone" | "changed";
}

interface LostElementGesture extends EndedGesture, LostElement {}

interface FailedImportGesture extends EndedGesture {
    readonly reason: "failed";
    readonly elementId?: string;
}

/** No rule knows the drag, so it is not known which element it held. */
interface UnknownGesture extends EndedGesture {
    readonly reason: "unknownDrag";
    readonly elementId?: never;
}

function gestureReason(loss: GestureLoss): string {
    switch (loss.reason) {
        case "gone":
            return goneReason(loss.elementId);
        case "changed":
            return changedReason(loss.elementId);
        case "failed":
            return FAILED;
        case "unknownDrag":
            return "the diagram was re-imported while it ran";
    }
}

/** The line a host logs for a drag the import ended. */
export function gestureWarning(loss: GestureLoss): string {
    const { drag, elementId } = loss;
    const gesture =
        elementId === undefined
            ? `"${drag}" drag`
            : `${carriedDragWords(drag) ?? `"${drag}" drag of`} ${elementId}`;
    return `Ended your ${gesture}: ${gestureReason(loss)}`;
}

/**
 * What was selected when the drag passed its threshold: it has taken the selection aside, and its
 * end puts it back. `undefined` while the selection is still in place.
 */
export function selectionSetAside<E>(drag: {
    readonly active?: boolean;
    readonly payload: { readonly previousSelection?: readonly E[] };
}): readonly E[] | undefined {
    return drag.active ? drag.payload.previousSelection : undefined;
}
