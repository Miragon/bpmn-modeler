import type { PageEditLoss } from "@miragon/bpmn-modeler-types/domain";

import {
    DocumentSyncOutcome,
    EditedElement,
    isPartialMerge,
    isRefusedMerge,
    MergeRefusal,
    PartialMerge,
    RefusedMerge,
} from "./documentWrite";

/** Why the host did not write an edit it was given. */
export type WriteLossCause = "staleRevision" | "writeRefused";

/** Why the page lost an edit before it could send it. */
type PageLossCause = "staleRevision" | "importFailed" | "commandFailed" | "documentUnreadable";

/**
 * Why the core did not write a script tab's edit no page took: the script
 * changed outside (`scriptRefused`), or the write failed (`scriptUnwritten`).
 */
export type ScriptLossCause = "scriptRefused" | "scriptUnwritten";

/** Why an edit the page sent, or failed to export, or a script tab's edit did not reach the document. */
export type HostLossCause = WriteLossCause | "exportFailed" | ScriptLossCause;

export type DroppedEditCause = HostLossCause | PageLossCause;

/** One edit of the page that did not reach the host's document. */
export type DroppedEdit = HostDroppedEdit | PageDroppedEdit;

/** An edit the host did not write, with the elements it changed where the host knows them. */
export interface HostDroppedEdit {
    readonly cause: HostLossCause;
    readonly lost?: undefined;
    readonly refusedMerge?: MergeRefusal;
    /** The rest of the edit was merged. */
    readonly inPart?: true;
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
    Exclude<DocumentSyncOutcome, RefusedMerge | PartialMerge>,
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
 * error was already shown. A refused merge, or the part of one, is a stale edit the document's
 * change replaced.
 */
export function lostEditCause(outcome: DocumentSyncOutcome): WriteLossCause | undefined {
    return typeof outcome === "object" ? "staleRevision" : LOST_EDIT_CAUSE[outcome];
}

/** What the core knows of the page when it reports a sync's outcome. */
export interface PageAtReport {
    /** The page is kept hidden and was sent the document marked hidden, so it may still show an older text. */
    readonly owesDocument: boolean;
}

/**
 * The drop for a sync's outcome, with the reason a merge or a part of it was refused for and the
 * elements that changed, and whether its page shows the file's content now;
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
        ...(isPartialMerge(outcome) && {
            refusedMerge: outcome.partRefused,
            inPart: true,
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

/** The drop for a script tab's edit the core did not write, naming the element of the script. */
export function droppedScriptEdit(element: EditedElement, cause: ScriptLossCause): HostDroppedEdit {
    return { cause, elements: [element] };
}
