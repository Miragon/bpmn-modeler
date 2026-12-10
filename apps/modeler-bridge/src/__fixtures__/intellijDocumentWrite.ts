import { DocumentWriteParams, DocumentWriteResult } from "../protocol/domain/editorSessionProtocol";

/** One open editor's Document as the IntelliJ host holds it. */
export interface IntellijDocument {
    readonly sessionId?: number;
    readonly text: string;
    /** The outside edits the host counted. A loopback has no debounce, so each counts as sent to the core. */
    readonly documentRevision: number;
}

export interface IntellijWriteAnswer {
    readonly result: DocumentWriteResult;
    /** What the Document holds after the write. */
    readonly text: string;
}

/** Whether a write, save or post reaches the Document's session: one without a session id reaches every session. */
export function addressesSession(
    requestSessionId: number | undefined,
    documentSessionId: number | undefined,
): boolean {
    return requestSessionId === undefined || requestSessionId === documentSessionId;
}

/**
 * Answers `document/write` as `EditorSessionRouter.kt` does: a write for
 * another session or at another revision than the Document's is refused, the
 * latter flagged `staleRevision`;
 * otherwise the Document stores LF line endings and the write reports a change
 * only when the text differs, with the stored text when it is not the written
 * one. `EditorSessionRouterTest` runs `intellijDocumentWrite.cases.json`, which
 * this answers too. It leaves out the refusal of a write without a revision
 * while a host change has not reached the webview: a loopback has no webview.
 */
export function intellijDocumentWrite(
    document: IntellijDocument,
    {
        sessionId,
        content: written,
        expectedDocumentRevision,
    }: Omit<DocumentWriteParams, "editorId">,
): IntellijWriteAnswer {
    if (!addressesSession(sessionId, document.sessionId)) {
        return { result: { changed: false, accepted: false }, text: document.text };
    }
    if (
        expectedDocumentRevision !== undefined &&
        expectedDocumentRevision !== document.documentRevision
    ) {
        return {
            result: { changed: false, accepted: false, staleRevision: true },
            text: document.text,
        };
    }
    const stored = written.replace(/\r\n?/g, "\n");
    const changed = document.text !== stored;
    return {
        result: {
            changed,
            accepted: true,
            normalizedContent: changed && stored !== written ? stored : undefined,
        },
        text: stored,
    };
}
