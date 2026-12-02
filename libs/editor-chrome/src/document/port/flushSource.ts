/**
 * The webview-side capabilities the flush responder drives, named in domain
 * terms so every modeler webview can supply them without the
 * responder importing either modeler.
 */
export interface FlushSource {
    /** Whether the modeler has finished bootstrapping. */
    isReady(): boolean;
    /**
     * Whether a debounced sync is scheduled or in flight, or input the source
     * tracks waits to reach the document.
     */
    hasPendingSync(): boolean;
    /** Whether host-authoritative content is waiting to finish importing. */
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
    /** Exports the full document, with the waiting input the source tracks applied. */
    exportContent(): Promise<string>;
}
