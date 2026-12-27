import type { PageEditLoss } from "@miragon/bpmn-modeler-types/domain";

/**
 * Base message abstractions for the VS Code extension ↔ webview communication protocol.
 *
 * Defines the two foundational message directions:
 * - {@link Query}   — extension host → webview (carries data to display or settings to apply)
 * - {@link Command} — webview → extension host (requests an action or reports a state change)
 *
 * Also contains cross-cutting concrete commands that are not specific to any one
 * modeler feature:
 * - {@link SyncDocumentCommand} — webview notifies the host to persist the current document
 * - {@link FlushDocumentQuery} / {@link DocumentFlushedCommand} — host asks the
 *   webview to flush debounced changes before a save/close and receives the content
 * - {@link LogDebugCommand} / {@link LogInfoCommand} / {@link LogWarningCommand} /
 *   {@link LogErrorCommand} — webview forwards a levelled log entry to the host's
 *   output channel
 * - {@link ShowInfoCommand} — webview asks the host to surface a user-facing
 *   information notification
 * - {@link RequestFocusCommand} / {@link TakeFocusQuery} — webview asks whether it
 *   may take keyboard focus; the host answers only for the active editor
 *
 * @see modeler.ts for the modeler-specific Query and Command implementations that
 * extend these base classes.
 */
export abstract class Query<TType extends string = string> {
    public readonly type: TType;

    protected constructor(type: TType) {
        this.type = type;
    }
}

export abstract class Command<TType extends string = string> {
    public readonly type: TType;

    protected constructor(type: TType) {
        this.type = type;
    }
}

export class SyncDocumentCommand extends Command<"SyncDocumentCommand"> {
    public readonly content: string;
    public readonly documentRevision: number;

    /**
     * The text the page imported at `documentRevision` and made this edit on,
     * sent with its first sync after that import only: a later sync there is
     * made on the content of the one before, which the host already has.
     */
    public readonly baseContent?: string;

    /**
     * Names this sync, `<page load>:<n>`, for a host that says which it settled
     * (`BpmnFileQuery.settledSync`). The host echoes it and never reads it.
     */
    public readonly syncId?: string;

    constructor(content: string, documentRevision = 0, baseContent?: string, syncId?: string) {
        super("SyncDocumentCommand");
        this.content = content;
        this.documentRevision = documentRevision;
        this.baseContent = baseContent;
        this.syncId = syncId;
    }
}

/**
 * Host → webview: asks the webview to flush document changes not yet synced
 * (panel input in its debounce, a sync a running import holds back, a sync
 * still in flight) *now* and reply with a {@link DocumentFlushedCommand}
 * carrying the same `token`. Sent before a save, and on IntelliJ also before a
 * tab closes or a bridge restart re-renders, so the persist path never writes
 * stale content.
 */
export class FlushDocumentQuery extends Query<"FlushDocumentQuery"> {
    public readonly token: number;

    /** Whether the webview must remain mutation-locked until reload or release. */
    public readonly destructive: boolean;

    /**
     * Whether a destructive flush also exports an edit whose sync already went
     * out, for a host that may have lost that sync. A page unedited since its
     * last host import still answers `clean`.
     */
    public readonly exportWhenEdited: boolean;

    constructor(token: number, destructive = false, exportWhenEdited = false) {
        super("FlushDocumentQuery");
        this.token = token;
        this.destructive = destructive;
        this.exportWhenEdited = exportWhenEdited;
    }
}

/** Host → webview: releases a destructive flush when the host cannot reload. */
export class ReleaseDocumentFlushQuery extends Query<"ReleaseDocumentFlushQuery"> {
    public readonly token: number;

    constructor(token: number) {
        super("ReleaseDocumentFlushQuery");
        this.token = token;
    }
}

export const DOCUMENT_FLUSH_STATUSES = ["clean", "flushed", "host-updated", "unavailable"] as const;

export type DocumentFlushStatus = (typeof DOCUMENT_FLUSH_STATUSES)[number];

/**
 * The page imported the host's text at `documentRevision`, taking `importMs`:
 * the host parks a hidden page whose imports are slow, once it imported all it
 * was sent. `patched` says the page patched its canvas instead, which tells
 * nothing of what its next full import costs.
 */
export class DocumentImportedCommand extends Command<"DocumentImportedCommand"> {
    public readonly documentRevision: number;
    public readonly importMs: number;
    public readonly patched: boolean;

    constructor(documentRevision: number, importMs: number, patched = false) {
        super("DocumentImportedCommand");
        this.documentRevision = documentRevision;
        this.importMs = importMs;
        this.patched = patched;
    }
}

/**
 * Webview → host reply to a {@link FlushDocumentQuery}. `status` distinguishes a
 * confirmed-clean host buffer, freshly exported `content`, an authoritative host
 * update, and a modeler that could not flush. `token` lets the host drop replies
 * after timeout/supersession. `documentRevision` is the host revision the page
 * represents; every reply but `unavailable` carries it.
 */
export class DocumentFlushedCommand extends Command<"DocumentFlushedCommand"> {
    public readonly token: number;

    public readonly content?: string;

    public readonly status: DocumentFlushStatus;
    public readonly documentRevision?: number;

    /** As {@link SyncDocumentCommand.baseContent}, while no sync carried it yet. */
    public readonly baseContent?: string;

    constructor(
        token: number,
        content?: string,
        status: DocumentFlushStatus = content === undefined ? "clean" : "flushed",
        documentRevision?: number,
        baseContent?: string,
    ) {
        super("DocumentFlushedCommand");
        this.token = token;
        this.content = content;
        this.status = status;
        this.documentRevision = documentRevision;
        this.baseContent = baseContent;
    }
}

export abstract class LogMessageCommand<TType extends string = string> extends Command<TType> {
    public readonly message: string;

    /**
     * The originating error's stack, carried as text: a real `Error` doesn't
     * survive `postMessage` here because VS Code JSON-serializes webview
     * messages, and JSON flattens an `Error` to `{}` (dropping `message` and
     * `stack` alike), so the webview passes it as a string the host appends
     * verbatim. Absent for non-error logs.
     */
    public readonly stack?: string;

    protected constructor(type: TType, log: string, stack?: string) {
        super(type);
        this.message = log;
        this.stack = stack;
    }
}

export class LogDebugCommand extends LogMessageCommand<"LogDebugCommand"> {
    constructor(log: string, stack?: string) {
        super("LogDebugCommand", log, stack);
    }
}

export class LogInfoCommand extends LogMessageCommand<"LogInfoCommand"> {
    constructor(log: string, stack?: string) {
        super("LogInfoCommand", log, stack);
    }
}

export class LogWarningCommand extends LogMessageCommand<"LogWarningCommand"> {
    /** Set when the warning reports an edit the page lost, so a host need not match the log text. */
    public readonly lostEdit?: PageEditLoss;

    constructor(log: string, stack?: string, options: { readonly lostEdit?: PageEditLoss } = {}) {
        super("LogWarningCommand", log, stack);
        if (options.lostEdit) {
            this.lostEdit = options.lostEdit;
        }
    }
}

export class LogErrorCommand extends LogMessageCommand<"LogErrorCommand"> {
    /** Set when the page could not post its document sync, so a host need not match the log text. */
    public readonly documentSyncFailed?: true;

    constructor(log: string, stack?: string, options: { readonly documentSyncFailed?: true } = {}) {
        super("LogErrorCommand", log, stack);
        if (options.documentSyncFailed) {
            this.documentSyncFailed = true;
        }
    }
}

/**
 * A user-facing information notification (VS Code toast / IntelliJ balloon).
 * Unlike the `Log*Command`s, which only reach the host's log sink, this is for
 * messages the user must see without opening the output channel — the sandboxed
 * webview has no notification UI of its own.
 */
export class ShowInfoCommand extends Command<"ShowInfoCommand"> {
    public readonly message: string;

    constructor(message: string) {
        super("ShowInfoCommand");
        this.message = message;
    }
}

/**
 * Webview → host, once the modeler is ready. A re-created VS Code webview never
 * receives the focus VS Code meant for it, and only the host knows whether its
 * editor is the active one.
 */
export class RequestFocusCommand extends Command<"RequestFocusCommand"> {
    constructor() {
        super("RequestFocusCommand");
    }
}

/** Host → webview reply to {@link RequestFocusCommand}: the editor is active. */
export class TakeFocusQuery extends Query<"TakeFocusQuery"> {
    constructor() {
        super("TakeFocusQuery");
    }
}
