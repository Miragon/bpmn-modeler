/**
 * Who takes an undo or redo: the page's own stack, the host's own-edit
 * history when the page's stack holds no step, or the page, which then says
 * why nothing happened.
 */
export type HistoryStepRoute = "page" | "host" | "pageWithHint";

export function historyStepRoute(
    canTakeStep: boolean,
    hostKeepsOwnHistory: boolean,
): HistoryStepRoute {
    if (canTakeStep) return "page";
    return hostKeepsOwnHistory ? "host" : "pageWithHint";
}
