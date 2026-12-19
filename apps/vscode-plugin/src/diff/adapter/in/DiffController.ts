import {
    commands,
    ExtensionContext,
    TabInputCustom,
    TextDocument,
    TextDocumentChangeEvent,
    Uri,
    ViewColumn,
    WebviewPanel,
    window,
    workspace,
} from "vscode";

import { Command } from "@miragon/bpmn-modeler-shared";
import { diffOriginSupports } from "@miragon/bpmn-modeler-types";

import {
    DiffPaneHandle,
    DiffPaneHostExtensions,
    DiffSession,
    compareTabLabel,
    DiffFileExtension,
    diffTabAwaitsPaneOf,
    hasFileExtension,
    lastWorkspacePathSegment,
    MergeViewOpener,
    mergeViewEndedText,
    scmDiffTabLabel,
    scmSides,
    SettingChange,
    WebviewMessageRouter,
} from "@miragon/bpmn-modeler-core";
import { ModelerPreferences } from "../../../shared/port/ModelerPreferences";
import {
    isGitProvidedDocument,
    isMergeSideDocument,
    revisionOfDocument,
} from "../../domain/documentRevision";
import { mergeViewEndedPage } from "./mergeViewEndedPage";
import type { DiffPaneKeyboard } from "./MergeKeyboardController";
import { DiffPaneStore } from "@miragon/bpmn-modeler-core";
import { NotifierPort } from "@miragon/bpmn-modeler-core";

// Each keystroke changes the text; the panes import and diff once typing pauses.
const FILE_CHANGE_DEBOUNCE_MS = 150;

/** A diff pane whose webview loads its page on `bootstrap`, once its listeners are attached. */
export interface BootstrappableDiffPane extends DiffPaneHandle {
    bootstrap(): void;
}

export type DiffPaneFactory = (
    panel: WebviewPanel,
    document: TextDocument,
) => BootstrappableDiffPane;

/** What a {@link DiffController} needs to know about the format its panes compare. */
export interface DiffPaneFormat {
    readonly extension: DiffFileExtension;
    /** Routes the panes' commands, with what this host adds. */
    readonly createRouter: (
        extensions: DiffPaneHostExtensions,
    ) => WebviewMessageRouter<DiffPaneHandle>;
    /** Re-posts the locale to every ready pane. */
    readonly rebroadcastLanguage: () => void;
    /** Has the panes showing the document at `uri` follow its changed text. */
    readonly followFileChange: (uri: string) => Promise<void>;
}

/**
 * The URI of the custom editor in the active tab of the group at `viewColumn`:
 * the tab that shows a panel resolving there. The host lists that tab before it
 * resolves the panel, which nothing in its API promises.
 */
function editorTabUriAt(viewColumn: ViewColumn | undefined): string | undefined {
    const input = window.tabGroups.all.find((group) => group.viewColumn === viewColumn)?.activeTab
        ?.input;
    return input instanceof TabInputCustom ? input.uri.toString() : undefined;
}

/**
 * VS Code-facing surface for the diff panes of one file format (BPMN or DMN).
 *
 * Owns every interaction with `vscode`: deciding whether a resolving editor is
 * a diff pane, opening a `compare-files` diff (`vscode.diff`), bootstrapping a
 * resolved pane, pairing SCM panes, routing webview messages, and the
 * language-setting subscription. The session registry lives in
 * {@link DiffPaneStore} and the diff content logic in the core service the
 * format names (`BpmnDiffService`, `DmnDiffService`), both kept vscode-free.
 *
 * The domain is {@link DiffSession}: an explicit object with fixed `before` /
 * `after` URIs that any diff origin (SCM, `compare-files`) can register into.
 * Pane resolution is a session lookup rather than a scheme-based heuristic.
 */
export class DiffController {
    private readonly pendingFileChanges = new Map<string, ReturnType<typeof setTimeout>>();

    private readonly paneRouter: WebviewMessageRouter<DiffPaneHandle>;

    // A merge pane VS Code resolves again in the same panel keeps the pane it has.
    private readonly mergePanes = new WeakMap<WebviewPanel, BootstrappableDiffPane>();

    /**
     * @param store Session registry (lookups, pending SCM panes, TTL timers).
     * @param notifier Surfaces `vscode.diff` failures to the user.
     * @param format The file format the panes compare and the core service
     *   that drives their content.
     * @param merge Decides what a merge pane shows; absent for a format the
     *   merge view does not open.
     * @param keyboard Follows each pane's focus for the merge panes' keyboard
     *   commands; absent where the merge view does not open.
     */
    constructor(
        private readonly store: DiffPaneStore,
        private readonly notifier: NotifierPort,
        private readonly createPane: DiffPaneFactory,
        private readonly preferences: ModelerPreferences,
        private readonly format: DiffPaneFormat,
        private readonly merge?: Pick<MergeViewOpener, "attachPane">,
        private readonly keyboard?: DiffPaneKeyboard,
    ) {
        this.paneRouter = format.createRouter({
            swapSides: (pane) => this.swapCompareFilesSides(pane),
            paneLog: notifier,
        });
    }

    /** The file extension of the format this controller's panes compare. */
    get extension(): DiffFileExtension {
        return this.format.extension;
    }

    /** How this host routes each command its diff panes post. */
    get paneRoutes(): Pick<WebviewMessageRouter<DiffPaneHandle>, "routeOf"> {
        return this.paneRouter;
    }

    /**
     * Subscribes to language-setting changes so every open diff pane
     * re-renders its locale-dependent chrome, and to text changes so a pane
     * follows its document: an edit on disk, or a `git:` version that a
     * stage or a commit moved. The disposables land on
     * `context.subscriptions` for automatic release on extension deactivate.
     */
    register(context: ExtensionContext): void {
        context.subscriptions.push(
            this.preferences.onDidChangeSetting((change) => this.onSettingChanged(change)),
            workspace.onDidChangeTextDocument((event) => this.onTextChanged(event)),
            { dispose: () => this.dropPendingFileChanges() },
        );
    }

    /**
     * One-call `compare-files` diff-open: pre-registers the session, invokes
     * `vscode.diff`, and constructs the tab title.
     *
     * Session registration must happen before `vscode.diff` so that when VS
     * Code immediately resolves each pane through the
     * `CustomTextEditorProvider`, pane lookup via {@link DiffPaneStore.awaitingPaneFor}
     * succeeds synchronously — otherwise the panes would fall through to the
     * SCM label heuristic.
     *
     * Errors from `vscode.diff` are surfaced to the user here so both entry
     * points (`CompareController` and {@link swapCompareFilesSides}) share
     * the same failure UX.
     */
    async openCompareFilesDiff(leftUri: Uri, rightUri: Uri): Promise<void> {
        this.store.registerCompareFiles(leftUri.toString(), rightUri.toString());
        const title = compareTabLabel(
            lastWorkspacePathSegment(leftUri.path),
            lastWorkspacePathSegment(rightUri.path),
        );
        await this.openDiff(leftUri, rightUri, title);
    }

    /**
     * Opens two versions of a file, as a multi-file diff lists them, as an SCM
     * diff. The session is registered before `vscode.diff` with its sides
     * fixed, so a renamed file's panes meet, which share no path to pair on.
     */
    async openScmDiff(beforeUri: Uri, afterUri: Uri): Promise<void> {
        this.store.registerScm(beforeUri.toString(), afterUri.toString());
        const title = scmDiffTabLabel(
            { uri: beforeUri.toString(), revision: revisionOfDocument(beforeUri) },
            { uri: afterUri.toString(), revision: revisionOfDocument(afterUri) },
        );
        await this.openDiff(beforeUri, afterUri, title);
    }

    private async openDiff(leftUri: Uri, rightUri: Uri, title: string): Promise<void> {
        try {
            await commands.executeCommand("vscode.diff", leftUri, rightUri, title, {
                preview: false,
            });
        } catch (error) {
            this.notifier.logError(error as Error);
            this.notifier.showError(`Failed to open compare view: ${(error as Error).message}`);
        }
    }

    /**
     * Returns `true` when this URI should resolve as a (new) diff pane.
     *
     * Decision tree:
     *   1. A pre-registered `compare-files` or `merge` session waits for a
     *      pane on this URI → true.
     *   2. The document is one side of a merge view ({@link isMergeSideDocument})
     *      → true, always: {@link MergeViewOpener.attachPane} decides whether
     *      its view is live or ended.
     *   3. The document comes from a Git provider ({@link isGitProvidedDocument})
     *      → true: such a document is read-only and always belongs to a diff.
     *   4. A diff tab waits for the panel, which the core's
     *      {@link diffTabAwaitsPaneOf} decides: never when the tab that shows
     *      the panel, the active one of the group at `viewColumn`, is an
     *      editor of the file; otherwise from the tabs' labels and the diffs'
     *      panes → true. A file opened in a normal editor tab beside its diff
     *      stays an editable modeler, whether the diff shows it or two other
     *      versions of it.
     */
    shouldResolveAsDiff(uri: Uri, viewColumn?: ViewColumn): boolean {
        const needle = uri.toString();
        if (this.store.awaitingPaneFor(needle)) {
            return true;
        }
        if (this.merge && isMergeSideDocument(uri)) {
            return true;
        }
        if (isGitProvidedDocument(uri)) {
            return true;
        }
        return diffTabAwaitsPaneOf(needle, {
            editorTabUri: editorTabUriAt(viewColumn),
            labels: this.diffTabLabels(uri),
            paneUrisByDiff: this.store.paneUrisByDiff(),
        });
    }

    /**
     * Resolves `panel` as a diff pane when its document belongs to a diff, so
     * the editor opens no session for it. An arrow property, so it keeps `this`
     * when handed over as a callback.
     */
    readonly resolveWhenDiffPane = (document: TextDocument, panel: WebviewPanel): boolean => {
        if (!this.shouldResolveAsDiff(document.uri, panel.viewColumn)) {
            return false;
        }
        this.resolveDiffPane(panel, document);
        return true;
    };

    /**
     * Bootstraps a freshly-resolved diff pane.
     *
     * Resolution paths:
     *   - A merge side: {@link MergeViewOpener.attachPane} joins it to its live
     *     merge view, or the panel shows that the view ended; it never reaches
     *     SCM pairing.
     *   - Pre-registered `compare-files` session: looked up via the store,
     *     pane attaches immediately, TTL cancels.
     *   - First `scm` pane: stashed as pending, waits for partner.
     *   - Second `scm` pane: paired with the pending entry, session created.
     *
     * Nothing about a diff pane flows through `EditorSessionStore`, which keeps the
     * two "same URI" panels (viewer + editable modeler that a user may open
     * alongside the diff) from colliding.
     */
    resolveDiffPane(panel: WebviewPanel, document: TextDocument): void {
        if (this.merge && isMergeSideDocument(document.uri)) {
            this.resolveMergePane(this.merge, panel, document);
            return;
        }
        const handle = this.createPane(panel, document);
        this.listenTo(panel, handle);

        const session = this.store.awaitingPaneFor(handle.uri);
        if (session) {
            session.attachPane(handle);
            this.store.cancelTtl(session);
        } else {
            this.attachOrPendScmPane(handle, document.uri);
        }

        handle.bootstrap();
    }

    private resolveMergePane(
        merge: Pick<MergeViewOpener, "attachPane">,
        panel: WebviewPanel,
        document: TextDocument,
    ): void {
        const known = this.mergePanes.get(panel);
        const handle = known ?? this.createPane(panel, document);
        if (merge.attachPane(handle) === "ended") {
            panel.webview.html = mergeViewEndedPage(mergeViewEndedText());
            return;
        }
        if (known) {
            return;
        }
        this.mergePanes.set(panel, handle);
        this.listenTo(panel, handle);
        handle.bootstrap();
    }

    // Register listeners *before* we hand HTML to the webview: VS Code
    // drops webview-originated messages that arrive before the extension
    // has subscribed, and bootstrapping triggers an immediate
    // `GetBpmnFileCommand` as soon as the webview's scripts run.
    private listenTo(panel: WebviewPanel, handle: BootstrappableDiffPane): void {
        panel.webview.onDidReceiveMessage((message: Command) =>
            this.paneRouter.dispatch(message, handle).catch((error) => {
                // VS Code's emitter doesn't await this listener, so a rejected
                // handler would surface as an unhandled rejection — log instead.
                this.notifier.logError(error instanceof Error ? error : new Error(String(error)));
            }),
        );
        panel.onDidDispose(() => this.store.detach(handle));
        this.keyboard?.watch(panel, handle);
    }

    /**
     * The labels of the open diff tabs, for a file of this format.
     *
     * Label-based heuristic: when a file type has a `CustomTextEditorProvider`
     * registered as default, VS Code's diff tabs surface as `Tab` objects with
     * `input === undefined` — there is no `TabInputTextDiff` / `TabInputCustom`
     * variant to branch on.  The only structural signal left is the label,
     * which every diff annotates with a parenthetical (e.g.
     * `"my-bpmn.bpmn (Working Tree)"`, `"… (HEAD)"`, `"… (HEAD~1 ↔ HEAD)"`)
     * or the `↔` separator used by `vscode.diff(a, b)` when the two basenames
     * differ.
     */
    private diffTabLabels(uri: Uri): string[] {
        if (!hasFileExtension(uri.path, this.format.extension)) {
            return [];
        }
        return window.tabGroups.all
            .flatMap((group) => group.tabs)
            .filter((tab) => tab.input === undefined)
            .map((tab) => tab.label);
    }

    /**
     * Either pairs `handle` with a pending SCM pane that shares its path
     * (promoting both into a full {@link DiffSession}) or stashes `handle`
     * as the pending pane for later pairing. The core's `scmSides` assigns
     * the sides from the panes' revisions.
     */
    private attachOrPendScmPane(handle: DiffPaneHandle, documentUri: Uri): void {
        const key = this.scmPairingKey(documentUri);
        const pending = this.store.takePendingPartner(key, handle);

        if (!pending) {
            this.store.addPendingScm(key, handle);
            return;
        }

        const { before, after } = scmSides(pending, handle);
        const session = DiffSession.forScm(before, after);
        session.attachPane(before);
        session.attachPane(after);
        this.store.index(session);
    }

    /**
     * Pairing key for matching the two panes of an SCM diff. Both VS Code
     * (`git:foo.bpmn` ↔ `file:foo.bpmn`) and Theia (`gitfs:foo.bpmn` ↔
     * `file:foo.bpmn`) surface the two sides with different schemes but the
     * same workspace-relative `uri.path`, so the raw path is the pairing key.
     *
     * If a future host bakes ref metadata into the path (e.g.
     * `/foo.bpmn@HEAD`), normalize it here so the two paths still meet.
     */
    private scmPairingKey(uri: Uri): string {
        return uri.path;
    }

    /**
     * Closes the current diff tab and reopens it with the two URIs swapped.
     *
     * Only applies to `compare-files` sessions: the extension owns both URIs
     * and the tab title, so it can legitimately retire and recreate the diff.
     * SCM panes never emit `SwapCompareSidesCommand` — the button is hidden
     * there — but we still guard against misuse since message routing cannot
     * encode origin at the type level.
     *
     * Disposing the webview panels detaches both sides from the store, which
     * closes the old session.  The subsequent {@link openCompareFilesDiff} then registers a
     * fresh session with the reversed before/after assignment.
     */
    private async swapCompareFilesSides(handle: DiffPaneHandle): Promise<void> {
        const session = this.store.sessionOf(handle);
        if (!session || !diffOriginSupports(session.origin, "swapsSides")) {
            return;
        }
        const { beforeUri, afterUri } = session;
        for (const pane of session.attachedPanes()) {
            pane.dispose();
        }
        await this.openCompareFilesDiff(Uri.parse(afterUri), Uri.parse(beforeUri));
    }

    /**
     * Re-posts the current locale to every ready diff pane when the user
     * changes `miragon.bpmnModeler.language`.  Ignores unrelated setting
     * changes so panes only churn when the language actually moves.
     */
    private onSettingChanged(change: SettingChange): void {
        if (!change.affects("language")) {
            return;
        }
        this.format.rebroadcastLanguage();
    }

    // A save or a dirty-state change fires too, with no content change.
    private onTextChanged(event: TextDocumentChangeEvent): void {
        if (event.contentChanges.length === 0) {
            return;
        }
        const uri = event.document.uri.toString();
        clearTimeout(this.pendingFileChanges.get(uri));
        this.pendingFileChanges.set(
            uri,
            setTimeout(() => {
                this.pendingFileChanges.delete(uri);
                this.format.followFileChange(uri).catch((error) => {
                    this.notifier.logError(
                        error instanceof Error ? error : new Error(String(error)),
                    );
                });
            }, FILE_CHANGE_DEBOUNCE_MS),
        );
    }

    private dropPendingFileChanges(): void {
        for (const timer of this.pendingFileChanges.values()) clearTimeout(timer);
        this.pendingFileChanges.clear();
    }
}
