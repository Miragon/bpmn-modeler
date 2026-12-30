import { DocumentFlushedCommand, type FlushQuery } from "@miragon/bpmn-modeler-shared";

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
    /**
     * Sends what the page still owes though a host update waits, where the host
     * merges it. Absent for a source whose host would drop it as stale.
     */
    sendOverHostUpdate?(): Promise<void>;
    /** Prevents user mutations before destructive teardown inspects pending work. */
    beginDestructiveFlush(): void;
    /** Restores interaction when the host declines the destructive action. */
    endDestructiveFlush(): void;
    /** The text the page imported, while no sync carried it to the host as the base of its edit. */
    editBase?(): string | undefined;
    /**
     * Exports the full document, with the waiting input the source tracks
     * applied, once a sync exported before it was posted: the host merges each
     * export on the one it took before.
     */
    exportContent(): Promise<string>;
}

/**
 * Builds the webview handler for a {@link FlushQuery}. It reconciles the
 * outbound sync with the host's save/close path so a persist never writes
 * stale content, resting on two properties of this system:
 *
 * - **the normal sync remains a fallback.** An edit goes out with its change,
 *   so a flush finds pending only panel input still in its debounce or a sync
 *   a running import holds back. A save leaves that sync to its own path; a
 *   destructive flush locks interaction and drains it before exporting. In
 *   either case a lost reply cannot strand the only copy of an edit.
 * - **the pending gates protect host-authoritative content.** The webview model
 *   can lag the host buffer while a raw source edit is importing. Export is
 *   allowed only for a pending outbound edit (on an `exportWhenEdited` flush,
 *   for any edit since the last host import) and never while a host text waits
 *   for its import or is being imported: then the host copy wins with a
 *   `host-updated` reply, also through a stream of pushes that never pauses.
 *   Before that reply the source sends what it owes to a host that merges it.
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
        const postUnavailable = (): void => {
            if (flush.destructive) release(flush.token);
            post(new DocumentFlushedCommand(flush.token, undefined, "unavailable"));
        };
        const keepHostText = async (): Promise<void> => {
            try {
                await source.sendOverHostUpdate?.();
            } catch {
                postUnavailable();
                return;
            }
            postWithoutExport("host-updated");
        };
        if (!flush.destructive) {
            if (hostUpdated()) return keepHostText();
            if (!source.hasPendingSync()) {
                postWithoutExport("clean");
                return;
            }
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
                if (hostUpdated()) return await keepHostText();
                if (!mayHoldUnsyncedEdit) {
                    postWithoutExport("clean");
                    return;
                }
                await source.flushPendingSync();
                if (hostUpdated()) return await keepHostText();
            }
            const base = source.editBase?.();
            const content = await source.exportContent();
            if (hostUpdated()) return await keepHostText();
            post(
                new DocumentFlushedCommand(
                    flush.token,
                    content,
                    "flushed",
                    source.documentRevision(),
                    base,
                ),
            );
        } catch {
            if (hostUpdated()) return keepHostText();
            if (!flush.destructive) {
                try {
                    await source.flushPendingSync();
                } catch {
                    // The explicit unavailable result still prevents teardown.
                }
            }
            postUnavailable();
        }
    };
}
