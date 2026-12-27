import { type PolylinePoint, polylineSegments } from "@miragon/bpmn-modeler-types/domain";

import type { Bounds } from "../../kernel/domain/peerChange";

/** The closed outline `distance` outside a shape. */
export function boxContour({ x, y, width, height }: Bounds, distance: number): PolylinePoint[] {
    const left = x - distance;
    const top = y - distance;
    const right = x + width + distance;
    const bottom = y + height + distance;
    return [
        { x: left, y: top },
        { x: right, y: top },
        { x: right, y: bottom },
        { x: left, y: bottom },
    ];
}

/** Below it, a corner's point would lie more than twice the distance away, so the corner is cut. */
const SHARPEST_MITRE = 0.5;

function moved(point: PolylinePoint, by: PolylinePoint, distance: number): PolylinePoint {
    return { x: point.x + by.x * distance, y: point.y + by.y * distance };
}

/**
 * The closed outline `distance` around a connection: along its one side and back along the other,
 * so the line itself, whose dashes BPMN gives a meaning, stays as drawn. Empty for less than a line.
 */
export function routeContour(
    waypoints: readonly PolylinePoint[],
    distance: number,
): PolylinePoint[] {
    const legs = polylineSegments(waypoints)
        .filter(({ length }) => length > 0)
        .map(({ from, to, length }) => {
            const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
            return { from, to, along, across: { x: along.y, y: -along.x } };
        });
    const first = legs[0];
    const last = legs[legs.length - 1];
    if (!first || !last) return [];

    const side = (offset: number): PolylinePoint[] => [
        moved(moved(first.from, first.along, -distance), first.across, offset),
        ...legs.slice(1).flatMap(({ from, across }, index) => {
            const before = legs[index]!.across;
            const mitre = 1 + before.x * across.x + before.y * across.y;
            return mitre < SHARPEST_MITRE
                ? [moved(from, before, offset), moved(from, across, offset)]
                : [moved(from, { x: before.x + across.x, y: before.y + across.y }, offset / mitre)];
        }),
        moved(moved(last.to, last.along, distance), last.across, offset),
    ];
    return [...side(distance), ...side(-distance).reverse()];
}
