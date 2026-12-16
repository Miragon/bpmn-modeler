import {
    DocumentImportedCommand,
    GetBpmnModelerSettingCommand,
    OpenScriptEditorCommand,
    OpenScriptEditorsCommand,
    UpdateScriptSourceCommand,
    UpdateScriptVariablesCommand,
} from "@miragon/bpmn-modeler-shared";

import { notifiedErrorLogText } from "../../../kernel/domain/errorLogText";
import { NotifierPort } from "../../../kernel/port/hostPorts";
import { MessageHandler } from "../../../editorSession/service/WebviewMessageRouter";
import { NO_INLINE_SCRIPTS_MESSAGE, scriptBatchSummary } from "../../domain/scriptBatchSummary";
import { ScriptVariableStore } from "../../domain/ScriptVariableStore";
import { materializeScriptBatch } from "../../service/scriptBatch";
import { ScriptFileStore } from "../../service/ScriptFileStore";
import { ScriptTabService } from "../../service/ScriptTabService";

/**
 * First handler for `GetBpmnModelerSettingCommand`, which the webview sends on
 * every (re)load before it imports: the new page holds scripts it has not
 * reported yet.
 */
export function scriptPageBootedHandler(
    scriptTabs: ScriptTabService,
): MessageHandler<GetBpmnModelerSettingCommand> {
    return (_message, editorId) => {
        scriptTabs.pageBooted(editorId);
    };
}

/** `DocumentImportedCommand` → the page holds each script it reported no change of, at the imported revision. */
export function scriptPageImportedHandler(
    scriptTabs: ScriptTabService,
): MessageHandler<DocumentImportedCommand> {
    return async (command, editorId) => {
        await scriptTabs.pageImported(editorId, command.documentRevision);
    };
}

/**
 * Second handler for `GetBpmnModelerSettingCommand`, which the webview sends on
 * every (re)load: it drops its field locks then. An edit made meanwhile is
 * already in the document it imports; one the core could not write is sent again.
 */
export function resyncScriptEditorsHandler(scriptTabs: ScriptTabService): MessageHandler {
    return async (_message, editorId) => {
        await scriptTabs.resync(editorId);
    };
}

/**
 * `OpenScriptEditorCommand` → open the inline script in a host tab. The
 * command's variables are stored first, so completion is right before the
 * first live `UpdateScriptVariablesCommand` arrives.
 */
export function openScriptEditorHandler(
    scriptTabs: ScriptTabService,
    variables: ScriptVariableStore,
    notifier: NotifierPort,
): MessageHandler<OpenScriptEditorCommand> {
    return async (command, editorId) => {
        variables.setExtracted(editorId, command.variables ?? []);
        try {
            await scriptTabs.open(editorId, command);
        } catch (error) {
            notifier.logError(
                notifiedErrorLogText(
                    `Could not open the script of ${command.elementId}`,
                    error as Error,
                ),
            );
        }
    };
}

/**
 * `OpenScriptEditorsCommand` → write a file for every inline script task of
 * the diagram and open no tab; live sync starts once the user opens one. The
 * batch is {@link materializeScriptBatch}, and the toast
 * {@link scriptBatchSummary} names the folder the files went to.
 */
export function openScriptEditorsHandler(
    scriptTabs: ScriptTabService,
    variables: ScriptVariableStore,
    scriptFiles: ScriptFileStore,
    notifier: NotifierPort,
): MessageHandler<OpenScriptEditorsCommand> {
    return async (command, editorId) => {
        if (command.scripts.length === 0) {
            notifier.showInfo(NO_INLINE_SCRIPTS_MESSAGE);
            return;
        }
        variables.setExtracted(editorId, command.variables ?? []);

        const outcome = await materializeScriptBatch(
            command.scripts,
            (script) =>
                scriptTabs.materialize(editorId, {
                    elementId: script.elementId,
                    kind: "script-task",
                    listenerIndex: undefined,
                    eventName: undefined,
                    scriptFormat: script.scriptFormat,
                    content: script.content,
                }),
            notifier,
        );

        notifier.showInfo(scriptBatchSummary(outcome, scriptFiles.displayNameFor(editorId)));
    };
}

/** `UpdateScriptVariablesCommand` → replace the editor's process variables for live completion. */
export function updateScriptVariablesHandler(
    scriptTabs: ScriptTabService,
    variables: ScriptVariableStore,
): MessageHandler<UpdateScriptVariablesCommand> {
    return (command, editorId) => {
        variables.setExtracted(editorId, command.variables);
        scriptTabs.variablesChanged(editorId);
    };
}

/**
 * `UpdateScriptSourceCommand` → an import, a canvas undo or redo or a deleted
 * element changed a script that a tab owns; the model side wins unless the
 * report is stale or the tab's own script.
 */
export function updateScriptSourceHandler(
    scriptTabs: ScriptTabService,
): MessageHandler<UpdateScriptSourceCommand> {
    return async (command, editorId) => {
        await scriptTabs.applyModelChange(editorId, command);
    };
}
