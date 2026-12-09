/** Whether the re-import drew the new diagram or threw after it cleared the old one. */
export type ImportOutcome = "imported" | "failed";

/**
 * Captured input goes back only into a diagram the re-import drew. A failed one
 * leaves the diagram half drawn, so every participant only reports its loss.
 */
export function restoresInputAfter(outcome: ImportOutcome): boolean {
    return outcome === "imported";
}
