import type { PageEditLoss } from "@miragon/bpmn-modeler-types/domain";

import {
    DocumentSyncOutcome,
    EditedElement,
    isRefusedMerge,
    MergeRefusal,
    RefusedMerge,
} from "./documentWrite";

/** Why the host did not write an edit it was given. */
export type WriteLossCause = "staleRevision" | "writeRefused";

/** Why the page lost an edit before it could send it. */
type PageLossCause = "staleRevision" | "importFailed" | "commandFailed" | "documentUnreadable";

/**
 * Why an edit the page sent, or failed to export, did not reach the document;
 * `scriptRefused` is a script tab's edit the core did not write over a script
 * that changed outside.
 */
export type HostLossCause = WriteLossCause | "exportFailed" | "scriptRefused";

export type DroppedEditCause = HostLossCause | PageLossCause;

/** One edit of the page that did not reach the host's document. */
export type DroppedEdit = HostDroppedEdit | PageDroppedEdit;

/** An edit the host did not write, with the elements it changed where the host knows them. */
export interface HostDroppedEdit {
    readonly cause: HostLossCause;
    readonly lost?: undefined;
    readonly refusedMerge?: MergeRefusal;
    readonly elements?: readonly EditedElement[];
    /** The page does not show the file's content: it is kept hidden and owed it, or cannot read it. */
    readonly fileNotShown?: true;
}

/** An edit the page lost and reported with what it knows of it. */
export interface PageDroppedEdit {
    readonly cause: PageLossCause;
    readonly lost: Omit<PageEditLoss, "reason">;
    /** The page reports only what it lost after it imported the file. */
    readonly fileNotShown?: undefined;
}

/** A window's drops: a notice always reports at least one. */
export type DroppedEdits = readonly [DroppedEdit, ...DroppedEdit[]];

const LOST_EDIT_CAUSE: Record<
    Exclude<DocumentSyncOutcome, RefusedMerge>,
    WriteLossCause | undefined
> = {
    stale: "staleRevision",
    refused: "writeRefused",
    applied: undefined,
    unchanged: undefined,
    failed: undefined,
    merged: undefined,
    alreadyMerged: undefined,
};

/**
 * Why a sync's edit was lost, or `undefined` when the document holds it or its
 * error was already shown. A refused merge is a stale edit the document's change replaced.
 */
export function lostEditCause(outcome: DocumentSyncOutcome): WriteLossCause | undefined {
    return isRefusedMerge(outcome) ? "staleRevision" : LOST_EDIT_CAUSE[outcome];
}

/** What the core knows of the page when it reports a sync's outcome. */
export interface PageAtReport {
    /** The page is kept hidden and owed the document, so it still shows an older text. */
    readonly owesDocument: boolean;
}

/**
 * The drop for a sync's outcome, with a refused merge's reason and the
 * elements it changed, and whether its page shows the file's content now;
 * `undefined` when it was not lost.
 */
export function droppedSyncEdit(
    outcome: DocumentSyncOutcome,
    page: PageAtReport = { owesDocument: false },
): (HostDroppedEdit & { readonly cause: WriteLossCause }) | undefined {
    const cause = lostEditCause(outcome);
    if (!cause) return undefined;
    const notShown =
        cause === "staleRevision" &&
        (page.owesDocument ||
            (isRefusedMerge(outcome) && outcome.refusedMerge === "unreadableDocument"));
    return {
        cause,
        ...(isRefusedMerge(outcome) && {
            refusedMerge: outcome.refusedMerge,
            elements: outcome.editedElements,
        }),
        ...(notShown && { fileNotShown: true }),
    };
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

/** The drop for a script tab's edit the core refused, naming the element whose script changed. */
export function droppedScriptEdit(element: EditedElement): HostDroppedEdit {
    return { cause: "scriptRefused", elements: [element] };
}
