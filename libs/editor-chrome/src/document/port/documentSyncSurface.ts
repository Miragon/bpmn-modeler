import type { OwnEditTexts } from "@miragon/bpmn-modeler-types/domain";

/** How a surface drew a text it took. */
export interface DrawnText {
    /** The surface patched its canvas to the text instead of importing it. */
    readonly patched: boolean;
}

/** The document I/O the sync needs from whichever modeler is live. */
export interface DocumentSyncSurface {
    /**
     * Resolves to nothing for a surface that always imports.
     *
     * @param ownEdits The page's texts around edits that `content` may lack or
     *   bring back, for a surface that marks what others changed; absent when there are none.
     */
    importDocument(
        content: string | undefined,
        ownEdits?: readonly OwnEditTexts[],
    ): Promise<DrawnText | void>;
    /** Reads the document in the task it is called in, so the export matches the revision shown then. */
    exportDocument(): Promise<string>;
    /** Runs after each outbound sync was posted. */
    afterSync?(): void;
    /** Whether the surface holds input it has not applied to the document yet. */
    hasPendingInput?(): boolean;
    /** Applies that input to the document now. */
    flushPendingInput?(): void;
}
