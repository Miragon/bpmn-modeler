import {
    DocumentFlushedCommand,
    type FlushQuery,
    type HistoryMove,
} from "@miragon/bpmn-modeler-shared";

/** A flush's export, with the command-stack moves that made it since the last sync. */
export interface FlushExport {
    readonly content: string;
    readonly historyMoves?: readonly HistoryMove[];
}

/**
 * The webview-side capabilities the flush responder drives, named in domain
 * terms so every modeler webview can supply them without the
 * responder importing either modeler.
 */
export interface FlushSource {
    /** Whether the modeler has finished bootstrapping. */
    isReady(): boolean;
    /**
     * Whether a sync is scheduled, in flight or held back by a running import,
     * or input the source tracks waits to reach the document.
     */
    hasPendingSync(): boolean;
    /**
     * Whether host-authoritative content waits for its throttled import or is
     * being imported, or the page cannot read the host's text: the page then
     * never writes over it.
     */
    hasPendingHostUpdate(): boolean;
    /** Whether the modeler was edited since it last imported a host document, synced or not. */
    isEditedSinceHostImport(): boolean;
    /** Monotonic generation incremented as each host update arrives. */
    hostUpdateVersion(): number;
    /** Revision of the host document currently represented by the modeler. */
    documentRevision(): number;
    /** Forces the normal sync path now and waits until it settles. */
    flushPendingSync(): Promise<void>;
    /** Prevents user mutations before destructive teardown inspects pending work. */
    beginDestructiveFlush(): void;
    /** Restores interaction when the host declines the destructive action. */
    endDestructiveFlush(): void;
    /**
     * Exports the full document, with the waiting input the source tracks
     * applied and the sync it owes sent ahead.
     */
    exportContent(): Promise<FlushExport>;
}

/**
 * Builds the webview handler for a {@link FlushQuery}. It reconciles the
 * outbound sync with the host's save/close path so a persist never writes
 * stale content, resting on two properties of this system:
 *
 * - **the normal sync remains a fallback.** An edit goes out with its change,
 *   so a flush finds pending only panel input still in its debounce or a sync
 *   a running import holds back. A save's export sends that sync ahead of it; a
 *   destructive flush locks interaction and drains it before exporting. In
 *   either case a lost reply cannot strand the only copy of an edit.
 * - **the pending gates protect host-authoritative content.** The webview model
 *   can lag the host buffer while a raw source edit is importing. Export is
 *   allowed only for a pending outbound edit (on an `exportWhenEdited` flush,
 *   for any edit since the last host import) and never while a host text waits
 *   for its import or is being imported: then the host copy wins with a
 *   `host-updated` reply, also through a stream of pushes that never pauses.
 *
 * A `token` echoes the query so the host can match/expire replies. The explicit
 * status distinguishes known-clean, exported, and unavailable modelers without
 * forcing the host to wait for a timeout.
 */
export function createFlushResponder(
    source: FlushSource,
    post: (reply: DocumentFlushedCommand) => void,
): (query: FlushQuery) => Promise<void> {
    let lockedToken: number | undefined;

    const release = (token: number): void => {
        if (lockedToken !== token) return;
        lockedToken = undefined;
        source.endDestructiveFlush();
    };

    return async (flush: FlushQuery): Promise<void> => {
        if (flush.type === "ReleaseDocumentFlushQuery") {
            release(flush.token);
            return;
        }
        if (!source.isReady()) {
            post(new DocumentFlushedCommand(flush.token, undefined, "unavailable"));
            return;
        }
        let hostUpdateVersion = source.hostUpdateVersion();
        const hostUpdated = (): boolean =>
            source.hasPendingHostUpdate() || source.hostUpdateVersion() !== hostUpdateVersion;
        // A host that still holds an earlier sync compares revisions to tell whether the
        // page has imported a newer document since.
        const postWithoutExport = (status: "clean" | "host-updated"): void =>
            post(
                new DocumentFlushedCommand(
                    flush.token,
                    undefined,
                    status,
                    source.documentRevision(),
                ),
            );
        if (!flush.destructive && (hostUpdated() || !source.hasPendingSync())) {
            postWithoutExport(hostUpdated() ? "host-updated" : "clean");
            return;
        }

        try {
            if (flush.destructive) {
                if (lockedToken !== undefined) release(lockedToken);
                lockedToken = flush.token;
                source.beginDestructiveFlush();
                hostUpdateVersion = source.hostUpdateVersion();
                const mayHoldUnsyncedEdit =
                    source.hasPendingSync() ||
                    (flush.exportWhenEdited && source.isEditedSinceHostImport());
                if (hostUpdated() || !mayHoldUnsyncedEdit) {
                    postWithoutExport(hostUpdated() ? "host-updated" : "clean");
                    return;
                }
                await source.flushPendingSync();
                if (hostUpdated()) {
                    postWithoutExport("host-updated");
                    return;
                }
            }
            const { content, historyMoves } = await source.exportContent();
            if (hostUpdated()) {
                postWithoutExport("host-updated");
                return;
            }
            post(
                new DocumentFlushedCommand(
                    flush.token,
                    content,
                    "flushed",
                    source.documentRevision(),
                    historyMoves,
                ),
            );
        } catch {
            if (hostUpdated()) {
                postWithoutExport("host-updated");
                return;
            }
            if (flush.destructive) {
                release(flush.token);
            } else {
                try {
                    await source.flushPendingSync();
                } catch {
                    // The explicit unavailable result still prevents teardown.
                }
            }
            post(new DocumentFlushedCommand(flush.token, undefined, "unavailable"));
        }
    };
}
