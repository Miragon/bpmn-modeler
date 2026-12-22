/** The drawn routes of a model text's flows, and when two of them count as one. */

import { bendsDropped, type CrossingEditSides } from "@miragon/bpmn-modeler-shared";

import { BPMNDI_NS, DI_NS, misplacedElements } from "./mergedModel";

const ROUTE_TOLERANCE_PX = 1;

export interface RoutePoint {
    readonly x: number;
    readonly y: number;
}

export type Route = readonly RoutePoint[];

/** Each edge's waypoints, by the id of the flow it draws. */
export function routesOf(xml: string): Map<string, Route> {
    return new Map(
        edgesOf(new DOMParser().parseFromString(xml, "application/xml")).map((edge) => [
            flowIdOf(edge),
            waypointsOf(edge).map((point) => ({
                x: Number(point.getAttribute("x")),
                y: Number(point.getAttribute("y")),
            })),
        ]),
    );
}

function nearPoint(a: RoutePoint, b: RoutePoint): boolean {
    return Math.abs(a.x - b.x) <= ROUTE_TOLERANCE_PX && Math.abs(a.y - b.y) <= ROUTE_TOLERANCE_PX;
}

/** Whether both routes are drawn and lie on each other, point by point, ±1 px. */
export function sameRoute(a: Route | undefined, b: Route | undefined): boolean {
    return !!a && !!b && a.length === b.length && a.every((point, at) => nearPoint(point, b[at]));
}

/** The bend points a side drew: the inner points of its route that none of `laid`, the routes it did not draw, holds. */
export function bendsDrawn(
    drawn: Route | undefined,
    laid: ReadonlyArray<Route | undefined>,
): RoutePoint[] {
    return bendsMissing(
        laid.flatMap((route) => route ?? []),
        (drawn ?? []).slice(1, -1),
    );
}

/** Those of `bends` the route does not hold, ±1 px. */
export function bendsMissing(route: Route | undefined, bends: readonly RoutePoint[]): RoutePoint[] {
    return bends.filter((bend) => !route?.some((point) => nearPoint(point, bend)));
}

/** A side's route of a flow, with what tells its bends from the points bpmn-js laid. */
export interface SideRoute {
    readonly baseRoute: Route;
    readonly keptRoute: Route;
    /** The route its move of an end lays alone, where it moved one. */
    readonly laidForItsMove?: Route;
}

/** A flow's route after both sides' changes, played by one bpmn-js. */
export interface PlayedRoute {
    readonly route: Route | undefined;
    /** What each side drew, whose bends the play itself may lack: bpmn-js drops a redundant point. */
    readonly sides: readonly SideRoute[];
}

/** The bends either side drew that `written` lacks, by the rule the host's merge refuses by. */
export function bendsLeftOut(
    written: Route | undefined,
    { sides }: Pick<PlayedRoute, "sides">,
): RoutePoint[] {
    return sides.flatMap((side) => bendsDropped(written ?? [], side, side.laidForItsMove));
}

/** The flows of `played` whose route in `text` is the played one and holds every bend the sides drew. */
export function flowsOnPlay(
    text: string,
    played: ReadonlyMap<string, PlayedRoute>,
): ReadonlySet<string> {
    const routes = routesOf(text);
    return new Set(
        [...played]
            .filter(([id, play]) => {
                const written = routes.get(id);
                return sameRoute(written, play.route) && bendsLeftOut(written, play).length === 0;
            })
            .map(([id]) => id),
    );
}

/**
 * `misplacedElements`, with the routes of `onPlay` left to the play that
 * already judged them: neither side drew one. The rest of such an edge is
 * still held to the sides.
 */
export function misplacedOffPlay(
    { base, ours, theirs }: CrossingEditSides,
    merged: string,
    onPlay: ReadonlySet<string> | undefined,
): string[] | undefined {
    const judged = (text: string) => withoutRoutes(text, onPlay ?? new Set());
    return misplacedElements(judged(base), judged(ours), judged(theirs), judged(merged));
}

function withoutRoutes(xml: string, flowIds: ReadonlySet<string>): string {
    if (flowIds.size === 0) return xml;
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    for (const edge of edgesOf(parsed)) {
        if (flowIds.has(flowIdOf(edge))) for (const point of waypointsOf(edge)) point.remove();
    }
    return new XMLSerializer().serializeToString(parsed);
}

function edgesOf(parsed: Document): Element[] {
    return [...parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNEdge")];
}

function flowIdOf(edge: Element): string {
    return edge.getAttribute("bpmnElement") ?? "";
}

function waypointsOf(edge: Element): Element[] {
    return [...edge.getElementsByTagNameNS(DI_NS, "waypoint")];
}
