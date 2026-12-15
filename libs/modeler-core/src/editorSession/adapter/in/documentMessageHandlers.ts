import {
    Command,
    DocumentImportedCommand,
    LogErrorCommand,
    LogWarningCommand,
    readPageEditLoss,
    SyncDocumentCommand,
} from "@miragon/bpmn-modeler-shared";

import { LoggerPort } from "../../../kernel/port/hostPorts";
import { DroppedEditNotices } from "../../service/DroppedEditNotices";
import { ModelerDocumentService, RenderedDocumentService } from "../../service/EditorDocumentSync";
import { EditorSessionStore } from "../../service/EditorSessionStore";
import { MessageHandler } from "../../service/WebviewMessageRouter";

/** `GetBpmnFileCommand` / `GetDmnFileCommand` / `GetFormFileCommand` / `GetElementTemplateFileCommand` → render the document. */
export function displayDocumentHandler(
    service: RenderedDocumentService,
    logger: LoggerPort,
    readyMessage: string,
): MessageHandler {
    return async (_message: Command, editorId: string) => {
        if (await service.display(editorId)) {
            logger.logDebug(readyMessage);
        }
    };
}

/**
 * `SyncDocumentCommand` → persist the webview's content, and tell the user
 * when it did not reach the document; ordering lives in {@link dispatchInDocumentOrder}.
 */
export function syncDocumentHandler(
    service: ModelerDocumentService,
    droppedEdits: Pick<DroppedEditNotices, "watchWrite">,
): MessageHandler<SyncDocumentCommand> {
    return async (sync, editorId) => {
        const report = droppedEdits.watchWrite(editorId, {
            content: sync.content,
            documentRevision: sync.documentRevision,
            via: "sync",
        });
        report(await service.sync(editorId, sync.content, sync.documentRevision));
    };
}

/**
 * `DocumentImportedCommand` → the page syncs at no older revision than the one
 * it imported; ordering behind the syncs before it lives in {@link dispatchInDocumentOrder}.
 */
export function documentImportedHandler(
    store: Pick<EditorSessionStore, "captureEditorSession" | "recordPageImport">,
): MessageHandler<DocumentImportedCommand> {
    return (report, editorId) => {
        const session = store.captureEditorSession(editorId);
        if (session) store.recordPageImport(editorId, session, report.documentRevision);
    };
}

/** `LogErrorCommand` marked `documentSyncFailed` → tell the user the page's edit did not reach the document. */
export function failedExportHandler(
    droppedEdits: Pick<DroppedEditNotices, "reportFailedExport">,
): MessageHandler<LogErrorCommand> {
    return (message, editorId) => {
        if (message.documentSyncFailed) droppedEdits.reportFailedExport(editorId);
    };
}

/** `LogWarningCommand` that carries a `lostEdit` → tell the user the page lost an edit. */
export function pageEditLossHandler(
    droppedEdits: Pick<DroppedEditNotices, "reportPageLoss">,
): MessageHandler<LogWarningCommand> {
    return (message, editorId) => {
        const loss = readPageEditLoss(message.lostEdit);
        if (loss) droppedEdits.reportPageLoss(editorId, loss);
    };
}
