import {
    type CarriedDragPrefix,
    followShape,
    waypointGrabCarries,
} from "../domain/dragAcrossImport";

interface Point {
    readonly x: number;
    readonly y: number;
}

interface DiagramElement {
    readonly id: string;
    readonly x?: number;
    readonly y?: number;
    readonly waypoints?: readonly Point[];
}

/** What diagram-js's `dragging.context()` holds of the drag that runs. */
export interface DragContext<P extends string = string> {
    readonly prefix: P;
    readonly active?: boolean;
    readonly localStart: Point;
    readonly payload: {
        readonly originalEvent?: unknown;
        readonly previousSelection?: readonly DiagramElement[];
    };
    readonly data: {
        readonly shape?: DiagramElement;
        readonly context?: Readonly<Record<string, unknown>>;
    };
}

/** The re-imported diagram a held drag restarts on. */
export interface LiveDiagram {
    element(id: string): DiagramElement | undefined;
    graphics(element: DiagramElement): Element;
    tool<T>(name: string): T;
    /** Whether a drag runs; a tool that refuses a start leaves none. */
    dragRuns(): boolean;
}

/** A restart that could not find its element, or found it changed. */
interface LostElement {
    readonly elementId: string;
    readonly changed?: boolean;
}

type Restart = (diagram: LiveDiagram, start: MouseEvent) => LostElement | undefined;

/** A drag the import ended, with what it takes to start it again on the re-imported diagram. */
export interface HeldDrag {
    readonly prefix: string;
    readonly active: boolean;
    readonly localStart: Point;
    /** The pointer's last move; a drag before its threshold has none. */
    readonly pointer: MouseEvent | undefined;
    readonly selectedIds: readonly string[];
    /** Starts the drag through its own tool, from `start`; a create starts at the pointer instead. */
    readonly restart: Restart;
}

interface MoveTool {
    start(event: MouseEvent, element: DiagramElement, activate: boolean): void;
}
interface ConnectTool {
    start(
        event: MouseEvent,
        start: DiagramElement,
        connectionStart: Point,
        activate: boolean,
    ): void;
}
interface ResizeTool {
    activate(event: MouseEvent, shape: DiagramElement, direction: unknown): void;
}
interface BendpointMoveTool {
    start(event: MouseEvent, connection: DiagramElement, index: number, insert: boolean): void;
}
interface ConnectionSegmentMoveTool {
    start(event: MouseEvent, connection: DiagramElement, index: number): void;
}
interface SpaceTool {
    activateMakeSpace(event: MouseEvent): void;
}
interface CreateTool {
    start(event: MouseEvent, elements: unknown, context: object): void;
}
interface GlobalConnectTool {
    start(event: MouseEvent, activate: boolean): void;
}

function elementOf(value: unknown): DiagramElement {
    return value as DiagramElement;
}

function lost(elementId: string): LostElement {
    return { elementId };
}

/** Restarts on the element with the id `held` had, or reports it gone or refusing the drag. */
function onLiveElement(
    held: DiagramElement,
    restart: (
        element: DiagramElement,
        diagram: LiveDiagram,
        start: MouseEvent,
    ) => LostElement | void,
): Restart {
    return (diagram, start) => {
        const element = diagram.element(held.id);
        if (!element) {
            return lost(held.id);
        }
        const refused = restart(element, diagram, start);
        if (refused) {
            return refused;
        }
        return diagram.dragRuns() ? undefined : { elementId: held.id, changed: true };
    };
}

/**
 * @param waypointsAtPress The preview reshapes the held connection from the drag's
 *   start on, so its tool's own copy of the pressed waypoints, if any, counts.
 */
function onLiveConnection(
    held: DiagramElement,
    waypointsAtPress: readonly Point[] | undefined,
    restart: (connection: DiagramElement, diagram: LiveDiagram, start: MouseEvent) => void,
): Restart {
    const pressedCount = (waypointsAtPress ?? held.waypoints ?? []).length;
    return onLiveElement(held, (connection, diagram, start) => {
        if (!waypointGrabCarries(pressedCount, connection.waypoints?.length ?? 0)) {
            return { elementId: held.id, changed: true };
        }
        restart(connection, diagram, start);
        return undefined;
    });
}

type RestartReader = (context: DragContext, pointer: MouseEvent | undefined) => Restart;

// The arguments each tool's own start took, read back from the drag it started.
const RESTARTS: Readonly<Record<CarriedDragPrefix, RestartReader>> = {
    "shape.move": ({ data }) =>
        onLiveElement(elementOf(data.shape), (shape, diagram, start) => {
            // Move skips a press whose target is a `djs-hit-no-move` hit.
            Object.defineProperty(start, "target", { value: diagram.graphics(shape) });
            diagram.tool<MoveTool>("move").start(start, shape, false);
        }),
    "connect": ({ data }) => {
        const before = elementOf(data.context?.start);
        const connectionStart = data.context?.connectionStart as Point;
        return onLiveElement(before, (source, diagram, start) => {
            diagram
                .tool<ConnectTool>("connect")
                .start(start, source, followShape(connectionStart, before, source), false);
        });
    },
    "resize": ({ data }) =>
        onLiveElement(elementOf(data.context?.shape), (shape, diagram, start) => {
            diagram.tool<ResizeTool>("resize").activate(start, shape, data.context?.direction);
        }),
    "bendpoint.move": ({ data }) => {
        const index = data.context?.bendpointIndex as number;
        return onLiveConnection(
            elementOf(data.context?.connection),
            data.context?.waypoints as readonly Point[] | undefined,
            (flow, diagram, start) => {
                diagram
                    .tool<BendpointMoveTool>("bendpointMove")
                    .start(start, flow, index, Boolean(data.context?.insert));
            },
        );
    },
    "connectionSegment.move": ({ data }) => {
        const index = data.context?.segmentEndIndex as number;
        return onLiveConnection(
            elementOf(data.context?.connection),
            data.context?.originalWaypoints as readonly Point[] | undefined,
            (flow, diagram, start) => {
                diagram
                    .tool<ConnectionSegmentMoveTool>("connectionSegmentMove")
                    .start(start, flow, index);
            },
        );
    },
    "spaceTool": () => (diagram, start) => {
        diagram.tool<SpaceTool>("spaceTool").activateMakeSpace(start);
        return undefined;
    },
    // Started where the pointer is, so diagram-js's hover fix finds the live element under it.
    "create": ({ data }, pointer) => {
        const createWith =
            (source: DiagramElement | undefined): Restart =>
            (diagram, start) => {
                diagram.tool<CreateTool>("create").start(pointer ?? start, data.context?.elements, {
                    hints: data.context?.hints,
                    source,
                });
                return undefined;
            };
        const source = data.context?.source;
        if (!source) {
            return createWith(undefined);
        }
        return onLiveElement(elementOf(source), (live, diagram, start) =>
            createWith(live)(diagram, start),
        );
    },
    "global-connect": (_context, pointer) => (diagram, start) => {
        diagram.tool<GlobalConnectTool>("globalConnect").start(pointer ?? start, false);
        return undefined;
    },
};

function pointerOf(event: unknown): MouseEvent | undefined {
    return event instanceof MouseEvent ? event : undefined;
}

/** Holds a drag `dragAcrossImport` carries, before the import removes its elements. */
export function holdDrag(
    context: DragContext<CarriedDragPrefix>,
    selectedIds: readonly string[],
): HeldDrag {
    const pointer = pointerOf(context.payload.originalEvent);
    return {
        prefix: context.prefix,
        active: Boolean(context.active),
        localStart: context.localStart,
        pointer,
        selectedIds,
        restart: RESTARTS[context.prefix](context, pointer),
    };
}
