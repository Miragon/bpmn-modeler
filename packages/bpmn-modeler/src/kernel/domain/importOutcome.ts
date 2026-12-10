/** Whether the re-import drew the new diagram or threw after it cleared the old one. */
export type ImportOutcome = "imported" | "failed";

/**
 * Captured input goes back only into a diagram the re-import drew. A failed one
 * leaves the diagram half drawn, so every participant only reports its loss.
 */
export function restoresInputAfter(outcome: ImportOutcome): boolean {
    return outcome === "imported";
}

/**
 * The view goes back after a re-import that drew, or one that failed after it
 * cleared the canvas. One that failed before the clear changed nothing, and a
 * restore would complete an open label editor into the old diagram. The import
 * guard rejects a text before any clear; this covers the failures it cannot
 * see, such as an import listener that throws.
 */
export function restoresViewAfter(outcome: ImportOutcome, cleared: boolean): boolean {
    return outcome === "imported" || cleared;
}
