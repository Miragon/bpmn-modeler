import { ExtensionContext, workspace } from "vscode";

import {
    EditorSessionStore,
    LoggerPort,
    PendingEditsFlush,
    uriDisplayName,
} from "@miragon/bpmn-modeler-core";

/** Below the 1.5 s after which VS Code counts a save listener as failed. */
export const SAVE_FLUSH_LIMIT_MS = 1_300;

/**
 * Closes the save-time staleness gap in outbound webview synchronization: on
 * `onWillSaveTextDocument` the {@link PendingEditsFlush} writes the webview's
 * freshest content into the buffer *before* VS Code persists.
 *
 * `waitUntil` + a guarded modeler sync, not returned `TextEdit[]`. Text edits
 * are applied by VS Code outside our echo guard, so the resulting document-change
 * event would trigger `display()` and force a full webview re-import mid-save.
 * Writing through the modeler's sync holds the session guard across `applyEdit`,
 * so the echo is suppressed and a byte-identical write no-ops.
 *
 * Save-participant budget: VS Code gives each listener ~1.5s and ignores it once
 * it failed more than three times, which would end the flush for every later
 * save. The page has 500ms to answer, but a merge the flush then waits for has no
 * limit of its own, so the save stops waiting after {@link SAVE_FLUSH_LIMIT_MS};
 * an edit that lands later leaves the document dirty. It runs for every
 * `TextDocumentSaveReason` including `AfterDelay` (autosave is exactly when the
 * buffer lags a live edit stream).
 */
export class DocumentSaveFlushController {
    constructor(
        private readonly editorStore: EditorSessionStore,
        private readonly pendingEdits: Pick<PendingEditsFlush, "flushIntoDocument">,
        private readonly logger: Pick<LoggerPort, "logWarning">,
    ) {}

    register(context: ExtensionContext): void {
        context.subscriptions.push(
            workspace.onWillSaveTextDocument((event) => {
                const editorId = event.document.uri.toString();
                // Only modeler-owned documents are tracked; diff panes are never
                // registered, so this also excludes them.
                if (!this.editorStore.getEditorIds().includes(editorId)) {
                    return;
                }
                event.waitUntil(this.flushWithinLimit(editorId));
            }),
        );
    }

    private async flushWithinLimit(editorId: string): Promise<void> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const limit = new Promise<"limitReached">((resolve) => {
            timer = setTimeout(() => resolve("limitReached"), SAVE_FLUSH_LIMIT_MS);
        });
        const flushed = await Promise.race([this.pendingEdits.flushIntoDocument(editorId), limit]);
        clearTimeout(timer);
        if (flushed === "limitReached") {
            this.logger.logWarning(
                `${uriDisplayName(editorId)}: saved without waiting any longer for the editor's last edits; an edit still on its way is in the next save.`,
            );
        }
    }
}
