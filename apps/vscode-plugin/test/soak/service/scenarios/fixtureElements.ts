import { nameIn, type ShapeBounds, shapeBoundsIn } from "../../domain/bpmnTextFacts";
import { movedBetween } from "../../domain/undoKeyEffect";
import type { TryContext } from "../Scenario";

/** A label as compared: the canvas wraps it into lines. */
export const squash = (text: string | null) => (text ?? "").replace(/\s+/g, "");

export function hasMoved(start: string, elementId: string): (text: string) => boolean {
    return (text) => movedBetween(start, text, elementId);
}

export function isNamed(elementId: string, name: string): (text: string) => boolean {
    return (text) => nameIn(text, elementId) === name;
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

/** The element's place in the fixture. */
export function homeOf(context: TryContext, elementId: string): ShapeBounds {
    const home = shapeBoundsIn(context.fixtureText, elementId);
    if (!home) throw new Error(`the fixture holds no shape of ${elementId}`);
    return home;
}
