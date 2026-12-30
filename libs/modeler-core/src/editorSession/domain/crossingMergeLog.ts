import { DocumentSyncOutcome, isPartialMerge, isRefusedMerge } from "./documentWrite";

/** What the merge of one crossing edit cost, over all its attempts. */
export interface CrossingMergeCost {
    /** The time the merges held the host's thread, without the writes of their texts. */
    readonly ms: number;
    readonly attempts: number;
    /** The units of the edit merged alone; none where the edit was not taken apart. */
    readonly unitsTried: number;
    readonly gateRuns: number;
    /** The length of the document the last attempt merged into. */
    readonly characters: number;
}

function endedAs(outcome: DocumentSyncOutcome): string {
    if (isRefusedMerge(outcome)) return `refused: ${outcome.refusedMerge}`;
    if (isPartialMerge(outcome)) return `merged in part, dropped: ${outcome.partRefused}`;
    return outcome === "refused" ? "refused by the editor" : outcome;
}

/** The output-channel line for one merge: no content and no element, as every session logs it. */
export function crossingMergeLogLine(
    fileName: string,
    { ms, attempts, unitsTried, gateRuns, characters }: CrossingMergeCost,
    outcome: DocumentSyncOutcome,
): string {
    const counts = `attempts ${attempts}, units tried ${unitsTried}, gate runs ${gateRuns}, document ${characters} characters`;
    return `${fileName}: crossing merge took ${ms.toFixed(1)} ms (${counts}): ${endedAs(outcome)}`;
}
