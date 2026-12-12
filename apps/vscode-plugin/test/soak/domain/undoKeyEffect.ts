import { shapeBoundsIn } from "./bpmnTextFacts";
import type { UndoObservation } from "./tryObservation";

/** The room just before our own edit, just before the key, and once the key settled. */
export interface UndoKeyRooms {
    readonly beforeOwnEdit: string;
    readonly beforeKey: string;
    readonly afterKey: string;
}

/** Whether both texts place the shape, and at the same spot; `null` when one lacks it. */
function samePlace(before: string, after: string, elementId: string): boolean | null {
    const from = shapeBoundsIn(before, elementId);
    const to = shapeBoundsIn(after, elementId);
    if (from === null || to === null) return null;
    return from.x === to.x && from.y === to.y;
}

/** The shape is in both texts, at another spot in `after`. */
export function movedBetween(before: string, after: string, elementId: string): boolean {
    return samePlace(before, after, elementId) === false;
}

/** What one Ctrl+Z took back of what the room held just before it: our move of `ownElement`, the peer's change. */
export function undoEffect(
    { beforeOwnEdit, beforeKey, afterKey }: UndoKeyRooms,
    ownElement: string,
    peerChangeIn: (text: string) => boolean,
): UndoObservation {
    const localInRoom = movedBetween(beforeOwnEdit, beforeKey, ownElement);
    return {
        localInRoom,
        localUndone: localInRoom && samePlace(beforeOwnEdit, afterKey, ownElement) === true,
        peerReverted: peerChangeIn(beforeKey) && !peerChangeIn(afterKey),
    };
}
