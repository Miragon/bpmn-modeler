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
    /** For each relay, the relaying side's move, to be laid alone on the base route. */
    readonly movesAlone: readonly MoveAlone[];
    /** The flows whose route cannot be derived: the merge is refused. */
    readonly notDerivable: readonly string[];
}

/**
 * The relaying side's move of an end, as a relay of the base route, and the
 * route that side drew. A side whose route is not its move laid alone also
 * bent the flow, and the relay of its move onto the kept route would drop
 * that bend. The kept side's bends stay in the kept route.
 */
export interface MoveAlone {
    readonly relay: RouteRelay;
    readonly drawn: readonly RoutePoint[];
}

/** The route laid for each relay, a move alone's included; `undefined` where it could not be laid. */
export type LaidRoutes = ReadonlyMap<RouteRelay, readonly RoutePoint[] | undefined>;

/**
 * The flows both sides re-drew where at least one side moved one of its
 * ends. Each is to be drawn as one modeler that played the sides one after
 * the other: move × move plays the peer first (the peer's route, the end the
 * page moved re-laid); move × bend and bend × move play the bend side first
 * (the bent route, the other side's moved end re-laid). A route bpmn-js
 * re-laid on a move is no edit of the flow. The re-laid side's move is also
 * laid alone on the base route, to tell whether that side bent the flow too.
 * Two bends, and a move of one end by both sides, are left to the other
 * rules. A resized end, a side that moved both ends, a reconnected flow, an
 * end the base does not draw, a flow other than a sequence flow and a
 * boundary event's flow cannot be derived.
 */
export function crossedRoutesOf(sides: CrossingEditSides): CrossedRoutes {
    const drawings = routeDrawingsOf(sides);
    const relays: RouteRelay[] = [];
    const movesAlone: MoveAlone[] = [];
    const notDerivable: string[] = [];
    if (drawings) {
        for (const [flowId, plan] of plannedRoutes(drawings)) {
            if (plan === "notDerivable") {
                notDerivable.push(flowId);
            } else {
                relays.push(plan.relay);
                movesAlone.push(plan.moveAlone);
            }
        }
    }
    return { sides, drawings, relays, movesAlone, notDerivable };
}

/**
 * The sides with each laid route written into all three, in each side's own
 * waypoint format at the places its drawing found, so a line merge holds it as
 * no side's change; its flow is named in `routesDerived`. A route is not
 * written, and its flow is named in `routesNotDerived`, which refuses the
 * merge, where the layout could not lay it, where it leaves out a bend point
 * the bend side added, or where the relaying side drew another route than its
 * move laid alone (±1 px): that side bent the flow too.
 */
export function routeSidesOf(crossed: CrossedRoutes, laid: LaidRoutes): CrossingRouteSides {
    const { sides, drawings } = crossed;
    const routesNotDerived = [...crossed.notDerivable];
    const derived = new Map<string, readonly RoutePoint[]>();
    const bentWithAMove = new Set(
        crossed.movesAlone
            .filter(({ relay, drawn }) => !sameRoute(laid.get(relay), drawn))
            .map(({ relay }) => relay.flowId),
    );
    for (const relay of crossed.relays) {
        const route = laid.get(relay);
        if (route && !bentWithAMove.has(relay.flowId) && !dropsABend(route, relay)) {
            derived.set(relay.flowId, route);
        } else {
            routesNotDerived.push(relay.flowId);
        }
    }
    const routesDerived = [...derived.keys()];
    if (!drawings || derived.size === 0) return { ...sides, routesNotDerived, routesDerived };
    return {
        base: withFlowRoutes(sides.base, drawings.base, derived),
        ours: withFlowRoutes(sides.ours, drawings.ours, derived),
        theirs: withFlowRoutes(sides.theirs, drawings.theirs, derived),
        routesNotDerived,
        routesDerived,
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

interface PlannedRoute {
    readonly relay: RouteRelay;
    readonly moveAlone: MoveAlone;
}

function* plannedRoutes(
    drawings: RouteDrawings,
): Generator<[string, PlannedRoute | "notDerivable"]> {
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
): PlannedRoute | "notDerivable" | "unrelated" {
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
    const relay: RouteRelay = {
        flowId,
        flowType: ends.type,
        baseRoute: routes.base,
        keptRoute: routes[kept],
        source: relaidEnds[0],
        target: relaidEnds[1],
        horizontal: isHorizontalAt(base, ends.source),
    };
    const alone = (end: RelaidEnd): RelaidEnd => {
        const { movedBy, ...unmoved } = end;
        return movedBy === "relaying" ? end : { ...unmoved, after: end.before };
    };
    const moveAlone = {
        relay: {
            ...relay,
            keptRoute: routes.base,
            source: alone(relay.source),
            target: alone(relay.target),
        },
        drawn: routes[relaying],
    };
    return { relay, moveAlone };
}

const POINT_TOLERANCE = 1;

const near = (a: RoutePoint, b: RoutePoint) =>
    Math.abs(a.x - b.x) <= POINT_TOLERANCE && Math.abs(a.y - b.y) <= POINT_TOLERANCE;

const sameRoute = (laid: readonly RoutePoint[] | undefined, drawn: readonly RoutePoint[]) =>
    laid?.length === drawn.length && laid.every((point, index) => near(point, drawn[index]));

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
                    .replace(/(\sx\s*=\s*)(["'])[^"']*\2/, `$1$2${x}$2`)
                    .replace(/(\sy\s*=\s*)(["'])[^"']*\2/, `$1$2${y}$2`),
            )
            .join(edge.separator);
        written = written.slice(0, edge.start) + waypoints + written.slice(edge.end);
    }
    return written;
}
