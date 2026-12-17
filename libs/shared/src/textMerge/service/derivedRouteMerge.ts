import { crossedRoutesOf, routeSidesOf } from "../domain/crossedRoutes";
import {
    type CrossingEditMerge,
    type CrossingEditSides,
    mergeCrossingEdit,
    normalizedSides,
} from "../domain/crossingEdit";
import type { FlowRouteLayoutPort } from "../port/FlowRouteLayoutPort";

/**
 * `mergeCrossingEdit` with the route of each flow both sides re-drew after a
 * move derived as `layout` lays it: each side is read once, and each route
 * laid once, so the gate only reads `routesNotDerived`.
 */
export function mergeCrossingEditDerivingRoutes(
    sides: CrossingEditSides,
    layout: FlowRouteLayoutPort,
): CrossingEditMerge {
    const crossed = crossedRoutesOf(normalizedSides(sides));
    if (!crossed.drawings) return mergeCrossingEdit(crossed.sides);
    const laid = new Map(crossed.relays.map((relay) => [relay.flowId, layout.relaidRoute(relay)]));
    return mergeCrossingEdit(crossed.sides, routeSidesOf(crossed, laid));
}
