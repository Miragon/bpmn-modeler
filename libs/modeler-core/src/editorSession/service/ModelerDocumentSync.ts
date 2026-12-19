import { DocumentFlushService } from "./DocumentFlushService";
import { DroppedEditNotices } from "./DroppedEditNotices";
import { PendingEditsFlush } from "./PendingEditsFlush";

/**
 * The core's document services behind a modeler editor's document commands:
 * the page flush, the pending edits and the notice for an edit that did not
 * reach the document.
 */
export interface ModelerDocumentSync {
    readonly flushes: DocumentFlushService;
    readonly pendingEdits: Pick<PendingEditsFlush, "serve" | "flushIntoDocument" | "release">;
    readonly droppedEdits: Pick<
        DroppedEditNotices,
        "watchWrite" | "reportFailedExport" | "reportPageLoss" | "reportUnwrittenScript"
    >;
}
