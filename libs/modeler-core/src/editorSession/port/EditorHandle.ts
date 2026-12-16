/**
 * Host-agnostic contract for a single open editor session.
 *
 * `EditorSessionStore` is a pure registry of these handles; everything that
 * actually touches a `WebviewPanel` or `TextDocument` lives behind this port in
 * an outbound adapter (`VsCodeEditorHandle`). That is what lets the store
 * — and the services that depend on it — stay free of `vscode`, mirroring the
 * `DiffSession`/`DiffPaneHandle` seam of the diff feature.
 */

import { Command, Query } from "@miragon/bpmn-modeler-shared";

import { DocumentWriteOutcome } from "../domain/documentWrite";
import { DocumentChangeEvent, EditorSubscription, SettingChange } from "../domain/EditorSession";
import { PageVisibilityReport } from "../../kernel/port/pageVisibilityReport";

/**
 * One open editor session: document access, webview messaging, and the
 * per-session lifecycle subscriptions. Implemented by `VsCodeEditorHandle`,
 * which wraps a `WebviewPanel` + `TextDocument`.
 */
export interface EditorHandle {
    readonly id: string;

    /** `uri.toString()` — the canonical session key (scheme-qualified). */
    documentUriString(): string;
    /** `uri.path` — POSIX-style path the rest of the core speaks; `//server/…` on a share. */
    documentPath(): string;
    /** `uri.fsPath` — OS-native path (differs from `path` on Windows). */
    documentFsPath(): string;
    documentScheme(): string;

    getContent(): string;
    /**
     * @returns `unchanged` only when the document holds `content` afterwards
     * without an edit; `stale` when the host refused it because the document
     * moved past `expectedDocumentRevision`; `refused` for any other write the
     * host did not apply. A host that cannot tell why it refused answers
     * `refused`; the core reads that as `stale` when its revision moved during
     * the write.
     */
    writeContent(content: string, expectedDocumentRevision?: number): Promise<DocumentWriteOutcome>;
    /**
     * @returns `true` when the document is saved or had nothing to save; `false`
     * when the host could not save it.
     */
    save(): Promise<boolean>;

    postMessage(message: Command | Query): Promise<boolean>;

    /**
     * Whether the page is drawn, kept alive behind another tab, or torn down
     * until shown. Optional: a host that never hides or tears down its page
     * omits it, and its page counts as shown.
     */
    readonly pageVisibility?: PageVisibilityReport;

    /**
     * Reloads the webview UI, re-requesting document content, element
     * templates, plugins and settings from the host — the same startup
     * handshake a tab-switch-back triggers on a webview that is not retained. The
     * IntelliJ bridge reloads the whole page. Optional so a host that cannot
     * restart its webview omits it.
     */
    reload?(): void;

    /**
     * The old page takes posts until the host has flushed it and reloads it
     * itself, as the IntelliJ bridge's does. Absent, a reload drops what the
     * page is posted until the new page asks for its document.
     */
    readonly reloadsAfterFlush?: boolean;

    /**
     * Tears the page down while hidden, until its tab is shown again, when it
     * boots and asks for its document: its visibility reads `unloaded` till
     * then. `false` when the page is shown. Optional: a host that cannot blank
     * a page omits it, and its hidden page keeps importing.
     */
    park?(): boolean;

    /**
     * The URL under which this editor's webview loads the file at `path`, a
     * file below the host's plugin cache: a webview resource URI on VS Code,
     * a route of the loopback webview server on IntelliJ. Optional so a host
     * whose webview cannot load such files omits it, and its editors get no
     * plugins.
     */
    webviewUrlOf?(path: string): string;

    /** Whether this session's panel currently holds focus. */
    isActive(): boolean;

    /**
     * Adds a subscription to this session's bag so it is disposed together with
     * the session (used for watchers wired by controllers).
     */
    addSubscription(subscription: EditorSubscription): void;

    /** Disposes the panel and every subscription owned by this session. */
    dispose(): void;

    onDidReceiveMessage(callback: (message: Command) => void): EditorSubscription;
    onDidDispose(callback: () => void): EditorSubscription;
    /** Fires with the new state whenever the panel gains or loses focus. */
    onDidChangeActive(callback: (active: boolean) => void): EditorSubscription;
    onDidChangeDocument(callback: (event: DocumentChangeEvent) => void): EditorSubscription;
    onDidChangeSetting(callback: (event: SettingChange) => void): EditorSubscription;
}
