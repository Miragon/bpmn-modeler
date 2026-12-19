import type { Bounds, Point } from "../domain/geometry";

/** The slice of bpmn-js `modeling` the appliers use. */
export interface ModelingLike {
    moveShape(
        shape: unknown,
        delta: Point,
        newParent?: unknown,
        hints?: Record<string, unknown>,
    ): void;
    resizeShape(
        shape: unknown,
        newBounds: Bounds,
        minBounds?: unknown,
        hints?: Record<string, unknown>,
    ): void;
    updateWaypoints(
        connection: unknown,
        newWaypoints: Point[],
        hints?: Record<string, unknown>,
    ): void;
}

export interface ElementRegistryLike {
    get(id: string): unknown;
}
