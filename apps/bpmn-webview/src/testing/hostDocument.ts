export type DocumentSyncOutcome = "accepted" | "dropped";

/** One text the host document held, and the revision it held it at. */
export interface HostTextVersion {
    readonly revision: number;
    readonly text: string;
    readonly cause: "opened" | "outsideChange" | "webviewWrite";
}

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
    private dirty = false;
    private readonly versions: HostTextVersion[];

    constructor(text: string) {
        this.currentText = text;
        this.versions = [{ revision: 0, text, cause: "opened" }];
    }

    get text(): string {
        return this.currentText;
    }

    get revision(): number {
        return this.currentRevision;
    }

    /** As VS Code's `TextDocument.isDirty`: changed since it was opened or last saved. */
    get isDirty(): boolean {
        return this.dirty;
    }

    /** Every text the document held, oldest first: a write that left the text as it was adds none. */
    get history(): readonly HostTextVersion[] {
        return this.versions;
    }

    /** The text `revision` started with: the opened file or the outside change that began it. */
    textAt(revision: number): string {
        const start = this.versions.find((version) => version.revision === revision);
        if (!start) throw new RangeError(`The document never reached revision ${revision}`);
        return start.text;
    }

    /** EditorSessionStore.ts:142: a sync without a revision is current only before the first outside change. */
    isRevisionCurrent(documentRevision: number | undefined): boolean {
        return documentRevision === undefined
            ? this.currentRevision === 0
            : documentRevision === this.currentRevision;
    }

    /**
     * A webview edit made against `documentRevision`. An accepted one leaves the
     * revision alone: the echo guard in `EditorDocumentSync.read` keeps the
     * host's own write from counting as an outside change.
     */
    applyWebviewSync(content: string, documentRevision: number | undefined): DocumentSyncOutcome {
        if (!this.isRevisionCurrent(documentRevision)) return "dropped";
        // VsCodeEditorHandle.writeContent applies no edit for an unchanged text, so it stays clean.
        this.change(content, "webviewWrite");
        return "accepted";
    }

    /**
     * An outside change, such as a live-sync peer's write; `false` when it
     * leaves the text as it was, which raises no change event in VS Code.
     */
    applyOutsideChange(text: string): boolean {
        if (text === this.currentText) return false;
        this.currentRevision += 1;
        this.change(text, "outsideChange");
        return true;
    }

    markSaved(): void {
        this.dirty = false;
    }

    private change(text: string, cause: HostTextVersion["cause"]): void {
        if (text === this.currentText) return;
        this.currentText = text;
        this.dirty = true;
        this.versions.push({ revision: this.currentRevision, text, cause });
    }
}
