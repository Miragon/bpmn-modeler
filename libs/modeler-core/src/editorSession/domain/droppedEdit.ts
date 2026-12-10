import type { PageEditLoss } from "@miragon/bpmn-modeler-types/domain";

import { DocumentSyncOutcome } from "./documentWrite";

/** Why the host did not write an edit it was given. */
export type WriteLossCause = "staleRevision" | "writeRefused";

/** Why the page lost an edit before it could send it. */
type PageLossCause = "staleRevision" | "importFailed" | "commandFailed" | "documentUnreadable";

/** Why an edit the page sent, or failed to export, did not reach the document. */
export type HostLossCause = WriteLossCause | "exportFailed";

export type DroppedEditCause = HostLossCause | PageLossCause;

/** One edit of the page that did not reach the host's document. */
export type DroppedEdit =
    { readonly cause: HostLossCause; readonly lost?: undefined } | PageDroppedEdit;

/** An edit the page lost and reported with what it knows of it. */
export interface PageDroppedEdit {
    readonly cause: PageLossCause;
    readonly lost: Omit<PageEditLoss, "reason">;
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

// An outside change replaced the edit, as it replaces a sync made against an older
// revision, so both read as one cause in a window.
const PAGE_LOSS_CAUSE: Record<PageEditLoss["reason"], PageLossCause> = {
    outsideChange: "staleRevision",
    importFailed: "importFailed",
    commandFailed: "commandFailed",
    documentUnreadable: "documentUnreadable",
};

/** The drop for an edit the page reported lost. */
export function droppedPageEdit({ reason, ...lost }: PageEditLoss): PageDroppedEdit {
    return { cause: PAGE_LOSS_CAUSE[reason], lost };
}
