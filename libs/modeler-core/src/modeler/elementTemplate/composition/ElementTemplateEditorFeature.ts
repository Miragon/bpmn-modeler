import { basename } from "path";

import { TemplateEditorCommand } from "@miragon/bpmn-modeler-shared";

import { ActionNotifierPort, NotifierPort, SettingsPort } from "../../../kernel/port/hostPorts";
import { EditorSessionParticipant } from "../../../editorSession/domain/EditorSessionParticipant";
import {
    displayDocumentHandler,
    failedExportHandler,
    syncDocumentHandler,
} from "../../../editorSession/adapter/in/documentMessageHandlers";
import { webviewLogHandler } from "../../../editorSession/adapter/in/webviewLogMessageHandlers";
import {
    documentFlushedHandler,
    DocumentFlushService,
} from "../../../editorSession/service/DocumentFlushService";
import { DroppedEditNotices } from "../../../editorSession/service/DroppedEditNotices";
import { EditorSessionDocuments } from "../../../editorSession/service/EditorSessionDocuments";
import { EditorSessionStore } from "../../../editorSession/service/EditorSessionStore";
import { PendingEditsFlush } from "../../../editorSession/service/PendingEditsFlush";
import {
    CommandTable,
    WebviewMessageRouter,
} from "../../../editorSession/service/WebviewMessageRouter";
import { DocumentRenderParticipant } from "../../../editorSession/service/DocumentRenderParticipant";
import { ElementTemplateEditorService } from "../service/ElementTemplateEditorService";
import { TemplateEditorLanguageParticipant } from "../service/TemplateEditorLanguageParticipant";

export interface ElementTemplateEditorPorts {
    readonly settings: Pick<SettingsPort, "getLanguage">;
    readonly notifier: NotifierPort;
    readonly actionNotifier: ActionNotifierPort;
}

/**
 * The element template editor: its services, one router from a table that names
 * every command its page may post, and its session participants. Its sessions
 * live in their own store, so they never become the target of modeler commands
 * or count as open modeler editors; the store therefore brings its own flush.
 */
export class ElementTemplateEditorFeature {
    readonly store = new EditorSessionStore(() => undefined);
    readonly pendingEdits: PendingEditsFlush;
    readonly droppedEdits: DroppedEditNotices;
    readonly router: WebviewMessageRouter;
    readonly participants: readonly EditorSessionParticipant[];

    constructor({ settings, notifier, actionNotifier }: ElementTemplateEditorPorts) {
        const documents = new EditorSessionDocuments(this.store, notifier);
        const service = new ElementTemplateEditorService(this.store, documents, settings, notifier);
        const flushes = new DocumentFlushService(this.store, notifier);
        this.droppedEdits = new DroppedEditNotices(this.store, notifier, actionNotifier);
        this.pendingEdits = new PendingEditsFlush(this.store, flushes, notifier, this.droppedEdits);
        this.pendingEdits.serve(".json", service);

        const logToHost = webviewLogHandler(notifier, (editorId) => {
            // getFilePath throws for an editor the store no longer tracks.
            try {
                return basename(documents.getFilePath(editorId));
            } catch {
                return undefined;
            }
        });
        const commands: CommandTable<TemplateEditorCommand> = {
            GetElementTemplateFileCommand: [
                displayDocumentHandler(
                    service,
                    notifier,
                    "Element template editor is ready",
                    this.store,
                ),
            ],
            SyncDocumentCommand: [syncDocumentHandler(service, this.droppedEdits)],
            DocumentFlushedCommand: [documentFlushedHandler(flushes)],
            LogDebugCommand: [logToHost],
            LogInfoCommand: [logToHost],
            LogWarningCommand: [logToHost],
            LogErrorCommand: [logToHost, failedExportHandler(this.droppedEdits)],
        };
        this.router = WebviewMessageRouter.fromTable(commands);
        this.participants = [
            new DocumentRenderParticipant(service, ".json", notifier),
            new TemplateEditorLanguageParticipant(this.store, settings, notifier),
        ];
    }
}
