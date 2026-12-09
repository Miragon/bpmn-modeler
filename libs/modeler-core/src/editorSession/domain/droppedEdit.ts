import { DocumentSyncOutcome } from "./documentWrite";

/** Why the host did not write an edit it was given. */
export type WriteLossCause = "staleRevision" | "writeRefused";

export type DroppedEditCause = WriteLossCause | "exportFailed";

/** One edit of the page that did not reach the host's document. */
export interface DroppedEdit {
    readonly cause: DroppedEditCause;
}

/** A window's drops: a notice always reports at least one. */
export type DroppedEdits = readonly [DroppedEdit, ...DroppedEdit[]];

const LOST_EDIT_CAUSE: Record<DocumentSyncOutcome, WriteLossCause | undefined> = {
    stale: "staleRevision",
    refused: "writeRefused",
    applied: undefined,
    unchanged: undefined,
    failed: undefined,
};

/** Why a sync's edit was lost, or `undefined` when the document holds it or its error was already shown. */
export function lostEditCause(outcome: DocumentSyncOutcome): WriteLossCause | undefined {
    return LOST_EDIT_CAUSE[outcome];
}
