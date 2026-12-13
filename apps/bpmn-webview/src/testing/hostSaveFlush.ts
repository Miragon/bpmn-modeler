import {
    decideFlushWrite,
    type ReportedHistoryMoves,
    type DocumentFlushStatus,
    type FlushWriteDecision,
} from "@miragon/bpmn-modeler-shared";

import type { FlushRoundTrip } from "./flushRoundTrip";
import type { DocumentSyncOutcome, HostDocument } from "./hostDocument";

/** Who saved: the spec through `saveFlush()`, or designIQ's binding. */
export type SaveTrigger = "explicit" | "designIq";

export interface DocumentFlushRecord {
    readonly trigger: SaveTrigger;
    /** The reply's status as `DocumentFlushService` resolves it, so `unavailable` without a reply too. */
    readonly status: DocumentFlushStatus;
    /** `false` when no reply came back within the flush timeout. */
    readonly replied: boolean;
    readonly decision: FlushWriteDecision["kind"];
    /** What became of a `writeExport`; `none` for every other decision. */
    readonly outcome: DocumentSyncOutcome | "none";
    /** The revision the page answered for, which a `writeExport` is checked against. */
    readonly documentRevision: number | undefined;
    /** The host's revision when the decision was taken. */
    readonly hostRevision: number;
    /** What a `writeExport` carried. */
    readonly content: string | undefined;
    /** `performance.now()` when the save asked the page to flush. */
    readonly requestedAt: number;
    /** `performance.now()` when the decision was applied. */
    readonly at: number;
}

type SavedDocument = Pick<HostDocument, "isDirty" | "revision" | "markSaved">;

/** The revision-checked write a page sync takes, whose echo the host does not render. */
type WebviewWrite = (
    content: string,
    documentRevision: number | undefined,
    historyMoves: ReportedHistoryMoves | undefined,
) => DocumentSyncOutcome;

/**
 * VS Code saving the document with our save participant: the
 * `onWillSaveTextDocument` listener (DocumentSaveFlushController.ts:29-36)
 * runs `PendingEditsFlush.flushIntoDocument` non-destructively, then the
 * document is saved. Saves run one after another. A designIQ save is not
 * forced as Ctrl+S is, so VS Code skips it when its turn comes and the
 * document is clean (`TextFileEditorModel.doSave`).
 */
export class HostSaveFlush {
    readonly records: DocumentFlushRecord[] = [];
    private queue: Promise<unknown> = Promise.resolve();
    private closed = false;

    constructor(
        private readonly document: SavedDocument,
        private readonly write: WebviewWrite,
        private readonly flushes: FlushRoundTrip,
    ) {}

    /** `undefined` for a skipped save or a host that closed before the reply. */
    save(trigger: SaveTrigger): Promise<DocumentFlushRecord | undefined> {
        const saved = this.queue.then(() => this.run(trigger));
        this.queue = saved;
        return saved;
    }

    close(): void {
        this.closed = true;
        this.flushes.cancel();
    }

    private async run(trigger: SaveTrigger): Promise<DocumentFlushRecord | undefined> {
        if (this.closed || (trigger === "designIq" && !this.document.isDirty)) return undefined;
        const requestedAt = performance.now();
        const { reply, replied } = await this.flushes.request();
        if (this.closed) return undefined;
        // PendingEditsFlush.ts:60: every page sync reaches the document through the core's own sync path.
        const decision = decideFlushWrite(reply, undefined, false);
        const hostRevision = this.document.revision;
        const outcome =
            decision.kind === "writeExport"
                ? this.write(decision.content, decision.documentRevision, decision.historyMoves)
                : "none";
        this.document.markSaved();
        const record: DocumentFlushRecord = {
            trigger,
            status: reply.status,
            replied,
            decision: decision.kind,
            outcome,
            documentRevision: reply.documentRevision,
            hostRevision,
            content: decision.kind === "writeExport" ? decision.content : undefined,
            requestedAt,
            at: performance.now(),
        };
        this.records.push(record);
        return record;
    }
}
