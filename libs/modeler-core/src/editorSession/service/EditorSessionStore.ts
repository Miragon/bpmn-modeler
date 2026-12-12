import { Command, LanguageQuery, Query } from "@miragon/bpmn-modeler-shared";

import { isHiddenEditorError } from "../../kernel/domain/errors";
import { LoggerPort } from "../../kernel/port/hostPorts";
import { StatusSlot } from "../../kernel/domain/statusView";
import { CommandTarget } from "../domain/CommandTarget";
import { sameDocumentText, writeBaseRevision } from "../domain/documentWrite";
import { DocumentChangeEvent, EditorSubscription, SettingChange } from "../domain/EditorSession";
import { OwedRender } from "../domain/owedRender";
import { RevisionTextHistory } from "../domain/revisionTextHistory";
import { StatusSlotOwnership, StatusSlotRelease } from "../domain/StatusSlotOwnership";
import { EditorHandle } from "../port/EditorHandle";

/** What became of a message: delivered, kept back from a hidden editor, or dropped by the host. */
export type PostOutcome = "sent" | "hidden" | "undelivered";

/** What became of a document render: posted, or owed to a page kept hidden until it is shown. */
export type RenderOutcome = PostOutcome | "owed";

/**
 * Pure, host-agnostic registry of open editor sessions plus active-editor
 * bookkeeping. Holds {@link EditorHandle}s (the port), never a `WebviewPanel`
 * or `TextDocument`, so services depend on it without pulling in `vscode`.
 *
 * The VS Code half lives in {@link VsCodeEditorHandle}. The subscription methods
 * are thin delegations to the active or addressed handle, with `vscode`-free
 * signatures.
 */
export class EditorSessionStore {
    /**
     * Keyed by the stringified document URI (`handle.documentUriString()`):
     * scheme must be part of the key because VS Code opens diff editors as two
     * independent `resolveCustomTextEditor` calls (a `git:` URI and a `file:`
     * URI sharing the same fs path). Keying by path alone would let the second
     * registration clobber the first.
     */
    private readonly editors: Map<string, EditorHandle> = new Map();

    /** Keeps ordering-sensitive work scoped to the editor session that caused it. */
    private readonly editorQueues: Map<EditorHandle, Promise<void>> = new Map();
    private readonly latestDocumentSync: Map<EditorHandle, string> = new Map();
    private readonly hostDocumentRevisions: Map<EditorHandle, number> = new Map();
    private readonly revisionTexts: Map<EditorHandle, RevisionTextHistory> = new Map();
    private readonly owedRenders: Map<EditorHandle, OwedRender> = new Map();

    private readonly commandTarget = new CommandTarget();
    private readonly statusSlots = new StatusSlotOwnership();

    private readonly activeEditorListeners: Set<(id: string) => void> = new Set();

    /**
     * @param onOpenCountChanged Invoked with the open-editor count whenever it
     *   changes. The VS Code host wires this to the `setContext` key that
     *   keybinding/menu `when` clauses read — injected so this class names no
     *   `vscode` API.
     */
    constructor(private readonly onOpenCountChanged: (count: number) => void) {}

    /**
     * Registers an already-constructed session; {@link CommandTarget.open}
     * decides whether it takes the command target. Webview bootstrap happens
     * separately in {@link VsCodeEditorHandle.create}.
     */
    register(handle: EditorHandle): void {
        const replaced = this.editors.get(handle.id);
        // Registered first, so retiring the replaced session finds it no longer
        // current and leaves the open count and the command target alone.
        this.editors.set(handle.id, handle);
        if (replaced && replaced !== handle) {
            this.forgetSessionState(replaced);
            // Retire the exact old session before the replacement's participants
            // register URI-keyed services and subscriptions.
            replaced.dispose();
        }
        if (!this.hostDocumentRevisions.has(handle)) this.hostDocumentRevisions.set(handle, 0);
        if (!this.revisionTexts.has(handle))
            this.revisionTexts.set(handle, new RevisionTextHistory());
        if (!this.owedRenders.has(handle)) this.owedRenders.set(handle, new OwedRender());
        this.announceActiveEditor(this.commandTarget.open(handle.id, handle.isActive()));
        this.onOpenCountChanged(this.editors.size);
    }

    setActiveEditor(id: string): void {
        this.announceActiveEditor(this.commandTarget.focus(id));
    }

    /**
     * Used to re-push element templates to all open editors after a marketplace
     * refresh. Posting a BPMN-only query to a DMN webview is a harmless no-op.
     */
    getEditorIds(): string[] {
        return Array.from(this.editors.keys());
    }

    /** Whether an editor with this id is currently registered (not yet disposed). */
    hasEditor(editorId: string): boolean {
        return this.editors.has(editorId);
    }

    /** Captures the identity of the currently registered editor session. */
    captureEditorSession(editorId: string): object | undefined {
        return this.editors.get(editorId);
    }

    /** Guards async work against a close-and-reopen of the same document URI. */
    isCurrentEditorSession(editorId: string, session: object): boolean {
        return this.editors.get(editorId) === session;
    }

    /**
     * Claims a status slot every editor of this store shares for one exact
     * session while it holds focus; a background, closed or replaced session
     * claims nothing. A caller shows the slot's item only after a claim.
     */
    claimStatusSlot(slot: StatusSlot, editorId: string, session: object): boolean {
        const handle = this.editors.get(editorId);
        if (handle !== session || !handle.isActive()) return false;
        this.statusSlots.claim(slot, session);
        return true;
    }

    /** `hide` only while this exact session still owns the slot, so its item is the one shown. */
    releaseStatusSlot(slot: StatusSlot, session: object): StatusSlotRelease {
        return this.statusSlots.release(slot, session);
    }

    /** Advances the causation revision for a genuine host-side document update. */
    markHostDocumentUpdated(editorId: string): number {
        const handle = this.requireHandle(editorId);
        const revision = (this.hostDocumentRevisions.get(handle) ?? 0) + 1;
        this.hostDocumentRevisions.set(handle, revision);
        return revision;
    }

    currentHostDocumentRevision(editorId: string): number {
        const handle = this.requireHandle(editorId);
        return this.hostDocumentRevisions.get(handle) ?? 0;
    }

    /** Seeds or advances a host-owned revision when a session is restored. */
    setHostDocumentRevision(editorId: string, revision: number): boolean {
        const handle = this.requireHandle(editorId);
        const current = this.hostDocumentRevisions.get(handle) ?? 0;
        if (revision < current) return false;
        this.hostDocumentRevisions.set(handle, revision);
        return true;
    }

    /** Rejects webview writes based on an older host snapshot. */
    isHostDocumentRevisionCurrent(editorId: string, revision?: number): boolean {
        const current = this.currentHostDocumentRevision(editorId);
        return writeBaseRevision(revision) === current;
    }

    /** Records the newest full-document sync attempted by one exact session. */
    recordDocumentSync(editorId: string, session: object, content: string): void {
        const handle = this.editors.get(editorId);
        if (handle !== session) return;
        if (sameDocumentText(handle.getContent(), content)) {
            this.latestDocumentSync.delete(handle);
        } else {
            this.latestDocumentSync.set(handle, content);
        }
    }

    /** Whether the host document contains the latest normal sync from this session. */
    isLatestDocumentSyncApplied(editorId: string, session: object): boolean {
        const handle = this.editors.get(editorId);
        if (handle !== session) return false;
        const expected = this.latestDocumentSync.get(handle);
        return expected === undefined || sameDocumentText(handle.getContent(), expected);
    }

    /** Remembers `text` as the last the document of this exact session held at `revision`. */
    recordRevisionText(editorId: string, session: object, revision: number, text: string): void {
        this.revisionTextsOf(editorId, session)?.record(revision, text);
    }

    /** A write the page did not produce changed the document at `revision`: no text there is a base. */
    closeRevisionText(editorId: string, session: object, revision: number): void {
        this.revisionTextsOf(editorId, session)?.close(revision);
    }

    /**
     * The last text this exact session's document held at `revision`, the base
     * of a page edit made at it; `undefined` once forgotten or closed.
     */
    textAtRevision(editorId: string, session: object, revision: number): string | undefined {
        return this.revisionTextsOf(editorId, session)?.textAt(revision);
    }

    /** EOL-insensitive content verification scoped to an exact editor session. */
    documentMatches(editorId: string, session: object, content: string): boolean {
        const handle = this.editors.get(editorId);
        return handle === session && sameDocumentText(handle.getContent(), content);
    }

    /** The editor a command acts on; see {@link CommandTarget}. */
    getActiveEditorId(): string {
        const editorId = this.commandTarget.editorId;
        if (!editorId) {
            throw new Error("No active editor.");
        }
        return editorId;
    }

    /** Focus is the handle's `isActive()`; the active-editor pointer is the command target. */
    isFocused(editorId: string): boolean {
        return this.editors.get(editorId)?.isActive() ?? false;
    }

    getFocusedEditorId(): string | undefined {
        return [...this.editors.values()].find((handle) => handle.isActive())?.id;
    }

    onDidChangeActiveEditor(listener: (id: string) => void): EditorSubscription {
        this.activeEditorListeners.add(listener);
        return { dispose: () => this.activeEditorListeners.delete(listener) };
    }

    /**
     * Only `file:`-scheme editors are returned — callers expect a session they
     * can write to, never the readonly `git:` counterpart that may be open
     * alongside it in a diff view.
     */
    findEditorIdByPath(filePath: string): string | undefined {
        for (const handle of this.editors.values()) {
            if (handle.documentScheme() === "file" && handle.documentPath() === filePath) {
                return handle.id;
            }
        }
        return undefined;
    }

    addToDisposals(editorId: string, disposable: EditorSubscription): void {
        this.requireHandle(editorId).addSubscription(disposable);
    }

    /**
     * Wires session-teardown cleanup: store bookkeeping runs first, then the
     * caller's `onDispose`. Kept as a single dispose handler (rather than two
     * listeners) to preserve the former ordering and avoid disposing a handler
     * mid-emission.
     */
    subscribeToDisposeEvent(editorId: string, onDispose?: () => void): void {
        const handle = this.requireHandle(editorId);
        let handled = false;
        handle.onDidDispose(() => {
            if (handled) return;
            handled = true;
            if (!this.disposeEditor(editorId, handle)) handle.dispose();
            onDispose?.();
        });
    }

    /**
     * `editorId` is captured at subscription time so the callback always
     * receives the id of the editor that owns this webview — not whatever
     * editor happens to be active when the message arrives.
     */
    subscribeToMessageEvent(
        editorId: string,
        callback: (message: Command, editorId: string) => void | Promise<void>,
    ): void {
        const handle = this.requireHandle(editorId);
        handle.addSubscription(
            handle.onDidReceiveMessage((message) => {
                if (this.editors.get(editorId) !== handle) return;
                void callback(message, editorId);
            }),
        );
    }

    /**
     * Runs work after earlier tasks for this editor and keeps later tasks behind it.
     * The returned promise preserves the task result while the internal queue
     * absorbs failures so one rejected task cannot block every later message.
     */
    runInEditorQueue<T>(editorId: string, task: () => T | Promise<T>): Promise<T | undefined> {
        const handle = this.requireHandle(editorId);
        const previous = this.editorQueues.get(handle);
        const run = (): T | Promise<T> | undefined => {
            if (this.editors.get(editorId) !== handle) return undefined;
            return task();
        };
        let result: Promise<T | undefined>;
        if (previous) {
            result = previous.then(run);
        } else {
            try {
                result = Promise.resolve(run());
            } catch (error) {
                result = Promise.reject(error);
            }
        }

        const settled = result.then(
            () => undefined,
            () => undefined,
        );
        this.editorQueues.set(handle, settled);
        void settled.then(() => {
            if (this.editorQueues.get(handle) === settled) {
                this.editorQueues.delete(handle);
            }
        });
        return result;
    }

    /** Waits for the work currently queued for this editor. */
    waitForEditorQueue(editorId: string): Promise<void> {
        const handle = this.editors.get(editorId);
        return (handle && this.editorQueues.get(handle)) ?? Promise.resolve();
    }

    /**
     * Returns a free-standing subscription (not added to any session's bag)
     * because SVG response handlers must outlive a single request/response
     * exchange without being tied to editor lifecycle.
     */
    subscribeToActiveEditorMessage(callback: (message: Command) => void): EditorSubscription {
        return this.requireHandle(this.getActiveEditorId()).onDidReceiveMessage(callback);
    }

    subscribeToDocumentChangeEvent(
        editorId: string,
        callback: (event: DocumentChangeEvent) => void,
    ): void {
        const handle = this.requireHandle(editorId);
        handle.addSubscription(
            handle.onDidChangeDocument((event) => {
                if (this.editors.get(editorId) === handle) callback(event);
            }),
        );
    }

    subscribeToSettingChangeEvent(
        editorId: string,
        callback: (event: SettingChange, editorId: string) => void,
    ): void {
        const handle = this.requireHandle(editorId);
        handle.addSubscription(
            handle.onDidChangeSetting((event) => {
                if (this.editors.get(editorId) === handle) callback(event, editorId);
            }),
        );
    }

    subscribeToFocusChangeEvent(editorId: string, callback: (focused: boolean) => void): void {
        const handle = this.requireHandle(editorId);
        handle.addSubscription(
            handle.onDidChangeActive((active) => {
                if (this.editors.get(editorId) === handle) callback(active);
            }),
        );
    }

    /** Fires when the page is shown again after a document render was kept from it while hidden. */
    subscribeToOwedRenderEvent(editorId: string, callback: () => void): void {
        const handle = this.requireHandle(editorId);
        const subscription = handle.onDidChangePageVisibility?.((page) => {
            if (this.editors.get(editorId) !== handle) return;
            if (this.owedRenders.get(handle)?.pageChanged(page)) callback();
        });
        if (subscription) handle.addSubscription(subscription);
    }

    subscribeToTabChangeEvent(editorId: string): void {
        const handle = this.requireHandle(editorId);
        handle.onDidChangeActive((active) => {
            if (this.editors.get(editorId) !== handle) return;
            const newTarget = active
                ? this.commandTarget.focus(editorId)
                : this.commandTarget.blur(editorId);
            this.announceActiveEditor(newTarget);
        });
    }

    /**
     * @throws If the editor's page is torn down while hidden, or if the post
     *   fails — both surfaced by the underlying handle.
     */
    postMessage(editorId: string, message: Command | Query): Promise<boolean> {
        return this.requireHandle(editorId).postMessage(message);
    }

    /**
     * Posts something a webview asks for again once it is shown: a page torn
     * down while hidden is no failure, it restarts and catches up by itself.
     * A page kept alive while hidden takes the post.
     *
     * @throws If the post fails for any other reason.
     */
    async postUnlessHidden(editorId: string, message: Command | Query): Promise<PostOutcome> {
        try {
            return (await this.postMessage(editorId, message)) ? "sent" : "undelivered";
        } catch (error) {
            if (isHiddenEditorError(error)) {
                return "hidden";
            }
            throw error;
        }
    }

    /**
     * Posts the document's render, or owes it to a page kept hidden: the store
     * reports {@link subscribeToOwedRenderEvent} once the page is shown, and the
     * caller renders the newest text then.
     *
     * @throws If the post fails for any other reason than a hidden page.
     */
    async postDocumentRender(editorId: string, message: Command | Query): Promise<RenderOutcome> {
        const handle = this.requireHandle(editorId);
        const page = handle.pageVisibility?.() ?? "shown";
        if (this.owedRenders.get(handle)?.render(page) === "owe") return "owed";
        return this.postUnlessHidden(editorId, message);
    }

    /**
     * Tells the editor the language now chosen. It has no caller to answer to,
     * so a failure ends in the log.
     */
    pushLanguage(editorId: string, locale: string, logger: LoggerPort): void {
        this.postUnlessHidden(editorId, new LanguageQuery(locale)).catch((error: unknown) => {
            logger.logError(error instanceof Error ? error : new Error(String(error)));
        });
    }

    /**
     * Restarts the addressed editor's webview so it re-requests document,
     * element templates, and settings — the workaround for hosts/setups where
     * the element-template file watcher never fires (WSL + symlinked workspace).
     *
     * @throws If the host's handle does not support in-place reload.
     */
    reload(editorId: string): void {
        const handle = this.requireHandle(editorId);
        if (!handle.reload) {
            throw new Error("This host does not support reloading the editor.");
        }
        handle.reload();
    }

    requireHandle(editorId: string): EditorHandle {
        const handle = this.editors.get(editorId);
        if (!handle) {
            throw new Error(`No editor found for id: ${editorId}`);
        }
        return handle;
    }

    /** Removes only the exact session supplied, leaving a same-id replacement intact. */
    unregister(editorId: string, session: object): boolean {
        const handle = this.editors.get(editorId);
        if (handle !== session) return false;
        return this.disposeEditor(editorId, handle);
    }

    dispose(): void {
        this.activeEditorListeners.clear();
        this.editorQueues.clear();
        this.latestDocumentSync.clear();
        this.hostDocumentRevisions.clear();
        this.revisionTexts.clear();
        this.owedRenders.clear();
    }

    private disposeEditor(editorId: string, expected?: EditorHandle): boolean {
        const handle = this.editors.get(editorId);
        if (!handle || (expected && handle !== expected)) return false;
        handle.dispose();
        this.editors.delete(editorId);
        this.forgetSessionState(handle);

        this.onOpenCountChanged(this.editors.size);

        this.announceActiveEditor(this.commandTarget.close(editorId, [...this.editors.keys()]));
        return true;
    }

    private forgetSessionState(handle: EditorHandle): void {
        this.editorQueues.delete(handle);
        this.latestDocumentSync.delete(handle);
        this.hostDocumentRevisions.delete(handle);
        this.revisionTexts.delete(handle);
        this.owedRenders.delete(handle);
    }

    // Never creates a history: a late record after dispose() would keep one that nothing frees.
    private revisionTextsOf(editorId: string, session: object): RevisionTextHistory | undefined {
        const handle = this.editors.get(editorId);
        return handle === session ? this.revisionTexts.get(handle) : undefined;
    }

    private announceActiveEditor(editorId: string | undefined): void {
        if (editorId === undefined) return;
        this.activeEditorListeners.forEach((listener) => listener(editorId));
    }
}
