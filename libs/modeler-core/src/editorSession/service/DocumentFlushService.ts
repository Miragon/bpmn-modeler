import {
    DocumentFlushedCommand,
    FlushDocumentQuery,
    type FlushReply,
    parseFlushReply,
    ReleaseDocumentFlushQuery,
} from "@miragon/bpmn-modeler-shared";

import { NotifierPort } from "../../kernel/port/hostPorts";
import { EditorSessionStore } from "./EditorSessionStore";
import { MessageHandler } from "./WebviewMessageRouter";

/** A page's flush reply and the text it made its export on, when it says so (`DocumentFlushedCommand.baseContent`). */
export type FlushResult = FlushReply & { readonly baseContent?: string };

type PendingFlush = {
    token: number;
    session: object;
    destructive: boolean;
    promise: Promise<FlushResult>;
    settle(result: FlushResult): void;
};

export interface DocumentFlushOptions {
    timeoutMs?: number;
    destructive?: boolean;
}

/**
 * Host-side half of the flush protocol: round-trips a {@link FlushDocumentQuery}
 * to a webview and resolves with the content the webview flushes back, so a
 * save/reload path can persist the freshest document instead of racing the
 * webview's panel input debounce or a sync still on its way.
 *
 * Host-agnostic by construction — it names only `setTimeout`, the shared
 * messages, the editor store, and the logger port. `requestFlush` **never rejects**:
 * every failure mode resolves an `unavailable` result. A matching reply without
 * content is a distinct `clean` result, so destructive callers can require a
 * confirmed flush while save paths remain best-effort. A persistence caller
 * must still drain the editor's task queue: a sync posted immediately before a
 * reply without content may still be applying to, or merging into, the host
 * document.
 */
export class DocumentFlushService {
    private nextToken = 1;

    /**
     * Concurrent requests for one editor session share a single round-trip. A
     * replacement session with the same editor id invalidates the old request
     * and starts its own. `token` disambiguates late replies.
     */
    private readonly pending = new Map<string, PendingFlush>();
    private readonly locked = new Map<string, { token: number; session: object }>();

    constructor(
        private readonly editorStore: EditorSessionStore,
        private readonly notifier: NotifierPort,
    ) {}

    /**
     * Asks the webview owning `editorId` to flush. Concurrent callers for the
     * same session share one promise. A destructive request supersedes a normal
     * one because only the former establishes the mutation lock reload requires.
     */
    requestFlush(editorId: string, options: DocumentFlushOptions = {}): Promise<FlushResult> {
        const { timeoutMs = 500, destructive = false } = options;
        const session = this.editorStore.captureEditorSession(editorId);
        if (!session) {
            return Promise.resolve({ status: "unavailable" });
        }
        const heldLock = this.locked.get(editorId);
        if (heldLock && heldLock.session !== session) {
            this.locked.delete(editorId);
        } else if (heldLock && destructive) {
            this.releaseFlush(editorId, session);
        }
        const existing = this.pending.get(editorId);
        if (existing?.session === session && (existing.destructive || !destructive)) {
            return existing.promise;
        }
        existing?.settle({ status: "unavailable" });

        let resolveRequest!: (result: FlushResult) => void;
        let settled = false;
        const token = this.nextToken++;
        const promise = new Promise<FlushResult>((resolve) => {
            resolveRequest = resolve;
        });
        const settle = (result: FlushResult): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (this.pending.get(editorId)?.token === token) {
                this.pending.delete(editorId);
            }
            if (destructive && result.status === "unavailable") {
                this.postRelease(editorId, session, token);
            }
            resolveRequest(result);
        };
        this.pending.set(editorId, { token, session, destructive, promise, settle });
        const timer = setTimeout(() => settle({ status: "unavailable" }), timeoutMs);
        try {
            void this.editorStore
                .postMessage(editorId, new FlushDocumentQuery(token, destructive))
                .then(
                    (delivered) => {
                        if (!delivered) settle({ status: "unavailable" });
                    },
                    () => settle({ status: "unavailable" }),
                );
        } catch {
            settle({ status: "unavailable" });
        }
        return promise;
    }

    /** Settles once the flush now on its way to the editor's page is answered or given up. */
    async settled(editorId: string): Promise<void> {
        await this.pending.get(editorId)?.promise;
    }

    /** Releases a mutation lock held by a successful destructive flush. */
    releaseFlush(editorId: string, session: object): void {
        const lock = this.locked.get(editorId);
        if (!lock || lock.session !== session) return;
        this.locked.delete(editorId);
        this.postRelease(editorId, session, lock.token);
    }

    /**
     * Resolves the matching outstanding request with the flushed content. A
     * reply with no matching entry or a mismatched token is a stale reply that
     * arrived after the request timed out or was superseded — logged and dropped.
     */
    handleReply(command: DocumentFlushedCommand, editorId: string): void {
        const entry = this.pending.get(editorId);
        if (!entry || entry.token !== command.token) {
            this.notifier.logDebug(
                `Ignoring stale DocumentFlushedCommand (token ${command.token}) for ${editorId}`,
            );
            return;
        }
        const reply: FlushReply = parseFlushReply(command) ?? { status: "unavailable" };
        const result: FlushResult =
            typeof command.baseContent === "string"
                ? { ...reply, baseContent: command.baseContent }
                : reply;
        if (entry.destructive && result.status !== "unavailable") {
            this.locked.set(editorId, { token: entry.token, session: entry.session });
        }
        entry.settle(result);
    }

    private postRelease(editorId: string, session: object, token: number): void {
        if (!this.editorStore.isCurrentEditorSession(editorId, session)) return;
        try {
            void this.editorStore
                .postMessage(editorId, new ReleaseDocumentFlushQuery(token))
                .catch(() => undefined);
        } catch {
            // The editor may be disposing; there is then no live webview to unlock.
        }
    }
}

/**
 * Router handler for `DocumentFlushedCommand` — routes the webview's flush reply
 * back to the outstanding {@link DocumentFlushService.requestFlush} promise.
 */
export function documentFlushedHandler(
    svc: DocumentFlushService,
): MessageHandler<DocumentFlushedCommand> {
    return (message, editorId) => {
        svc.handleReply(message, editorId);
    };
}
