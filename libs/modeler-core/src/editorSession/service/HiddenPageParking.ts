import { uriDisplayName } from "../../kernel/domain/workspacePath";
import { LoggerPort } from "../../kernel/port/hostPorts";
import { DocumentFlushService } from "./DocumentFlushService";
import { EditorSessionStore } from "./EditorSessionStore";
import { DocumentFlusher } from "./PendingEditsFlush";

/** The renderer the page shares with the shown tabs may be busy importing one of them. */
export const PARK_FLUSH_TIMEOUT_MS = 3_000;

/**
 * Parks a heavy page kept hidden: has the host blank it until shown, when it
 * boots with the newest text. Nothing the page holds may be lost, so the park
 * keeps the document renders and the edits posted into the page back, waits
 * for a save's flush on its way, and flushes the page's edits into the
 * document destructively first. The page takes every other post meanwhile. A
 * park that cannot be sure of the page, or finds the tab shown or shown
 * meanwhile, gives up and renders the newest text instead.
 *
 * Started without waiting on it, outside the editor queue: the flush queues
 * its own write, and a render that asks for a park may run inside the queue.
 */
export class HiddenPageParking {
    constructor(
        private readonly store: EditorSessionStore,
        private readonly pendingEdits: DocumentFlusher,
        private readonly flushes: Pick<DocumentFlushService, "settled">,
        private readonly render: (editorId: string) => Promise<unknown>,
        private readonly logger: LoggerPort,
    ) {}

    /**
     * A second park while one flushes is ignored: that park ends rendering the
     * newest text, or the page boots with it. One asked for once that park gave
     * up runs, since the render that asked for it posted nothing.
     */
    async park(editorId: string): Promise<void> {
        const session = this.store.captureEditorSession(editorId);
        if (!session || !this.store.beginPark(editorId, session)) return;
        // A destructive flush would cancel the save's as unavailable, and the save would miss the edit.
        await this.flushes.settled(editorId);
        const flushed = await this.pendingEdits.flushIntoDocument(editorId, {
            destructive: true,
            timeoutMs: PARK_FLUSH_TIMEOUT_MS,
            drainsEveryEdit: true,
        });
        if (flushed.status !== "safe") {
            this.store.abortPark(editorId, session);
            if (flushed.status === "closed") return;
            this.logger.logDebug(
                `${uriDisplayName(editorId)}: kept its hidden page, which could not flush its edits`,
            );
            await this.render(editorId);
            return;
        }
        if (!this.store.completePark(editorId, flushed.session)) {
            this.pendingEdits.release(editorId, flushed.session);
            await this.render(editorId);
            return;
        }
        this.pendingEdits.release(editorId, flushed.session);
        this.logger.logDebug(
            `${uriDisplayName(editorId)}: parked its hidden page, whose imports are slow`,
        );
    }
}
