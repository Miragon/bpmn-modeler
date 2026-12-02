/** The document I/O the sync needs from whichever modeler is live. */
export interface DocumentSyncSurface {
    importDocument(content: string | undefined): Promise<void>;
    exportDocument(): Promise<string>;
    /** Runs after each outbound sync was posted. */
    afterSync?(): void;
    /** Whether the surface holds input it has not applied to the document yet. */
    hasPendingInput?(): boolean;
    /** Applies that input to the document now. */
    flushPendingInput?(): void;
}
