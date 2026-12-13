export interface HistoryStepSituation {
    /** Whether the page's own stack holds a step in the asked direction. */
    readonly canTakeStep: boolean;
    readonly hostKeepsOwnHistory: boolean;
    /** Whether a step the page asked the host for is still unanswered. */
    readonly hostStepUnanswered: boolean;
}

/**
 * Whether the host's own-edit history takes an undo or redo instead of the
 * page's stack: when the stack holds no step, and while a step asked of the
 * host is unanswered, since the page's stack then holds steps the host's
 * import is about to drop and a page step would cross the host's write.
 */
export function historyStepAsksHost({
    canTakeStep,
    hostKeepsOwnHistory,
    hostStepUnanswered,
}: HistoryStepSituation): boolean {
    return hostKeepsOwnHistory && (hostStepUnanswered || !canTakeStep);
}
