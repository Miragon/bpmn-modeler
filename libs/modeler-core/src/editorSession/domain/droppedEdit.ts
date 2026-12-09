import { DocumentSyncOutcome } from "./documentWrite";

export type DroppedEditCause = "staleRevision" | "writeRefused" | "exportFailed";

/** One edit of the page that did not reach the host's document. */
export interface DroppedEdit {
    readonly cause: DroppedEditCause;
}

const LOST_EDIT_CAUSE: Record<DocumentSyncOutcome, DroppedEditCause | undefined> = {
    stale: "staleRevision",
    refused: "writeRefused",
    applied: undefined,
    unchanged: undefined,
    failed: undefined,
};

/** Why a sync's edit was lost, or `undefined` when the document holds it or its error was already shown. */
export function lostEditCause(outcome: DocumentSyncOutcome): DroppedEditCause | undefined {
    return LOST_EDIT_CAUSE[outcome];
}
