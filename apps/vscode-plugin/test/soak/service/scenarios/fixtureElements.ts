import { nameIn, shapeBoundsIn } from "../../domain/bpmnTextFacts";
import type { TryContext } from "../Scenario";

/** The task our side moves or renames. */
export const OURS = "Task_ShipOrder";
/** The task the peer renames: another element than ours, so a merge keeps both. */
export const PEERS = "Task_CheckOrder";
/** The element Ctrl+Z's local edit moves. */
export const END_EVENT = "EndEvent_OrderShipped";

/** A label as compared: the canvas wraps it into lines. */
export const squash = (text: string | null) => (text ?? "").replace(/\s+/g, "");

export function hasMoved(start: string, elementId: string): (text: string) => boolean {
    const before = shapeBoundsIn(start, elementId);
    return (text) => {
        const after = shapeBoundsIn(text, elementId);
        return before !== null && after !== null && (after.x !== before.x || after.y !== before.y);
    };
}

export function isNamed(elementId: string, name: string): (text: string) => boolean {
    return (text) => nameIn(text, elementId) === name;
}

/** Waits until the canvas draws the element's new label; false after `timeoutMs`. */
export function labelDrawn(
    context: TryContext,
    elementId: string,
    name: string,
    timeoutMs = 3_000,
) {
    return context.waitFor(
        async () => squash(await context.observer.labelOnCanvas(elementId)) === squash(name),
        timeoutMs,
    );
}

/**
 * Back toward the fixture's position when the shape left it, else away from it.
 * By position, not by try: a lost or reverted try would otherwise let the shape
 * walk onto its neighbours.
 */
export function towardHome(
    text: string,
    elementId: string,
    axis: "x" | "y",
    home: number,
    distance: number,
): number {
    const position = shapeBoundsIn(text, elementId)?.[axis] ?? home;
    return position > home ? -distance : distance;
}

/** Task_ShipOrder's place in the fixture. */
export const OURS_HOME = { x: 400, y: 160 } as const;
