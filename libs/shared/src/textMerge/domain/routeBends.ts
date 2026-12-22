import type { RoutePoint, RouteRelay } from "./routeRelay";

const POINT_TOLERANCE = 1;

type Route = readonly RoutePoint[];

const alike = (a: number, b: number) => Math.abs(a - b) <= POINT_TOLERANCE;

const near = (a: RoutePoint, b: RoutePoint) => alike(a.x, b.x) && alike(a.y, b.y);

const holds = (route: Route, point: RoutePoint) => route.some((held) => near(held, point));

/** Whether both routes hold the same points, ±1 px; a route that could not be laid is like no other. */
export const sameRoute = (laid: Route | undefined, drawn: Route): boolean =>
    laid?.length === drawn.length && laid.every((point, index) => near(point, drawn[index]));

/**
 * The bends the kept side drew that `laid` leaves out, ±1 px: the inner
 * waypoints of its route the base does not hold. Where that side moved an end
 * too, `laidForItsMove` is the route bpmn-js lays for the move alone, whose
 * points are no one's bends. A right-angled corner is then a bend only by the
 * segments it bounds, as several moves in a row lay such corners as well, and
 * the re-lay of the other end slides a corner along its segment.
 */
export function bendsDropped(
    laid: Route,
    { baseRoute, keptRoute }: Pick<RouteRelay, "baseRoute" | "keptRoute">,
    laidForItsMove?: Route,
): RoutePoint[] {
    const accounted = [...baseRoute, ...(laidForItsMove ?? []), ...laid];
    return keptRoute.filter(
        (point, at) =>
            isInner(keptRoute, at) &&
            !holds(accounted, point) &&
            !(laidForItsMove && cornerSlid(keptRoute, at, laid)),
    );
}

const isInner = (route: Route, at: number) => at > 0 && at < route.length - 1;

/**
 * Whether the point is a right-angled corner and `laid` still runs along its
 * segments between inner points, or, where it is the one corner between the
 * route's ends, along one of its two segments: the end bounds the other.
 */
function cornerSlid(route: Route, at: number, laid: Route): boolean {
    const before = directionOf(route[at - 1], route[at]);
    const after = directionOf(route[at], route[at + 1]);
    if (!before || !after || before === after) return false;
    const kept = (start: number) => runsAlong(laid, route[start], route[start + 1]);
    const inner = [at - 1, at].filter(
        (start) => isInner(route, start) && isInner(route, start + 1),
    );
    return inner.length > 0 ? inner.every(kept) : kept(at - 1) || kept(at);
}

function runsAlong(laid: Route, from: RoutePoint, to: RoutePoint): boolean {
    const direction = directionOf(from, to);
    const across = direction === "vertical" ? "x" : "y";
    return laid.some(
        (point, at) =>
            at > 0 &&
            directionOf(laid[at - 1], point) === direction &&
            alike(point[across], from[across]),
    );
}

function directionOf(from: RoutePoint, to: RoutePoint): "horizontal" | "vertical" | undefined {
    const [sameX, sameY] = [alike(from.x, to.x), alike(from.y, to.y)];
    if (sameX === sameY) return undefined;
    return sameX ? "vertical" : "horizontal";
}
