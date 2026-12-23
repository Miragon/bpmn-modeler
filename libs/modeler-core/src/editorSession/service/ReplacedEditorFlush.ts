import { uriDisplayName } from "../../kernel/domain/workspacePath";
import { NotifierPort } from "../../kernel/port/hostPorts";
import { replacedEditorNotice } from "../domain/replacedEditor";
import { EditorSessionStore } from "./EditorSessionStore";
import { DocumentFlusher } from "./PendingEditsFlush";

/**
 * A second editor of an open document, as VS Code's Split Editor opens,
 * replaces the first one, which closes. Its page first hands its waiting input
 * into the document, locked by a destructive flush so it takes no edit after.
 */
export class ReplacedEditorFlush {
    constructor(
        private readonly store: Pick<EditorSessionStore, "hasEditor">,
        private readonly pendingEdits: Pick<DocumentFlusher, "flushIntoDocument">,
        private readonly notifier: Pick<NotifierPort, "showInfo">,
    ) {}

    async flushBeforeReplacing(editorId: string): Promise<void> {
        if (!this.store.hasEditor(editorId)) return;
        const flushed = await this.pendingEdits.flushIntoDocument(editorId, { destructive: true });
        if (flushed.status === "closed") return;
        this.notifier.showInfo(replacedEditorNotice(uriDisplayName(editorId)));
    }
}
