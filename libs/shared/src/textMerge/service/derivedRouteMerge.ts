import { crossedRoutesOf, routeSidesOf } from "../domain/crossedRoutes";
import {
    type CrossingEditMerge,
    type CrossingEditSides,
    mergeCrossingEdit,
    normalizedSides,
} from "../domain/crossingEdit";
import type { FlowRouteLayoutPort } from "../port/FlowRouteLayoutPort";
import { withTextReadings } from "../domain/textReading";

/**
 * `mergeCrossingEdit` with the route of each flow both sides re-drew after a
 * move derived as `layout` lays it: each side is read once, and each route
 * and the relaying side's move alone laid once, so the gate only reads the
 * merge.
 */
export function mergeCrossingEditDerivingRoutes(
    sides: CrossingEditSides,
    layout: FlowRouteLayoutPort,
): CrossingEditMerge {
    return withTextReadings(() => {
        const crossed = crossedRoutesOf(normalizedSides(sides));
        if (!crossed.drawings) return mergeCrossingEdit(crossed.sides);
        const relays = [...crossed.relays, ...crossed.movesAlone.map(({ relay }) => relay)];
        const laid = new Map(relays.map((relay) => [relay, layout.relaidRoute(relay)]));
        return mergeCrossingEdit(crossed.sides, routeSidesOf(crossed, laid));
    });
}
