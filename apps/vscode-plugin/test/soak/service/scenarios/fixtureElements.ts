import { nameIn, shapeBoundsIn } from "../../domain/bpmnTextFacts";
import type { TryContext } from "../Scenario";

/** The task our side moves or renames. */
export const OURS = "Task_ShipOrder";
/** The task the peer renames: another element than ours, so a merge keeps both. */
export const PEERS = "Task_CheckOrder";
/** The element Ctrl+Z's local edit moves. */
export const END_EVENT = "EndEvent_OrderShipped";

const squash = (text: string | null) => (text ?? "").replace(/\s+/g, "");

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

/** Alternates the direction, so a shape moved by many tries stays where it started. */
export const alternating = (tryIndex: number, distance: number) =>
    tryIndex % 2 === 0 ? distance : -distance;
