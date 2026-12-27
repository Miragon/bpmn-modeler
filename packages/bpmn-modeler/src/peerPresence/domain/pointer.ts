import type { Peer, PolylinePoint } from "@miragon/bpmn-modeler-types/domain";

import type { Bounds } from "../../kernel/domain/peerChange";
import { isInside } from "./presencePlan";

export interface CanvasView {
    /** The canvas's corner on the screen. */
    readonly left: number;
    readonly top: number;
    /** The diagram's point in that corner. */
    readonly x: number;
    readonly y: number;
    readonly scale: number;
}

function toTenth(value: number): number {
    return Math.round(value * 10) / 10;
}

/** The point of the diagram under a point of the screen, no finer than a pointer needs. */
export function diagramPoint(screen: PolylinePoint, view: CanvasView): PolylinePoint {
    return {
        x: toTenth(view.x + (screen.x - view.left) / view.scale),
        y: toTenth(view.y + (screen.y - view.top) / view.scale),
    };
}

/** Whether two snapshots differ in no more than where the peers point. */
export function onlyPointersMoved(before: readonly Peer[], after: readonly Peer[]): boolean {
    const apartFromPointers = (peers: readonly Peer[]): string =>
        JSON.stringify(
            peers.map(({ clientId, user, canvas }) => [clientId, user, canvas?.selection]),
        );
    return apartFromPointers(before) === apartFromPointers(after);
}

/** Where a peer points in the diagram's root view. */
export function pointerOf({ canvas }: Peer): PolylinePoint | undefined {
    const cursor = canvas?.cursor;
    return cursor && Number.isFinite(cursor.x) && Number.isFinite(cursor.y) ? cursor : undefined;
}

/** Whether a peer's one name stands at the pointer instead of at an outline. */
export function standsAtPointer(pointer: PolylinePoint | undefined, view: Bounds): boolean {
    return pointer !== undefined && isInside(pointer, view);
}
