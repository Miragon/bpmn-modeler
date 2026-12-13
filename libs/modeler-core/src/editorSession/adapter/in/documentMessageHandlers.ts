import {
    Command,
    isEditorHistoryStep,
    LogErrorCommand,
    LogWarningCommand,
    readHistoryMoves,
    readPageEditLoss,
    SyncDocumentCommand,
    TakeOwnHistoryStepCommand,
} from "@miragon/bpmn-modeler-shared";

import { LoggerPort } from "../../../kernel/port/hostPorts";
import { DroppedEditNotices } from "../../service/DroppedEditNotices";
import {
    ModelerDocumentService,
    OwnHistoryStepService,
    RenderedDocumentService,
} from "../../service/EditorDocumentSync";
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
        report(
            await service.sync(
                editorId,
                sync.content,
                sync.documentRevision,
                readHistoryMoves(sync.historyMoves),
            ),
        );
    };
}

/** `TakeOwnHistoryStepCommand` → take the undo or redo the page's own stack could not take. */
export function takeOwnHistoryStepHandler(
    service: OwnHistoryStepService,
): MessageHandler<TakeOwnHistoryStepCommand> {
    return async (command, editorId) => {
        if (isEditorHistoryStep(command.step)) {
            await service.takeOwnHistoryStep(editorId, command.step);
        }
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
