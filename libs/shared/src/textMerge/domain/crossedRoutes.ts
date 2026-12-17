import type { CrossingEditSides, CrossingRouteSides } from "./crossingEdit";
import {
    type EdgeDrawing,
    type FlowEnds,
    isHorizontalAt,
    type RouteDrawing,
    routeDrawing,
    routeLines,
} from "./routeDrawing";
import type { RelaidEnd, RouteBox, RoutePoint, RouteRelay } from "./routeRelay";

interface RouteDrawings {
    readonly base: RouteDrawing;
    readonly ours: RouteDrawing;
    readonly theirs: RouteDrawing;
}

/** The flows both sides re-drew where at least one moved an end, read once per side. */
export interface CrossedRoutes {
    readonly sides: CrossingEditSides;
    /** Each side's drawing; `undefined` where a side changed no route, so none crossed. */
    readonly drawings: RouteDrawings | undefined;
    readonly relays: readonly RouteRelay[];
    /** The flows whose route cannot be derived: the merge is refused. */
    readonly notDerivable: readonly string[];
}

/** The route laid for each relay by its flow id; `undefined` where it could not be laid. */
export type LaidRoutes = ReadonlyMap<string, readonly RoutePoint[] | undefined>;

/**
 * The flows both sides re-drew where at least one side moved one of its
 * ends. Each is to be drawn as one modeler that played the sides one after
 * the other: move × move plays the peer first (the peer's route, the end the
 * page moved re-laid); move × bend and bend × move play the bend side first
 * (the bent route, the other side's moved end re-laid). A route bpmn-js
 * re-laid on a move is no edit of the flow. Two bends, and a move of one end
 * by both sides, are left to the other rules. A resized end, a side that
 * moved both ends, a reconnected flow, an end the base does not draw, a flow
 * other than a sequence flow and a boundary event's flow cannot be derived.
 */
export function crossedRoutesOf(sides: CrossingEditSides): CrossedRoutes {
    const drawings = routeDrawingsOf(sides);
    const relays: RouteRelay[] = [];
    const notDerivable: string[] = [];
    if (drawings) {
        for (const [flowId, plan] of plannedRoutes(drawings)) {
            if (plan === "notDerivable") notDerivable.push(flowId);
            else relays.push(plan);
        }
    }
    return { sides, drawings, relays, notDerivable };
}

/**
 * The sides with each laid route written into all three, in each side's own
 * waypoint format at the places its drawing found, so a line merge holds it as
 * no side's change. A route the layout could not lay, or one that leaves out
 * a bend point the bend side added (±1 px), is not written: its flow is named
 * in `routesNotDerived`, and the merge is refused.
 */
export function routeSidesOf(crossed: CrossedRoutes, laid: LaidRoutes): CrossingRouteSides {
    const { sides, drawings } = crossed;
    const routesNotDerived = [...crossed.notDerivable];
    const derived = new Map<string, readonly RoutePoint[]>();
    for (const relay of crossed.relays) {
        const route = laid.get(relay.flowId);
        if (route && !dropsABend(route, relay)) derived.set(relay.flowId, route);
        else routesNotDerived.push(relay.flowId);
    }
    if (!drawings || derived.size === 0) return { ...sides, routesNotDerived };
    return {
        base: withFlowRoutes(sides.base, drawings.base, derived),
        ours: withFlowRoutes(sides.ours, drawings.ours, derived),
        theirs: withFlowRoutes(sides.theirs, drawings.theirs, derived),
        routesNotDerived,
    };
}

function routeDrawingsOf({ base, ours, theirs }: CrossingEditSides): RouteDrawings | undefined {
    const baseRoutes = routeLines(base);
    if (routeLines(ours) === baseRoutes || routeLines(theirs) === baseRoutes) return undefined;
    return { base: routeDrawing(base), ours: routeDrawing(ours), theirs: routeDrawing(theirs) };
}

const samePoints = (a: readonly RoutePoint[], b: readonly RoutePoint[]) =>
    a.length === b.length && a.every((p, index) => p.x === b[index].x && p.y === b[index].y);

const sameBox = (a: RouteBox, b: RouteBox) =>
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

const sameSize = (a: RouteBox, b: RouteBox) => a.width === b.width && a.height === b.height;

function* plannedRoutes(drawings: RouteDrawings): Generator<[string, RouteRelay | "notDerivable"]> {
    const { base, ours, theirs } = drawings;
    for (const [flowId, baseEdge] of base.edges) {
        const oursEdge = ours.edges.get(flowId);
        const theirsEdge = theirs.edges.get(flowId);
        const ends = base.flows.get(flowId);
        if (!oursEdge || !theirsEdge || !ends) continue;
        if (!bothChanged(baseEdge, oursEdge, theirsEdge)) continue;
        const plan = plannedRoute(flowId, ends, drawings, {
            base: baseEdge.points,
            ours: oursEdge.points,
            theirs: theirsEdge.points,
        });
        if (plan !== "unrelated") yield [flowId, plan];
    }
}

function bothChanged(base: EdgeDrawing, ours: EdgeDrawing, theirs: EdgeDrawing): boolean {
    return (
        !samePoints(ours.points, base.points) &&
        !samePoints(theirs.points, base.points) &&
        !samePoints(ours.points, theirs.points)
    );
}

type Side = "ours" | "theirs";

function plannedRoute(
    flowId: string,
    ends: FlowEnds,
    drawings: RouteDrawings,
    routes: Readonly<Record<"base" | Side, readonly RoutePoint[]>>,
): RouteRelay | "notDerivable" | "unrelated" {
    const { base } = drawings;
    const endIds = [ends.source, ends.target] as const;
    const baseShapes = endIds.map((id) => base.shapes.get(id));
    const baseBoxes = baseShapes.map((shape) => shape?.bounds);
    const boxesOf = (side: Side) => endIds.map((id) => drawings[side].shapes.get(id)?.bounds);
    const movedBy = (side: Side) =>
        boxesOf(side).map((box, index) => {
            const baseBox = baseBoxes[index];
            return box !== undefined && baseBox !== undefined && !sameBox(box, baseBox);
        });
    const moved = { ours: movedBy("ours"), theirs: movedBy("theirs") };
    if (!moved.ours.some(Boolean) && !moved.theirs.some(Boolean)) return "unrelated";
    if (moved.ours.some((end, index) => end && moved.theirs[index])) return "unrelated";
    const relaying: Side = moved.ours.some(Boolean) ? "ours" : "theirs";
    const kept: Side = relaying === "ours" ? "theirs" : "ours";
    const reconnected = (["ours", "theirs"] as const).some((side) => {
        const sideEnds = drawings[side].flows.get(flowId);
        return sideEnds?.source !== ends.source || sideEnds.target !== ends.target;
    });
    if (reconnected || moved[relaying].every(Boolean)) return "notDerivable";
    if (ends.type !== "sequenceFlow" || base.types.get(ends.source) === "boundaryEvent") {
        return "notDerivable";
    }
    const relaidEnds: RelaidEnd[] = [];
    for (const [index, id] of endIds.entries()) {
        const baseShape = baseShapes[index];
        if (baseShape === undefined) return "notDerivable";
        const before = baseShape.bounds;
        const movedSide = (["ours", "theirs"] as const).find((side) => moved[side][index]);
        const after = movedSide ? boxesOf(movedSide)[index]! : before;
        if (!sameSize(after, before)) return "notDerivable";
        relaidEnds.push({
            type: base.types.get(id) ?? "",
            before,
            after,
            expanded: baseShape.expanded,
            ...(movedSide ? { movedBy: movedSide === relaying ? "relaying" : "kept" } : {}),
        });
    }
    return {
        flowId,
        flowType: ends.type,
        baseRoute: routes.base,
        keptRoute: routes[kept],
        source: relaidEnds[0],
        target: relaidEnds[1],
        horizontal: isHorizontalAt(base, ends.source),
    };
}

const POINT_TOLERANCE = 1;

const near = (a: RoutePoint, b: RoutePoint) =>
    Math.abs(a.x - b.x) <= POINT_TOLERANCE && Math.abs(a.y - b.y) <= POINT_TOLERANCE;

/**
 * Whether `laid` leaves out a bend point the kept side added or moved: an
 * inner waypoint of its route the base does not hold. Only where the kept
 * side moved no end, so its route change is a bend; a route bpmn-js re-laid
 * on a move holds no bend point of anyone's.
 */
function dropsABend(laid: readonly RoutePoint[], relay: RouteRelay): boolean {
    if (relay.source.movedBy === "kept" || relay.target.movedBy === "kept") return false;
    return relay.keptRoute
        .slice(1, -1)
        .some(
            (bend) =>
                !relay.baseRoute.some((held) => near(held, bend)) &&
                !laid.some((point) => near(point, bend)),
        );
}

/** `text` with each flow's waypoints replaced by `routes`, in the format of its first waypoint. */
function withFlowRoutes(
    text: string,
    drawing: RouteDrawing,
    routes: ReadonlyMap<string, readonly RoutePoint[]>,
): string {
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
