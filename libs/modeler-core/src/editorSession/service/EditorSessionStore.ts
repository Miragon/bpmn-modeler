import { Command, LanguageQuery, Query } from "@miragon/bpmn-modeler-shared";

import { isUnloadedPageError } from "../../kernel/domain/errors";
import { isShown, takesCommands } from "../../kernel/domain/pageVisibility";
import { PageVisibilityReport } from "../../kernel/port/pageVisibilityReport";
import { LoggerPort } from "../../kernel/port/hostPorts";
import { StatusSlot } from "../../kernel/domain/statusView";
import { CommandReach, commandReach } from "../domain/commandReach";
import { CommandTarget } from "../domain/CommandTarget";
import {
    DocumentSyncOutcome,
    documentHoldsSync,
    sameDocumentText,
    writeBaseRevision,
} from "../domain/documentWrite";
import { DocumentChangeEvent, EditorSubscription, SettingChange } from "../domain/EditorSession";
import { OwedPost, OwedPosts } from "../domain/owedPosts";
import { PageImports } from "../domain/pageImports";
import { OwnMerge, OwnMergedEdits } from "../domain/ownMergedEdits";
import { PageEdit, PageEditAt, PageSyncBase } from "../domain/pageSyncBase";
import { StatusSlotOwnership, StatusSlotRelease } from "../domain/StatusSlotOwnership";
import { EditorHandle } from "../port/EditorHandle";

/** What became of a message: delivered, kept back from a page torn down while hidden, or dropped by the host. */
export type PostOutcome = "sent" | "unloaded" | "undelivered";

/** What became of a document render: posted as a message is, or nothing posted since the page is to be parked. */
export type RenderOutcome = PostOutcome | "parked";

/** The render's revision, whether it may park the page instead, and whether its text was posted before. */
export interface DocumentRenderPost {
    readonly revision?: number;
    readonly parks?: boolean;
    readonly repeats?: boolean;
}

/** A park that flushes the page's edits; it settles once the park blanked or kept the page. */
class ParkRun {
    /** A command acts on a shown page, and may have edited it after it answered the flush. */
    private shown = false;
    private settle = (): void => undefined;
    readonly settled = new Promise<void>((resolve) => (this.settle = resolve));
    private readonly watch: EditorSubscription | undefined;

    constructor(page: PageVisibilityReport | undefined) {
        this.watch = page?.onDidChange((visibility) => {
            if (takesCommands(visibility)) this.shown = true;
        });
    }

    get blanksPage(): boolean {
        return !this.shown;
    }

    end(): void {
        this.watch?.dispose();
        this.settle();
    }
}

/** Wakes what waits for the page to change: an import, a boot, a reload, a park or the session's end. */
class PageWake {
    private wake = (): void => undefined;
    private next = this.renew();

    get woken(): Promise<void> {
        return this.next;
    }

    notify(): void {
        const wake = this.wake;
        this.next = this.renew();
        wake();
    }

    private renew(): Promise<void> {
        return new Promise<void>((resolve) => (this.wake = resolve));
    }
}

/** What the store keeps for one exact session; it is created on register and dropped as one. */
interface SessionState {
    /** Keeps ordering-sensitive work scoped to the editor session that caused it. */
    queue?: Promise<void>;
    latestDocumentSync?: string;
    hostDocumentRevision: number;
    readonly pageSyncBase: PageSyncBase;
    readonly ownMergedEdits: OwnMergedEdits;
    readonly owedPosts: OwedPosts;
    /** Pays a post kept from the page while hidden, once it is shown. */
    readonly payers: Map<OwedPost, () => void>;
    /** The page restarts, or was parked, and drops what it is posted until the new page asks for its document. */
    reloading?: boolean;
    /** A park flushes the page's edits: the page takes posts until the host blanks it, but no render or edit. */
    park?: ParkRun;
    imports: PageImports;
    readonly pageWake: PageWake;
    /** How often a page asked for its document; an edit that waited for another page is not posted to this one. */
    boots: number;
    /** The revision the newest page edit the document holds left it at. */
    pageEditsFrom?: number;
    /** The page's last sync the core was done with, whatever became of it. */
    settledSync: string | null;
}

function newSessionState(): SessionState {
    return {
        hostDocumentRevision: 0,
        pageSyncBase: new PageSyncBase(),
        ownMergedEdits: new OwnMergedEdits(),
        owedPosts: new OwedPosts(),
        payers: new Map(),
        imports: PageImports.none(),
        pageWake: new PageWake(),
        boots: 0,
        settledSync: null,
    };
}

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

    private readonly sessions: Map<EditorHandle, SessionState> = new Map();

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
            this.forgetSession(replaced);
            // Retire the exact old session before the replacement's participants
            // register URI-keyed services and subscriptions.
            replaced.dispose();
        }
        if (!this.sessions.has(handle)) this.sessions.set(handle, newSessionState());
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
        const state = this.sessions.get(this.requireHandle(editorId));
        const revision = (state?.hostDocumentRevision ?? 0) + 1;
        if (state) state.hostDocumentRevision = revision;
        return revision;
    }

    currentHostDocumentRevision(editorId: string): number {
        return this.sessions.get(this.requireHandle(editorId))?.hostDocumentRevision ?? 0;
    }

    /** Seeds or advances a host-owned revision when a session is restored. */
    setHostDocumentRevision(editorId: string, revision: number): boolean {
        const state = this.sessions.get(this.requireHandle(editorId));
        if (revision < (state?.hostDocumentRevision ?? 0)) return false;
        if (state) state.hostDocumentRevision = revision;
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
        const state = this.sessions.get(handle);
        if (!state) return;
        state.latestDocumentSync = sameDocumentText(handle.getContent(), content)
            ? undefined
            : content;
    }

    /** Whether the host document contains the latest normal sync from this session. */
    isLatestDocumentSyncApplied(editorId: string, session: object): boolean {
        const handle = this.editors.get(editorId);
        if (handle !== session) return false;
        const expected = this.sessions.get(handle)?.latestDocumentSync;
        return expected === undefined || sameDocumentText(handle.getContent(), expected);
    }

    /** The text the page of this exact session made `edit` on; `undefined` when it is not known. */
    pageEditBase(editorId: string, session: object, edit: PageEditAt): string | undefined {
        return this.pageSyncBaseOf(editorId, session)?.baseOf(edit);
    }

    /** The core processed a page edit of this exact session, and `outcome` became of it. */
    recordPageEdit(
        editorId: string,
        session: object,
        edit: PageEdit,
        outcome: DocumentSyncOutcome,
    ): void {
        const state = this.stateOf(editorId, session);
        if (!state) return;
        state.pageSyncBase.processed(edit, outcome);
        state.settledSync = edit.syncId ?? state.settledSync;
        state.imports = state.imports.synced(outcome, state.hostDocumentRevision);
        if (documentHoldsSync(outcome)) state.pageEditsFrom = state.hostDocumentRevision;
    }

    /** The last sync of the editor's page the core was done with; `null` before one. */
    settledSync(editorId: string): string | null {
        return this.sessions.get(this.requireHandle(editorId))?.settledSync ?? null;
    }

    /** The core wrote a page edit of this exact session merged into the document. */
    recordOwnMerge(editorId: string, session: object, merge: OwnMerge): void {
        this.stateOf(editorId, session)?.ownMergedEdits.merged(merge);
    }

    /** The document's text after this session's own merged edits, for a page edit made at `revision` on `base`. */
    ownMergedText(
        editorId: string,
        session: object,
        revision: number,
        base: string,
    ): string | undefined {
        return this.stateOf(editorId, session)?.ownMergedEdits.ownTextOn(revision, base);
    }

    /** The revision the newest page edit the document holds left it at; `undefined` before one. */
    pageEditsFrom(editorId: string): number | undefined {
        const handle = this.editors.get(editorId);
        return handle && this.sessions.get(handle)?.pageEditsFrom;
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

    /** Whether a command that reads or changes a page acts on the command target now. */
    reachCommandTarget(): CommandReach {
        const editorId = this.commandTarget.editorId;
        const page =
            editorId === undefined ? undefined : this.editors.get(editorId)?.pageVisibility;
        return commandReach(editorId, page?.current());
    }

    /** Focus is the handle's `isActive()`; the active-editor pointer is the command target. */
    isFocused(editorId: string): boolean {
        return this.editors.get(editorId)?.isActive() ?? false;
    }

    /** Whether the editor's page is drawn. */
    isShown(editorId: string): boolean {
        const handle = this.editors.get(editorId);
        return handle !== undefined && isShown(handle.pageVisibility?.current());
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
        const state = this.sessions.get(handle);
        const previous = state?.queue;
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
        if (state) state.queue = settled;
        void settled.then(() => {
            if (state?.queue === settled) state.queue = undefined;
        });
        return result;
    }

    /** Waits for the work currently queued for this editor. */
    waitForEditorQueue(editorId: string): Promise<void> {
        const handle = this.editors.get(editorId);
        return (handle && this.sessions.get(handle)?.queue) ?? Promise.resolve();
    }

    /**
     * Returns a free-standing subscription (not added to any session's bag)
     * that the caller disposes once the reply it waits for has arrived.
     */
    subscribeToEditorMessage(
        editorId: string,
        callback: (message: Command) => void,
    ): EditorSubscription {
        return this.requireHandle(editorId).onDidReceiveMessage(callback);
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

    subscribeToShownChangeEvent(editorId: string, callback: (shown: boolean) => void): void {
        const handle = this.requireHandle(editorId);
        const subscription = handle.pageVisibility?.onDidChange((page) => {
            if (this.editors.get(editorId) === handle) callback(isShown(page));
        });
        if (subscription) handle.addSubscription(subscription);
    }

    /**
     * Fires when the page is shown again after a post of `kind` was kept from
     * it, or the document was sent to it marked hidden, while hidden. Until a
     * session subscribes for a kind, its page is posted that kind while kept
     * hidden as while shown, since nothing would pay it.
     */
    subscribeToOwedPostEvent(editorId: string, kind: OwedPost, callback: () => void): void {
        const handle = this.requireHandle(editorId);
        const state = this.sessions.get(handle);
        if (!state) return;
        if (state.payers.size === 0) this.followPageVisibility(handle, state);
        state.payers.set(kind, callback);
        state.owedPosts.paidOnShow(kind);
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
     * A page kept alive while hidden takes the post, also while a park flushes
     * it, since it lives until the host blanks it; a page that reloads or was
     * parked does not, until it asks for its document.
     *
     * @throws If the post fails for any other reason.
     */
    async postUnlessUnloaded(editorId: string, message: Command | Query): Promise<PostOutcome> {
        if (this.sessions.get(this.requireHandle(editorId))?.reloading) return "unloaded";
        try {
            return (await this.postMessage(editorId, message)) ? "sent" : "undelivered";
        } catch (error) {
            if (isUnloadedPageError(error)) {
                return "unloaded";
            }
            throw error;
        }
    }

    /**
     * Posts a message that edits the page's diagram as
     * {@link postUnlessUnloaded} does, to a page that takes edits, and answers
     * `unloaded` otherwise: the caller writes the edit into the document
     * itself, or asks the user to show the diagram. While a park flushes the
     * page, an edit it took would go with it once the host blanks it; a page
     * that has not imported the text the core left when it handled an edit,
     * or merged the page's sync into, would sync the edit over that text.
     * `waitsForPage` waits for the park to end and for a live page to import
     * that text, then posts to it; a page blanked, reloaded or closed
     * meanwhile answers `unloaded`.
     *
     * @throws If the post fails for any other reason.
     */
    async postEdit(
        editorId: string,
        message: Command | Query,
        { waitsForPage = false }: { waitsForPage?: boolean } = {},
    ): Promise<PostOutcome> {
        const handle = this.requireHandle(editorId);
        const boots = this.sessions.get(handle)?.boots;
        for (;;) {
            const state = this.stateOf(editorId, handle);
            if (!state || state.boots !== boots || state.reloading) return "unloaded";
            if (!state.park && state.imports.takesEdits) {
                return this.postUnlessUnloaded(editorId, message);
            }
            if (!waitsForPage) return "unloaded";
            await (state.park?.settled ?? state.pageWake.woken);
        }
    }

    /**
     * Posts the document's render, marked hidden for a page kept hidden, which
     * imports it at the hidden cadence: the store reports
     * {@link subscribeToOwedPostEvent} once the page is shown, and the caller
     * renders the newest text unmarked then. A render that `parks` posts
     * nothing to a heavy page kept hidden that imported all it was sent, nor
     * while a park runs, and answers `parked`: the caller parks the page.
     *
     * @throws If the post fails for any other reason than a page torn down while hidden.
     */
    async postDocumentRender(
        editorId: string,
        render: (delivery: { hidden: boolean }) => Command | Query,
        { revision, parks = false, repeats }: DocumentRenderPost = {},
    ): Promise<RenderOutcome> {
        const handle = this.requireHandle(editorId);
        const state = this.sessions.get(handle);
        if (state?.park) return "parked";
        const delivery = state?.owedPosts.postDocument(
            handle.pageVisibility?.current(),
            {
                hostParks: parks && handle.park !== undefined,
                heavy: state.imports.heavy,
                caughtUp: state.imports.caughtUp,
            },
            { repeats },
        );
        if (delivery === "park") return "parked";
        const outcome = await this.postUnlessUnloaded(
            editorId,
            render({ hidden: delivery === "hidden" }),
        );
        if (outcome === "sent" && revision !== undefined && state) {
            state.imports = state.imports.posted(revision);
        }
        return outcome;
    }

    /**
     * Whether the page is kept hidden and was sent its document marked hidden,
     * so it may still show an older text than the document's, or shows none
     * since it is parked or restarts.
     */
    owesDocument(editorId: string): boolean {
        const handle = this.editors.get(editorId);
        const state = handle && this.sessions.get(handle);
        if (!state) return false;
        return (
            state.reloading === true ||
            state.park !== undefined ||
            state.owedPosts.isOwed("document")
        );
    }

    /**
     * Tells the editor the language now chosen, or owes it to a page kept
     * hidden, which re-imports to draw it. It has no caller to answer to, so a
     * failure ends in the log.
     */
    pushLanguage(editorId: string, locale: string, logger: LoggerPort): void {
        if (this.owesLanguage(this.requireHandle(editorId))) return;
        this.postUnlessUnloaded(editorId, new LanguageQuery(locale)).catch((error: unknown) => {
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
        const state = this.sessions.get(handle);
        if (state && !handle.reloadsAfterFlush) state.reloading = true;
        state?.pageWake.notify();
    }

    /**
     * A park of this exact session starts: no document render or
     * {@link postEdit} reaches the page from here on. `false`, and nothing
     * starts, while another park of it runs.
     */
    beginPark(editorId: string, session: object): boolean {
        const state = this.stateOf(editorId, session);
        if (!state || state.park) return false;
        state.park = new ParkRun(this.editors.get(editorId)?.pageVisibility);
        state.pageWake.notify();
        return true;
    }

    /**
     * Has the host blank the page of this exact session, which then takes no
     * posts until the booted page asks for its document. `false`, and renders
     * and edits reach the page again, when the host kept it since its tab is
     * shown, or the page was shown while the park flushed it.
     */
    completePark(editorId: string, session: object): boolean {
        const handle = this.editors.get(editorId);
        const state = handle === session ? this.sessions.get(handle) : undefined;
        if (!handle || !state?.park) return false;
        const parked = state.park.blanksPage && (handle.park?.() ?? false);
        if (parked) state.reloading = true;
        this.endPark(state);
        return parked;
    }

    /** The park of this exact session is given up: renders and edits reach the page again. */
    abortPark(editorId: string, session: object): void {
        const state = this.stateOf(editorId, session);
        if (state) this.endPark(state);
    }

    /** The editor's page reported importing `documentRevision` in `importMs`, or patching its canvas to it. */
    pageImported(
        editorId: string,
        documentRevision: number,
        importMs: number,
        patched = false,
    ): void {
        const handle = this.editors.get(editorId);
        const state = handle && this.sessions.get(handle);
        if (!state) return;
        state.imports = state.imports.imported(documentRevision, importMs, patched);
        state.pageWake.notify();
    }

    /** The core handled an edit its page did not take, and left the document at its current revision. */
    coreHandledEdit(editorId: string, session: object): void {
        const state = this.stateOf(editorId, session);
        if (state) state.imports = state.imports.coreHandled(state.hostDocumentRevision);
    }

    /** The editor's page booted: a page that reloaded or was parked takes posts again. */
    pageAskedForDocument(editorId: string): void {
        const handle = this.editors.get(editorId);
        const state = handle && this.sessions.get(handle);
        if (!state) return;
        state.reloading = false;
        state.imports = state.imports.booted();
        state.boots++;
        state.pageWake.notify();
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
        this.sessions.forEach((state) => this.endPark(state));
        this.sessions.clear();
    }

    private disposeEditor(editorId: string, expected?: EditorHandle): boolean {
        const handle = this.editors.get(editorId);
        if (!handle || (expected && handle !== expected)) return false;
        handle.dispose();
        this.editors.delete(editorId);
        this.forgetSession(handle);

        this.onOpenCountChanged(this.editors.size);

        this.announceActiveEditor(this.commandTarget.close(editorId, [...this.editors.keys()]));
        return true;
    }

    private followPageVisibility(handle: EditorHandle, state: SessionState): void {
        const subscription = handle.pageVisibility?.onDidChange((page) => {
            if (this.sessions.get(handle) !== state) return;
            for (const kind of state.owedPosts.pageChanged(page)) state.payers.get(kind)?.();
        });
        if (subscription) handle.addSubscription(subscription);
    }

    private owesLanguage(handle: EditorHandle): boolean {
        const page = handle.pageVisibility?.current();
        return this.sessions.get(handle)?.owedPosts.post("language", page) === "owe";
    }

    // Wakes an edit waiting for the session's park or page; it posts nowhere then.
    private forgetSession(handle: EditorHandle): void {
        const state = this.sessions.get(handle);
        if (state) this.endPark(state);
        this.sessions.delete(handle);
    }

    private endPark(state: SessionState): void {
        state.park?.end();
        state.park = undefined;
        state.pageWake.notify();
    }

    private stateOf(editorId: string, session: object): SessionState | undefined {
        const handle = this.editors.get(editorId);
        return handle === session ? this.sessions.get(handle) : undefined;
    }

    // Never creates one: a late record after dispose() would keep a text that nothing frees.
    private pageSyncBaseOf(editorId: string, session: object): PageSyncBase | undefined {
        const handle = this.editors.get(editorId);
        return handle === session ? this.sessions.get(handle)?.pageSyncBase : undefined;
    }

    private announceActiveEditor(editorId: string | undefined): void {
        if (editorId === undefined) return;
        this.activeEditorListeners.forEach((listener) => listener(editorId));
    }
}
