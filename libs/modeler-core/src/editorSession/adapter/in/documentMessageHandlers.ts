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

/**
 * `GetBpmnFileCommand` / `GetDmnFileCommand` / `GetFormFileCommand` /
 * `GetElementTemplateFileCommand` → render the document. The page asks once
 * it booted, so a page that reloaded takes posts again from here on.
 */
export function displayDocumentHandler(
    service: RenderedDocumentService,
    logger: LoggerPort,
    readyMessage: string,
    store: Pick<EditorSessionStore, "pageAskedForDocument">,
): MessageHandler {
    return async (_message: Command, editorId: string) => {
        store.pageAskedForDocument(editorId);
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
        report(
            await service.sync(
                editorId,
                sync.content,
                sync.documentRevision,
                sync.baseContent,
                sync.syncId,
            ),
        );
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

/** `DocumentImportedCommand` → the store learns how far, and how fast, the page imports. */
export function documentImportedHandler(
    store: Pick<EditorSessionStore, "pageImported">,
): MessageHandler<DocumentImportedCommand> {
    return (report, editorId) => {
        store.pageImported(
            editorId,
            report.documentRevision,
            report.importMs,
            report.patched === true,
        );
    };
}
