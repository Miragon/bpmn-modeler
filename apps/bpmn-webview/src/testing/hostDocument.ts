export type DocumentSyncOutcome = "accepted" | "dropped";

/**
 * The extension host's copy of an open BPMN document and its causation
 * revision, with the rules of `EditorSessionStore`, `EditorDocumentSync` and
 * `orderedDocumentDispatch` in libs/modeler-core. A write applies at once:
 * there is no editor queue and no async write window, so a peer's change that
 * lands while the core awaits its own write cannot be played here.
 */
export class HostDocument {
    private currentText: string;
    private currentRevision = 0;

    constructor(text: string) {
        this.currentText = text;
    }

    get text(): string {
        return this.currentText;
    }

    get revision(): number {
        return this.currentRevision;
    }

    /** EditorSessionStore.ts:142: a sync without a revision is current only before the first outside change. */
    isRevisionCurrent(documentRevision: number | undefined): boolean {
        return documentRevision === undefined
            ? this.currentRevision === 0
            : documentRevision === this.currentRevision;
    }

    /**
     * A webview edit made against `documentRevision`. An accepted one leaves the
     * revision alone: the echo guard (EditorDocumentSync.ts:56) keeps the
     * host's own write from counting as an outside change.
     */
    applyWebviewSync(content: string, documentRevision: number | undefined): DocumentSyncOutcome {
        if (!this.isRevisionCurrent(documentRevision)) return "dropped";
        this.currentText = content;
        return "accepted";
    }

    /**
     * An outside change, such as a live-sync peer's write; `false` when it
     * leaves the text as it was, which raises no change event in VS Code.
     */
    applyOutsideChange(text: string): boolean {
        if (text === this.currentText) return false;
        this.currentText = text;
        this.currentRevision += 1;
        return true;
    }
}
