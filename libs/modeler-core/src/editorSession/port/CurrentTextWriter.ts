import type { EditedElement } from "../domain/documentWrite";
import type { ScriptLossCause } from "../domain/droppedEdit";

/** What became of a rewrite: written and rendered, left alone, refused by the host, or its editor closed. */
type CurrentTextWrite = "written" | "unchanged" | "refused" | "closed";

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

/** Writes edits no page took into an editor's document where the core counts its revisions. */
export interface CurrentTextWriter {
    /**
     * Runs `rewrite` in the editor queue on the document's current text,
     * writes the text it returns at that text's revision, advances the
     * revision and renders it. A write the document moved past runs `rewrite`
     * again on the newer text, so it never writes over a change it did not see.
     * Whatever its outcome, failures included, the page takes edits again only
     * once it imported the text the document is left at, or booted.
     */
    rewriteCurrentText<T>(
        editorId: string,
        rewrite: (text: string) => Promise<CurrentTextRewrite<T>>,
    ): Promise<CurrentTextWriteResult<T>>;
}

/** Tells the user of a script tab's edit the core did not write. */
export interface UnwrittenScriptReport {
    reportUnwrittenScript(editorId: string, element: EditedElement, cause: ScriptLossCause): void;
}

/** Edits a feature holds back from the document for a while, such as a script tab's pause. */
export interface HeldEdits {
    /** Resolves once every edit held for the editor reached its page or the document. */
    drain(editorId: string): Promise<void>;
}

/** Held edits the core writes into the document itself where no page takes them. */
export interface CoreWrittenEdits extends HeldEdits {
    /**
     * Hands over the editor feature's report of edits the core did not write,
     * and its writer where the core counts the document's revisions.
     */
    serve(report: UnwrittenScriptReport, writer?: CurrentTextWriter): void;
}
