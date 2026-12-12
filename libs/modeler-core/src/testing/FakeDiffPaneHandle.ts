import { DiffRevision } from "../diff/domain/DiffRevision";
import { DiffPaneHandle } from "../diff/port/DiffPaneHandle";
import { PageVisibility } from "../kernel/domain/pageVisibility";
import { PageVisibilityReport } from "../kernel/port/pageVisibilityReport";

/** One diff pane whose document and webview live in memory; `posted` records what reached the webview. */
export class FakeDiffPaneHandle implements DiffPaneHandle {
    readonly posted: unknown[] = [];
    /** The pane was closed through {@link dispose}, as its tab would close. */
    disposed = false;
    private ready = false;
    private page: PageVisibility = "shown";
    private readonly pageChanges = new Set<(page: PageVisibility) => void>();

    readonly pageVisibility: PageVisibilityReport = {
        current: () => this.page,
        onDidChange: (callback) => {
            this.pageChanges.add(callback);
            return { dispose: () => this.pageChanges.delete(callback) };
        },
    };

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

    /** Plays a tab switch away: `keep` keeps the page alive, otherwise the host tears it down. */
    hidePage({ keep }: { keep: boolean }): void {
        this.page = keep ? "keptHidden" : "unloaded";
        [...this.pageChanges].forEach((callback) => callback(this.page));
    }

    /** Plays a tab switch back to this pane. */
    showPage(): void {
        this.page = "shown";
        [...this.pageChanges].forEach((callback) => callback(this.page));
    }

    async postMessage(message: unknown): Promise<boolean> {
        this.posted.push(message);
        return true;
    }

    dispose(): void {
        this.disposed = true;
    }
}
