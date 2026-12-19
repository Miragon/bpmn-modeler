/** Where a diff pane is with the file the host sent it. */
export interface DiffPaneImport {
    readonly sentText: string;
    /**
     * The page reported ready since it last asked for its file. Until then it
     * may not listen for a file yet: the BPMN page drops one that arrives
     * before its diff plumbing starts.
     */
    readonly takesFiles: boolean;
}

/** What the host does next with a pane, and the pane's import afterwards; a wait leaves it as it is. */
export type SendFileStep = { readonly kind: "sendFile"; readonly next: DiffPaneImport };
type MarkReadyStep = { readonly kind: "markReady"; readonly next: DiffPaneImport | undefined };
export type WaitStep = { readonly kind: "wait" };

/** The page asked for its file, on its first load or a reload: it takes no other until it reports ready. */
export function fileRequested(documentText: string): DiffPaneImport {
    return { sentText: documentText, takesFiles: false };
}

/**
 * The page imported the file it was sent. In a diff that follows its files'
 * changes, a pane that imported a text its document no longer holds is sent
 * its file again instead of being marked ready.
 */
export function readyReported(
    current: DiffPaneImport | undefined,
    documentText: string,
    followsChanges: boolean,
): SendFileStep | MarkReadyStep {
    if (current === undefined) return { kind: "markReady", next: undefined };
    if (followsChanges && current.sentText !== documentText) {
        return { kind: "sendFile", next: { sentText: documentText, takesFiles: true } };
    }
    return { kind: "markReady", next: { ...current, takesFiles: true } };
}

/** The pane's document changed: a pane that takes files and shows an older text is sent it again. */
export function documentChanged(
    current: DiffPaneImport | undefined,
    documentText: string,
    followsChanges: boolean,
): SendFileStep | WaitStep {
    if (current?.takesFiles && followsChanges && current.sentText !== documentText) {
        return { kind: "sendFile", next: { sentText: documentText, takesFiles: true } };
    }
    return { kind: "wait" };
}

/**
 * A file kept from a pane while it is kept hidden: it imports nothing until
 * shown. A first import owed stays one, since the page takes no other file
 * until it reports ready.
 */
export function fileOwed(owed: DiffPaneImport | undefined, next: DiffPaneImport): DiffPaneImport {
    return { sentText: next.sentText, takesFiles: (owed?.takesFiles ?? true) && next.takesFiles };
}

/**
 * The pane a file was kept from is shown: it is sent the document's text as it
 * is now, unless it takes files and shows that text already.
 */
export function owedFileShown(
    current: DiffPaneImport | undefined,
    owed: DiffPaneImport,
    documentText: string,
): SendFileStep | WaitStep {
    if (owed.takesFiles && current?.takesFiles && current.sentText === documentText) {
        return { kind: "wait" };
    }
    return { kind: "sendFile", next: { sentText: documentText, takesFiles: owed.takesFiles } };
}
