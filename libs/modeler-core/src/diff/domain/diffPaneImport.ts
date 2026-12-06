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

type SendFileStep = { readonly kind: "sendFile"; readonly next: DiffPaneImport };
type MarkReadyStep = { readonly kind: "markReady"; readonly next: DiffPaneImport | undefined };
type WaitStep = { readonly kind: "wait" };

/** What the host does next with a pane, and the pane's import afterwards; a wait leaves it as it is. */
export type DiffPaneImportStep = SendFileStep | MarkReadyStep | WaitStep;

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
