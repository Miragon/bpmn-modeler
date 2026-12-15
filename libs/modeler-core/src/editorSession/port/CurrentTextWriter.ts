import type { EditedElement } from "../domain/documentWrite";

/** What became of a rewrite: written and rendered, left alone, refused by the host, or its editor closed. */
export type CurrentTextWrite = "written" | "unchanged" | "refused" | "closed";

/** The text a rewrite puts in the document, if any, and what it found. */
export interface CurrentTextRewrite<T> {
    /** Absent leaves the document as it is. */
    readonly text?: string;
    readonly result: T;
}

export interface CurrentTextWriteResult<T> {
    readonly write: CurrentTextWrite;
    /** Absent when the editor closed before the rewrite ran. */
    readonly result?: T;
}

/** Writes into an editor's document where the core counts its revisions. */
export interface CurrentTextWriter {
    /**
     * Runs `rewrite` in the editor queue on the document's current text,
     * writes the text it returns at that text's revision, advances the
     * revision and renders it. A write the document moved past runs `rewrite`
     * again on the newer text, so it never writes over a change it did not see.
     */
    rewriteCurrentText<T>(
        editorId: string,
        rewrite: (text: string) => Promise<CurrentTextRewrite<T>>,
    ): Promise<CurrentTextWriteResult<T>>;
}

/** Tells the user of an edit the core did not write because the document changed under it. */
export interface RefusedEditReport {
    reportRefusedScript(editorId: string, element: EditedElement): void;
}

/** Edits a feature holds back from the document for a while, such as a script tab's pause. */
export interface HeldEdits {
    /** Resolves once every edit held for the editor reached its page or the document. */
    drain(editorId: string): Promise<void>;
}

/** Held edits the core writes into the document itself where no page takes them. */
export interface CoreWrittenEdits extends HeldEdits {
    /** Hands over the writer of the editor feature that owns the document. */
    serve(writer: CurrentTextWriter, refusals: RefusedEditReport): void;
}
