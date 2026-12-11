import { LoggerPort } from "../../kernel/port/hostPorts";
import { uriDisplayName } from "../../kernel/domain/workspacePath";
import { DocumentWriteOutcome, hostWriteOutcome } from "../domain/documentWrite";
import { refusedForOutsideChangeLogLine } from "../domain/droppedEditNotice";
import { EditorSessionStore } from "./EditorSessionStore";

/**
 * The open editors' documents, addressed by `editorId`: routes each call to
 * the editor's {@link EditorHandle}, the only holder of the host's document,
 * and reads a write the host refused while its document changed as stale.
 *
 * Every method takes an explicit `editorId` so operations always reach the
 * correct document when editors are open side-by-side — avoiding the split-view
 * white-screen bug that occurred when I/O implicitly routed through the active
 * editor.
 */
export class EditorSessionDocuments {
    constructor(
        private readonly editorStore: EditorSessionStore,
        private readonly logger: LoggerPort,
    ) {}

    /** @throws for an editor the store does not hold. */
    getContent(editorId: string): string {
        return this.editorStore.requireHandle(editorId).getContent();
    }

    /** The editor's `EditorHandle.documentPath`: `/`-separated, so callers take `posix.dirname` of it. */
    getFilePath(editorId: string): string {
        return this.editorStore.requireHandle(editorId).documentPath();
    }

    /**
     * @returns `stale` without asking the host when the core already knows a
     * newer revision than `expectedDocumentRevision`, or when the host refused
     * the write after the core learned of a newer revision while it was
     * written; otherwise the host's `EditorHandle.writeContent` result.
     */
    write(
        editorId: string,
        content: string,
        expectedDocumentRevision?: number,
    ): Promise<DocumentWriteOutcome> {
        if (
            expectedDocumentRevision !== undefined &&
            !this.editorStore.isHostDocumentRevisionCurrent(editorId, expectedDocumentRevision)
        ) {
            return Promise.resolve("stale");
        }
        const handle = this.editorStore.requireHandle(editorId);
        const answer = handle.writeContent(content, expectedDocumentRevision);
        if (expectedDocumentRevision === undefined) return answer;
        return answer.then((outcome) =>
            this.afterWrite(editorId, handle, expectedDocumentRevision, outcome),
        );
    }

    private afterWrite(
        editorId: string,
        handle: object,
        writeRevision: number,
        answer: DocumentWriteOutcome,
    ): DocumentWriteOutcome {
        // A closed or replaced session has no revision to compare with.
        if (!this.editorStore.isCurrentEditorSession(editorId, handle)) return answer;
        const outcome = hostWriteOutcome(
            answer,
            !this.editorStore.isHostDocumentRevisionCurrent(editorId, writeRevision),
        );
        if (outcome !== answer) {
            this.logger.logInfo(
                refusedForOutsideChangeLogLine(
                    uriDisplayName(editorId),
                    writeRevision,
                    this.editorStore.currentHostDocumentRevision(editorId),
                ),
            );
        }
        return outcome;
    }

    /**
     * @returns `true` when the document is saved or had nothing to save; `false`
     * when the host could not save it.
     */
    save(editorId: string): Promise<boolean> {
        return this.editorStore.requireHandle(editorId).save();
    }
}
