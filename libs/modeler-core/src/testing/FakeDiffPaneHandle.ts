import { DiffRevision } from "../diff/domain/DiffRevision";
import { DiffPaneHandle } from "../diff/port/DiffPaneHandle";

/** One diff pane whose document and webview live in memory; `posted` records what reached the webview. */
export class FakeDiffPaneHandle implements DiffPaneHandle {
    readonly posted: unknown[] = [];
    /** The pane was closed through {@link dispose}, as its tab would close. */
    disposed = false;
    private ready = false;

    constructor(
        readonly uri: string,
        private text = "",
        readonly revision: DiffRevision = { kind: "unknown" },
    ) {}

    isReady(): boolean {
        return this.ready;
    }

    setReady(): void {
        this.ready = true;
    }

    getText(): string {
        return this.text;
    }

    /** Changes the pane's document, as an edit, a checkout or a commit would. */
    changeText(text: string): void {
        this.text = text;
    }

    async postMessage(message: unknown): Promise<boolean> {
        this.posted.push(message);
        return true;
    }

    dispose(): void {
        this.disposed = true;
    }
}
