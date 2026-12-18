import type { RoutePoint, RouteRelay } from "../domain/routeRelay";

/** How a modeler lays a flow's route after a move of one of its ends. */
export interface FlowRouteLayoutPort {
    /**
     * The route the modeler lays for `relay.keptRoute` after the relaying
     * side's move, cropped at both ends' outlines; `undefined` where it would
     * not dock an end, or does not lay such a flow this way.
     */
    relaidRoute(relay: RouteRelay): readonly RoutePoint[] | undefined;
}
