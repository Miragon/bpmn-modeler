import { Command, isMessageOfType } from "@miragon/bpmn-modeler-shared";

import { EditorSessionStore } from "./EditorSessionStore";

/**
 * Runs `dispatch` for one webview message. Document syncs are serialised per
 * editor, so a slow earlier write can never land after a newer one, and so is
 * the page's report of an import, which must not let go of the text a sync
 * before it is merged against. A sync already stale on arrival still reaches
 * its handler, which answers it stale and reports the drop; only a current
 * sync is recorded.
 */
export async function dispatchInDocumentOrder(
    store: EditorSessionStore,
    editorId: string,
    session: object,
    message: Command,
    dispatch: () => Promise<void>,
): Promise<void> {
    if (isMessageOfType(message, "DocumentImportedCommand")) {
        await store.runInEditorQueue(editorId, dispatch);
        return;
    }
    if (!isMessageOfType(message, "SyncDocumentCommand")) {
        await dispatch();
        return;
    }
    const sync = message;
    await store.runInEditorQueue(editorId, async () => {
        await dispatch();
        if (store.isHostDocumentRevisionCurrent(editorId, sync.documentRevision)) {
            store.recordDocumentSync(editorId, session, sync.content);
        }
    });
}
