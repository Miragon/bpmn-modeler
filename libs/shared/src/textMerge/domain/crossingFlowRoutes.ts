import {
    importedDockings,
    movedDocking,
    relaidFlowRoute,
    type RouteEnd,
    type RoutePoint,
} from "./relaidFlowRoute";
import { xmlAttribute, xmlTags } from "./xmlTags";

interface Box {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

interface ShapeDrawing {
    readonly bounds: Box;
    readonly expanded: boolean;
    /** `isHorizontal`, which only a pool or lane sets. */
    readonly horizontal: boolean;
}

interface EdgeDrawing {
    readonly points: RoutePoint[];
    /** The first waypoint tag's start and the last one's end. */
    readonly start: number;
    readonly end: number;
    readonly firstTag: string;
    /** What stands between two waypoint tags: a line break and the indent. */
    readonly separator: string;
}

interface FlowEnds {
    readonly type: string;
    readonly source: string;
    readonly target: string;
}

interface RouteDrawing {
    readonly types: Map<string, string>;
    readonly flows: Map<string, FlowEnds>;
    readonly shapes: Map<string, ShapeDrawing>;
    readonly edges: Map<string, EdgeDrawing>;
    /** The process each element lies in. */
    readonly processOf: Map<string, string>;
    /** The pool drawing each process. */
    readonly poolOf: Map<string, string>;
}

/** The three texts of a crossing edit (`CrossingEditSides`, whose module imports this one). */
interface RouteSides {
    readonly base: string;
    readonly ours: string;
    readonly theirs: string;
}

const DI_TAGS = new Set([
    "BPMNDiagram",
    "BPMNPlane",
    "BPMNShape",
    "BPMNEdge",
    "BPMNLabel",
    "BPMNLabelStyle",
    "Bounds",
    "Font",
    "waypoint",
]);

const numberIn = (attributes: string, name: string) => Number(xmlAttribute(attributes, name));

/** One pass over `text`: its elements, flows, shapes and routes, by the ids it gives them. */
function routeDrawing(text: string): RouteDrawing {
    const drawing: RouteDrawing = {
        types: new Map(),
        flows: new Map(),
        shapes: new Map(),
        edges: new Map(),
        processOf: new Map(),
        poolOf: new Map(),
    };
    const processes: string[] = [];
    let shape: { id: string; expanded: boolean; horizontal: boolean } | undefined;
    let edge:
        { id: string; points: RoutePoint[]; tags: { start: number; end: number }[] } | undefined;
    for (const tag of xmlTags(text)) {
        const { localName, attributes } = tag;
        if (tag.closing) {
            if (localName === "process") processes.pop();
            if (localName === "BPMNShape") shape = undefined;
            if (localName === "BPMNEdge" && edge) {
                const [first, second] = edge.tags;
                const last = edge.tags[edge.tags.length - 1];
                if (first) {
                    drawing.edges.set(edge.id, {
                        points: edge.points,
                        start: first.start,
                        end: last.end,
                        firstTag: text.slice(first.start, first.end),
                        separator: second ? text.slice(first.end, second.start) : "\n",
                    });
                }
                edge = undefined;
            }
            continue;
        }
        if (localName === "BPMNShape") {
            const id = xmlAttribute(attributes, "bpmnElement");
            shape =
                id === undefined || tag.selfClosing
                    ? undefined
                    : {
                          id,
                          expanded: xmlAttribute(attributes, "isExpanded") === "true",
                          horizontal: xmlAttribute(attributes, "isHorizontal") !== "false",
                      };
        } else if (localName === "Bounds" && shape) {
            drawing.shapes.set(shape.id, {
                bounds: {
                    x: numberIn(attributes, "x"),
                    y: numberIn(attributes, "y"),
                    width: numberIn(attributes, "width"),
                    height: numberIn(attributes, "height"),
                },
                expanded: shape.expanded,
                horizontal: shape.horizontal,
            });
            // The label's bounds come after the shape's own.
            shape = undefined;
        } else if (localName === "BPMNEdge") {
            const id = xmlAttribute(attributes, "bpmnElement");
            edge = id === undefined || tag.selfClosing ? undefined : { id, points: [], tags: [] };
        } else if (localName === "waypoint" && edge) {
            edge.points.push({ x: numberIn(attributes, "x"), y: numberIn(attributes, "y") });
            edge.tags.push({ start: tag.start, end: tag.end });
        } else if (!DI_TAGS.has(localName)) {
            const id = xmlAttribute(attributes, "id");
            if (id === undefined) continue;
            drawing.types.set(id, localName);
            const process = processes[processes.length - 1];
            if (process !== undefined) drawing.processOf.set(id, process);
            if (localName === "process" && !tag.selfClosing) processes.push(id);
            const processRef = xmlAttribute(attributes, "processRef");
            if (localName === "participant" && processRef !== undefined) {
                drawing.poolOf.set(processRef, id);
            }
            const source = xmlAttribute(attributes, "sourceRef");
            const target = xmlAttribute(attributes, "targetRef");
            if (source !== undefined && target !== undefined) {
                drawing.flows.set(id, { type: localName, source, target });
            }
        }
    }
    return drawing;
}

const samePoints = (a: readonly RoutePoint[], b: readonly RoutePoint[]) =>
    a.length === b.length && a.every((p, index) => p.x === b[index].x && p.y === b[index].y);

const sameBox = (a: Box, b: Box) =>
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export interface CrossingFlowRoute {
    readonly flowId: string;
    /** `undefined` where the route cannot be derived: the merge is refused. */
    readonly route: RoutePoint[] | undefined;
}

/**
 * The route of each flow both sides re-drew where at least one side moved one
 * of its ends, as one modeler would draw it had the sides edited one after
 * the other (`relaidFlowRoute`). Move × move plays the peer first: the peer's
 * route with the end the page moved re-laid. Move × bend and bend × move play
 * the bend side first: the bent route with the other side's moved end re-laid.
 * A route bpmn-js re-laid on a move is no edit of the flow, so the two edits
 * are of different elements. Two bends and a move of one end by both sides
 * are left to the other rules; a resized end, a side that moved both ends, a
 * reconnected flow and a re-laid route that drops a bend point get no route.
 */
export function crossingFlowRoutes(sides: RouteSides): CrossingFlowRoute[] {
    const drawings = routeDrawingsOf(sides);
    return drawings ? plannedRoutes(drawings) : [];
}

/** The three sides with each derived route in place of the waypoints every side holds. */
export interface CrossingRouteSides extends RouteSides {
    /** The flows of `crossingFlowRoutes` whose route cannot be derived: the merge is refused. */
    readonly routesNotDerived: readonly string[];
}

/**
 * The sides with the route of each flow of `crossingFlowRoutes` written into
 * all three, so a line merge holds it as no side's change; each text is read
 * once, and its waypoints are replaced where that reading found them.
 */
export function crossingRouteSides(sides: RouteSides): CrossingRouteSides {
    const drawings = routeDrawingsOf(sides);
    if (!drawings) return { ...sides, routesNotDerived: [] };
    const derived = new Map<string, RoutePoint[]>();
    const routesNotDerived: string[] = [];
    for (const { flowId, route } of plannedRoutes(drawings)) {
        if (route) derived.set(flowId, route);
        else routesNotDerived.push(flowId);
    }
    return {
        base: withFlowRoutes(sides.base, drawings.base, derived),
        ours: withFlowRoutes(sides.ours, drawings.ours, derived),
        theirs: withFlowRoutes(sides.theirs, drawings.theirs, derived),
        routesNotDerived,
    };
}

interface RouteDrawings {
    readonly base: RouteDrawing;
    readonly ours: RouteDrawing;
    readonly theirs: RouteDrawing;
}

/** Each side's drawing, or `undefined` where a side changed no route and none is crossed. */
function routeDrawingsOf({ base, ours, theirs }: RouteSides): RouteDrawings | undefined {
    const baseRoutes = routeLines(base);
    if (routeLines(ours) === baseRoutes || routeLines(theirs) === baseRoutes) return undefined;
    return { base: routeDrawing(base), ours: routeDrawing(ours), theirs: routeDrawing(theirs) };
}

function plannedRoutes({ base, ours, theirs }: RouteDrawings): CrossingFlowRoute[] {
    const routes: CrossingFlowRoute[] = [];
    for (const [flowId, baseEdge] of base.edges) {
        const oursEdge = ours.edges.get(flowId);
        const theirsEdge = theirs.edges.get(flowId);
        if (!oursEdge || !theirsEdge) continue;
        if (samePoints(oursEdge.points, baseEdge.points)) continue;
        if (samePoints(theirsEdge.points, baseEdge.points)) continue;
        if (samePoints(oursEdge.points, theirsEdge.points)) continue;
        const ends = base.flows.get(flowId);
        if (!ends) continue;
        const route = derivedRoute(flowId, ends, base, ours, theirs, {
            base: baseEdge.points,
            ours: oursEdge.points,
            theirs: theirsEdge.points,
        });
        if (route !== "unrelated") routes.push({ flowId, route });
    }
    return routes;
}

const ROUTE_LINE = /^.*<(?:[\w-]+:)?(?:BPMNEdge|waypoint)\b.*$/gm;

/** Every edge and waypoint line in order: a side whose lines equal the base's changed no route. */
function routeLines(text: string): string {
    return (text.match(ROUTE_LINE) ?? []).join("\n");
}

function derivedRoute(
    flowId: string,
    ends: FlowEnds,
    base: RouteDrawing,
    ours: RouteDrawing,
    theirs: RouteDrawing,
    routes: {
        readonly base: RoutePoint[];
        readonly ours: RoutePoint[];
        readonly theirs: RoutePoint[];
    },
): RoutePoint[] | undefined | "unrelated" {
    const endIds = [ends.source, ends.target];
    const reconnected = [ours, theirs].some((side) => {
        const sideEnds = side.flows.get(flowId);
        return sideEnds?.source !== ends.source || sideEnds.target !== ends.target;
    });
    const baseBoxes = endIds.map((id) => base.shapes.get(id)?.bounds);
    const sideBoxes = (side: RouteDrawing) => endIds.map((id) => side.shapes.get(id)?.bounds);
    const [oursBoxes, theirsBoxes] = [sideBoxes(ours), sideBoxes(theirs)];
    const moved = (boxes: (Box | undefined)[]) =>
        boxes.map((box, index) => {
            const baseBox = baseBoxes[index];
            return box !== undefined && baseBox !== undefined && !sameBox(box, baseBox);
        });
    const [oursMoved, theirsMoved] = [moved(oursBoxes), moved(theirsBoxes)];
    if (!oursMoved.some(Boolean) && !theirsMoved.some(Boolean)) return "unrelated";
    if (oursMoved.some((end, index) => end && theirsMoved[index])) return "unrelated";
    if (reconnected || baseBoxes.includes(undefined)) return undefined;
    const relaidBy = oursMoved.some(Boolean) ? "ours" : "theirs";
    const relaidMoved = relaidBy === "ours" ? oursMoved : theirsMoved;
    if (relaidMoved.every(Boolean)) return undefined;
    const merged = endIds.map((_id, index) => {
        if (oursMoved[index]) return oursBoxes[index];
        if (theirsMoved[index]) return theirsBoxes[index];
        return baseBoxes[index];
    });
    if (merged.some((box, index) => box!.width !== baseBoxes[index]!.width)) return undefined;
    if (merged.some((box, index) => box!.height !== baseBoxes[index]!.height)) return undefined;
    const endOf = (index: number): RouteEnd => {
        const box = merged[index]!;
        const baseBox = baseBoxes[index]!;
        return {
            type: base.types.get(endIds[index]) ?? "",
            ...box,
            expanded: base.shapes.get(endIds[index])?.expanded,
            delta: relaidMoved[index] ? { x: box.x - baseBox.x, y: box.y - baseBox.y } : undefined,
        };
    };
    // One modeler keeps each end's docking from the import through a bend, and shifts it on a move.
    const baseDockings = importedDockings(routes.base, baseBoxes[0]!, baseBoxes[1]!);
    const [sourceDocking, targetDocking] = [baseDockings.source, baseDockings.target].map(
        (docking, index) =>
            relaidBy === "ours" && theirsMoved[index]
                ? movedDocking(docking, baseBoxes[index]!, theirsBoxes[index]!)
                : docking,
    );
    const kept = relaidBy === "ours" ? routes.theirs : routes.ours;
    const route = relaidFlowRoute({
        flowType: ends.type,
        route: kept,
        dockings: { source: sourceDocking, target: targetDocking },
        source: endOf(0),
        target: endOf(1),
        horizontal: horizontalOf(base, ends.source),
    });
    // The side that kept its ends bent the route: a bend point bpmn-js lays away would be lost unseen.
    const keptSideMoved = relaidBy === "ours" ? theirsMoved : oursMoved;
    if (route && !keptSideMoved.some(Boolean) && dropsABend(route, kept, routes.base)) {
        return undefined;
    }
    return route;
}

const POINT_TOLERANCE = 1;

const near = (a: RoutePoint, b: RoutePoint) =>
    Math.abs(a.x - b.x) <= POINT_TOLERANCE && Math.abs(a.y - b.y) <= POINT_TOLERANCE;

/** Whether `route` misses a bend point `bent` added or moved: an inner waypoint `base` does not hold. */
function dropsABend(
    route: readonly RoutePoint[],
    bent: readonly RoutePoint[],
    base: readonly RoutePoint[],
): boolean {
    return bent
        .slice(1, -1)
        .some(
            (point) =>
                !base.some((held) => near(held, point)) && !route.some((laid) => near(laid, point)),
        );
}

function horizontalOf(drawing: RouteDrawing, elementId: string): boolean {
    const process = drawing.processOf.get(elementId);
    const pool = process === undefined ? undefined : drawing.poolOf.get(process);
    return pool === undefined ? true : (drawing.shapes.get(pool)?.horizontal ?? true);
}

/** `text` with each flow's waypoints replaced by `routes`, in the format of its first waypoint. */
function withFlowRoutes(
    text: string,
    drawing: RouteDrawing,
    routes: ReadonlyMap<string, readonly RoutePoint[]>,
): string {
    if (routes.size === 0) return text;
    const edges = [...drawing.edges]
        .filter(([flowId]) => routes.has(flowId))
        .sort(([, a], [, b]) => b.start - a.start);
    let written = text;
    for (const [flowId, edge] of edges) {
        const waypoints = routes
            .get(flowId)!
            .map(({ x, y }) =>
                edge.firstTag
                    .replace(/(\sx\s*=\s*")[^"]*"/, `$1${x}"`)
                    .replace(/(\sy\s*=\s*")[^"]*"/, `$1${y}"`),
            )
            .join(edge.separator);
        written = written.slice(0, edge.start) + waypoints + written.slice(edge.end);
    }
    return written;
}
