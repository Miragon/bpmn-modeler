import {
    Disposable,
    EndOfLine,
    Range,
    TextDocument,
    WebviewPanel,
    workspace,
    WorkspaceEdit,
} from "vscode";

import { Command, Query } from "@miragon/bpmn-modeler-shared";

import {
    canReceivePosts,
    DocumentChangeEvent,
    DocumentWriteOutcome,
    EditorHandle,
    documentReplacement,
    EditorSubscription,
    PageVisibilityReport,
    SettingChange,
} from "@miragon/bpmn-modeler-core";
import { bootstrapWebview, parkWebview } from "./bootstrapWebview";
import { toUri } from "./uriPath";
import { onDidChangeModelerSetting } from "./modelerConfiguration";
import { canonicalPath } from "../../domain/canonicalPath";
import { webviewPanelVisibility } from "./webviewPanelVisibility";

/**
 * VS Code adapter for {@link EditorHandle}: wraps a `WebviewPanel` + the
 * `TextDocument` it edits, plus a per-session disposables bag. This is the only
 * place that names `WebviewPanel`/`TextDocument`, which is what lets
 * `EditorSessionStore` and the services it feeds stay free of `vscode` —
 * mirroring how `WebviewPaneHandle` wraps the diff pane behind `DiffPaneHandle`.
 *
 * Document mutation (`writeContent`/`save`) lives here rather than in a separate
 * helper because only the holder of the concrete `TextDocument` can build the
 * `WorkspaceEdit`; the core's `EditorSessionDocuments` just routes an
 * `editorId` to this handle.
 */
export class VsCodeEditorHandle implements EditorHandle {
    private readonly subscriptions: Disposable[] = [];
    private disposed = false;
    /** Set while the page is parked: boots it once its tab is shown. */
    private bootOnShow: Disposable | undefined;
    private readonly parkListeners = new Set<() => void>();

    private constructor(
        readonly id: string,
        private readonly panel: WebviewPanel,
        private readonly document: TextDocument,
        // Retained so reload() can rebuild the exact same HTML the session
        // opened with (viewType branches BPMN vs. DMN; the visibility flag
        // keeps the properties panel from flashing on the re-render).
        private readonly viewType: string,
        private readonly initialPanelVisible: boolean,
    ) {
        this.pageVisibility = webviewPanelVisibility(panel, {
            isParked: () => this.bootOnShow !== undefined,
            onDidPark: (listener) => {
                this.parkListeners.add(listener);
                return { dispose: () => this.parkListeners.delete(listener) };
            },
        });
    }

    readonly pageVisibility: PageVisibilityReport;

    /**
     * Bootstraps the webview HTML and returns a ready handle. The webview is
     * configured before the session is registered so the first paint already
     * carries the persisted panel state.
     *
     * @param initialPanelVisible The host's global default, pre-applied to the
     *   HTML (BPMN and DMN) so the properties panel never flashes before the
     *   webview settles. A webview with its own persisted per-editor
     *   `panelVisible` entry overrides this at runtime.
     */
    static create(
        viewType: string,
        editorId: string,
        webviewPanel: WebviewPanel,
        document: TextDocument,
        initialPanelVisible: boolean = true,
    ): VsCodeEditorHandle {
        const panel = bootstrapWebview(webviewPanel, { viewType, initialPanelVisible });
        return new VsCodeEditorHandle(editorId, panel, document, viewType, initialPanelVisible);
    }

    documentUriString(): string {
        return this.document.uri.toString();
    }

    documentPath(): string {
        return canonicalPath(this.document.uri);
    }

    documentFsPath(): string {
        return this.document.uri.fsPath;
    }

    documentScheme(): string {
        return this.document.uri.scheme;
    }

    getContent(): string {
        return this.document.getText();
    }

    /**
     * Refuses documents on a read-only file system (e.g. `git:`, the compare
     * viewer's provider) — an `applyEdit` against those either silently no-ops
     * or bubbles a confusing provider error. Reaching here with a read-only
     * document signals a missing viewer-mode branch upstream; fail loudly.
     *
     * @returns `unchanged` when the document already holds `content`,
     * otherwise whether VS Code applied the edit.
     */
    async writeContent(
        content: string,
        _expectedDocumentRevision?: number,
    ): Promise<DocumentWriteOutcome> {
        this.assertWritableFileSystem("write to", "editable");

        const replacement = documentReplacement(
            this.document.getText(),
            content,
            this.document.eol === EndOfLine.CRLF ? "\r\n" : "\n",
        );
        if (!replacement) {
            return "unchanged";
        }

        // Only the changed range, so a text editor open beside keeps its cursor.
        const edit = new WorkspaceEdit();
        edit.replace(
            this.document.uri,
            new Range(
                this.document.positionAt(replacement.start),
                this.document.positionAt(replacement.end),
            ),
            replacement.text,
        );
        return (await workspace.applyEdit(edit)) ? "applied" : "refused";
    }

    async save(): Promise<boolean> {
        this.assertWritableFileSystem("save", "persistable");
        // VS Code answers false for a read-only document even when it has
        // nothing to save; a failed write leaves the document dirty.
        return (await this.document.save()) || !this.document.isDirty;
    }

    /**
     * @throws If the page is torn down while hidden, or if
     *   `webview.postMessage` returns `false`. A page that is not retained
     *   (DMN, Form) is torn down while hidden, a parked BPMN page too; callers
     *   detect this exact message to know the page asks again once shown.
     */
    async postMessage(message: Command | Query): Promise<boolean> {
        if (!canReceivePosts(this.pageVisibility.current())) {
            throw new Error("The active editor is hidden.");
        }
        if (await this.panel.webview.postMessage(message)) {
            return true;
        }
        throw new Error("Failed to send message to the webview.");
    }

    /**
     * Re-assigns `webview.html` (with a fresh nonce) to restart the webview app
     * in place. Reloading always retears the iframe even for identical content,
     * so the restarted app re-runs its startup handshake — re-requesting the
     * document (its dirty `TextDocument` text survives), element templates, and
     * settings. Equivalent to switching away from and back to a tab that is not retained.
     * A parked page is left blank: it boots once shown.
     */
    reload(): void {
        if (this.bootOnShow) return;
        this.bootstrap();
    }

    /** Blanks the hidden page until its tab is shown; `false` while the panel is visible. */
    park(): boolean {
        if (this.panel.visible || this.disposed) return false;
        if (this.bootOnShow) return true;
        const bootOnShow = this.panel.onDidChangeViewState(() => {
            if (!this.panel.visible || this.bootOnShow !== bootOnShow) return;
            bootOnShow.dispose();
            this.bootOnShow = undefined;
            this.bootstrap();
        });
        this.bootOnShow = bootOnShow;
        parkWebview(this.panel);
        this.parkListeners.forEach((listener) => listener());
        return true;
    }

    /** Loads only below the webview's `localResourceRoots`, which hold the plugin cache. */
    webviewUrlOf(path: string): string {
        return this.panel.webview.asWebviewUri(toUri(path)).toString();
    }

    /**
     * Theia can report a hidden tab's panel as active (a restored background tab
     * it made its active widget), so only a visible panel counts as active.
     */
    isActive(): boolean {
        return this.panel.active && this.panel.visible;
    }

    addSubscription(subscription: EditorSubscription): void {
        this.subscriptions.push(subscription);
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.bootOnShow?.dispose();
        this.parkListeners.clear();
        this.panel.dispose();
        this.subscriptions.forEach((s) => s.dispose());
        this.subscriptions.length = 0;
    }

    onDidReceiveMessage(callback: (message: Command) => void): EditorSubscription {
        return this.panel.webview.onDidReceiveMessage((message: Command) => callback(message));
    }

    onDidDispose(callback: () => void): EditorSubscription {
        return this.panel.onDidDispose(() => callback());
    }

    onDidChangeActive(callback: (active: boolean) => void): EditorSubscription {
        return this.panel.onDidChangeViewState(() => callback(this.isActive()));
    }

    /**
     * Wraps `workspace.onDidChangeTextDocument` — a *global* listener that fires
     * for every document, not just this session's. Callers filter by
     * {@link DocumentChangeEvent.documentUriString}; the narrow event shape
     * keeps that filtering host-agnostic.
     */
    onDidChangeDocument(callback: (event: DocumentChangeEvent) => void): EditorSubscription {
        return workspace.onDidChangeTextDocument((event) =>
            callback({
                hasContentChanges: () => event.contentChanges.length !== 0,
                documentUriString: () => event.document.uri.toString(),
                documentPath: () => canonicalPath(event.document.uri),
            }),
        );
    }

    onDidChangeSetting(callback: (event: SettingChange) => void): EditorSubscription {
        return onDidChangeModelerSetting(callback);
    }

    private bootstrap(): void {
        bootstrapWebview(this.panel, {
            viewType: this.viewType,
            initialPanelVisible: this.initialPanelVisible,
        });
    }

    /**
     * The gate is the file system's writability, not the `file:` scheme: a
     * document served by a custom, writable FileSystemProvider (a collaborative
     * `bpm-live:` model, `memfs:`, …) is as editable as one on disk, and VS Code
     * answers for every registered provider. `undefined` means no provider is
     * known for the scheme (e.g. `untitled:`) — refused, as before.
     */
    private assertWritableFileSystem(verb: string, adjective: string): void {
        const scheme = this.document.uri.scheme;
        if (scheme !== "file" && workspace.fs.isWritableFileSystem(scheme) !== true) {
            throw new Error(
                `Refusing to ${verb} a ${scheme}: document (${this.document.uri.toString()}). ` +
                    `Only documents on a writable file system are ${adjective}.`,
            );
        }
    }
}
