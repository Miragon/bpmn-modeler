import { basename } from "path";

import { Command, LogMessageCommand, webviewLogText } from "@miragon/bpmn-modeler-shared";

import { LoggerPort } from "../../kernel/port/hostPorts";
import { EditorSessionDocuments } from "./EditorSessionDocuments";

/** Command types this module recognises, mapped to the logger method each drives. */
const LOG_LEVELS = {
    LogDebugCommand: "logDebug",
    LogInfoCommand: "logInfo",
    LogWarningCommand: "logWarning",
    LogErrorCommand: "logError",
} as const;

export function isWebviewLogCommand(
    command: Command,
): command is LogMessageCommand<keyof typeof LOG_LEVELS> {
    return command.type in LOG_LEVELS;
}

/**
 * Logs `command` onto `logger` iff it is one of the four webview `Log*Command`s,
 * returning `true` when it handled it and `false` for any other type.
 *
 * The sandboxed webview cannot write to the output channel / `idea.log`, so it
 * forwards log entries as commands. Callers outside
 * `registerWebviewLogHandlers` (the deployment dispatcher's and the diff pane
 * router's log routes) use this to get the same routing, without
 * duplicating the formatter or the four-way level fan-out — so the transports
 * can't drift.
 *
 * Each line is tagged `[webview:<source>]` (or `[webview]` when no source is
 * known) to mark its origin in a channel the host also writes to directly; the
 * `source` lets a reader correlate a line to a specific file/panel when several
 * are open. An error's textual `stack` (an `Error` doesn't survive
 * `postMessage`) goes under its message, as `webviewLogText` writes it, so the
 * original throw site prints.
 */
export function routeWebviewLogCommand(
    logger: LoggerPort,
    command: Command,
    source?: string,
): boolean {
    if (!isWebviewLogCommand(command)) {
        return false;
    }
    const method = LOG_LEVELS[command.type];
    const tag = source ? `[webview:${source}]` : "[webview]";

    logger[method](`${tag} ${webviewLogText(command)}`);
    return true;
}

/**
 * The file name a modeler editor's log lines are tagged with, so a warning can
 * be matched to a file when several editors are open. An editor the store no
 * longer tracks has no path: a bare `[webview]` tag beats dropping the line.
 */
export function logSourceOf(
    documents: Pick<EditorSessionDocuments, "getFilePath">,
): (editorId: string) => string | undefined {
    return (editorId) => {
        try {
            return basename(documents.getFilePath(editorId));
        } catch {
            return undefined;
        }
    };
}
