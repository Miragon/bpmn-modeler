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
export function carriedDragWords(prefix: string): string | undefined {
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
