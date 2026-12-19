import {
    type DocumentFlushedCommand,
    FlushDocumentQuery,
    type FlushReply,
    parseFlushReply,
} from "@miragon/bpmn-modeler-shared";

// DocumentFlushService.ts:62
export const FLUSH_TIMEOUT_MS = 500;

export interface FlushRoundTripResult {
    readonly reply: FlushReply;
    /** The text the page made its export on, when it says so (DocumentFlushService.ts `FlushResult`). */
    readonly baseContent?: string;
    /** `false` when no reply with the token came back before the timeout or the host closed. */
    readonly replied: boolean;
}

interface PendingFlush {
    readonly token: number;
    settle(result: FlushRoundTripResult): void;
}

const NO_REPLY: FlushRoundTripResult = { reply: { status: "unavailable" }, replied: false };

/**
 * The host half of a non-destructive flush, as `DocumentFlushService` runs
 * it: a request posts a {@link FlushDocumentQuery} with a fresh token and
 * resolves with the page's reply, or `unavailable` after the timeout. A
 * reply with another token is stale and dropped. It never rejects. One
 * request waits at a time: the host runs its saves one after another.
 */
export class FlushRoundTrip {
    private nextToken = 1;
    private pending: PendingFlush | undefined;

    constructor(
        private readonly post: (query: FlushDocumentQuery) => void,
        private readonly timeoutMs = FLUSH_TIMEOUT_MS,
    ) {}

    request(): Promise<FlushRoundTripResult> {
        if (this.pending) throw new Error("A flush is still waiting for its reply");
        const token = this.nextToken++;
        return new Promise((resolve) => {
            // Cleared when the request settles, so it only ever fires for this one.
            const timer = setTimeout(() => this.pending?.settle(NO_REPLY), this.timeoutMs);
            this.pending = {
                token,
                settle: (result) => {
                    clearTimeout(timer);
                    this.pending = undefined;
                    resolve(result);
                },
            };
            this.post(new FlushDocumentQuery(token, false));
        });
    }

    handleReply(command: DocumentFlushedCommand): void {
        if (this.pending?.token !== command.token) return;
        this.pending.settle({
            reply: parseFlushReply(command) ?? { status: "unavailable" },
            baseContent: command.baseContent,
            replied: true,
        });
    }

    /** Answers a request still waiting as unanswered. */
    cancel(): void {
        this.pending?.settle(NO_REPLY);
    }
}
