import { documentHoldsWrite, sameDocumentText } from "../../../editorSession/domain/documentWrite";
import {
    CurrentTextRewrite,
    CurrentTextWriteResult,
} from "../../../editorSession/port/CurrentTextWriter";
import { MAX_MERGE_ATTEMPTS } from "../../../editorSession/service/CrossingEditMerge";
import {
    DocumentSnapshot,
    EditorDocumentSync,
} from "../../../editorSession/service/EditorDocumentSync";
import { EditorSessionStore } from "../../../editorSession/service/EditorSessionStore";

/**
 * What became of the core's write over a snapshot: written and the revision
 * advanced, refused by the host, or overtaken by an outside change that
 * landed meanwhile and renders itself.
 */
export type SnapshotWrite = "written" | "refused" | "overtaken";

/**
 * The core's own writes into a BPMN document where it counts the revisions:
 * each is made at the revision of the text it was computed on and advances
 * it, so a page edit made on the older text is merged, not written over.
 */
export class CoreTextWrite {
    constructor(
        private readonly store: EditorSessionStore,
        private readonly documents: EditorDocumentSync,
        private readonly display: (editorId: string) => Promise<boolean>,
    ) {}

    /** Writes `text` over the snapshot it was computed on; runs in the editor queue. */
    async writeOver(
        editorId: string,
        snapshot: DocumentSnapshot,
        text: string,
    ): Promise<SnapshotWrite> {
        if (!documentHoldsWrite(await this.documents.write(editorId, text, snapshot.revision))) {
            return "refused";
        }
        if (
            !snapshot.isCurrent() ||
            !sameDocumentText(this.documents.snapshot(editorId).content, text)
        ) {
            return "overtaken";
        }
        this.store.markHostDocumentUpdated(editorId);
        return "written";
    }

    /** See `CurrentTextWriter.rewriteCurrentText`. */
    async rewrite<T>(
        editorId: string,
        rewrite: (text: string) => Promise<CurrentTextRewrite<T>>,
    ): Promise<CurrentTextWriteResult<T>> {
        const session = this.store.captureEditorSession(editorId);
        if (!session) return { write: "closed" };
        const rewritten = await this.store.runInEditorQueue(editorId, () =>
            this.rewriteInQueue(editorId, session, rewrite),
        );
        return rewritten ?? { write: "closed" };
    }

    // Whatever became of the rewrite, the edit or tab it decided holds the text the document is left at.
    private async rewriteInQueue<T>(
        editorId: string,
        session: object,
        rewrite: (text: string) => Promise<CurrentTextRewrite<T>>,
    ): Promise<CurrentTextWriteResult<T>> {
        let rewritten: CurrentTextWriteResult<T>;
        try {
            rewritten = await this.writeAttempts(editorId, session, rewrite);
        } finally {
            this.store.coreHandledEdit(editorId, session);
        }
        if (rewritten.write === "written") await this.display(editorId);
        return rewritten;
    }

    private async writeAttempts<T>(
        editorId: string,
        session: object,
        rewrite: (text: string) => Promise<CurrentTextRewrite<T>>,
    ): Promise<CurrentTextWriteResult<T>> {
        let result: T | undefined;
        for (let attempt = 0; attempt < MAX_MERGE_ATTEMPTS; attempt++) {
            if (!this.store.isCurrentEditorSession(editorId, session)) return { write: "closed" };
            const snapshot = this.documents.snapshot(editorId);
            const rewritten = await rewrite(snapshot.content);
            result = rewritten.result;
            if (rewritten.text === undefined) return { write: "unchanged", result };
            const written = await this.writeOver(editorId, snapshot, rewritten.text);
            if (written === "written") return { write: "written", result };
            // Only a change the core heard of is worth a rewrite on the newer text.
            if (written === "refused" && snapshot.isCurrent()) return { write: "refused", result };
        }
        return { write: "refused", result };
    }
}
