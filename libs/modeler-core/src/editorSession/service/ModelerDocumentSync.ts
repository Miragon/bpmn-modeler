import { DocumentFlushService } from "./DocumentFlushService";
import { PendingEditsFlush } from "./PendingEditsFlush";

/** The core's document services behind a modeler editor's document commands: the page flush and the pending edits. */
export interface ModelerDocumentSync {
    readonly flushes: DocumentFlushService;
    readonly pendingEdits: Pick<PendingEditsFlush, "serve">;
}
