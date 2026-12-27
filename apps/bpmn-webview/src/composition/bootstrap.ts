import type { ClipboardOptions, LintingOptions, ModelerCapabilities } from "@miragon/bpmn-modeler";
import { i18n, type SupportedLocale } from "@miragon/bpmn-modeler-i18n";
import { extras as i18nExtras } from "@miragon/bpmn-modeler-i18n-extras";
import {
    applyPageContrastScope,
    applyPageThemeScope,
    createHostThemeAdapter,
    createInertLockGroup,
    followHostContrast,
    createResolver,
    createStartupCanvasFocus,
    HOST_REPLY_TIMEOUT_MS,
    installCanvasAutoFocus,
    installGlobalErrorForwarding,
    installHostEditorActions,
    installUndoKeyGuard,
    installZoomKeyGuard,
    mountEditorCanvas,
    mountReadOnlyBanner,
    mountUndoHistoryHint,
    ReadOnlyCanvas,
    resolveHostThemeKind,
    UndoHistoryNotice,
    type UndoHistoryHintView,
    type WebviewStateHost,
} from "@miragon/bpmn-modeler-editor-chrome";
import {
    type BpmnModelerSettingQuery,
    type BpmnPluginsQuery,
    type ElementTemplatesQuery,
    GetBpmnFileCommand,
    GetBpmnModelerSettingCommand,
    GetBpmnPluginsCommand,
    GetPropertiesPanelStateCommand,
    OpenElementIdReviewCommand,
    type PropertiesPanelStateQuery,
    RequestFocusCommand,
} from "@miragon/bpmn-modeler-shared";
import type { BpmnViewerMode, LintRunEvent } from "@miragon/bpmn-modeler-types";
import { editingLockOf, peerPresenceOf } from "@miragon/bpmn-modeler/unpublished-editing";
import { HostModelerState } from "../domain/hostModelerState";
import { BpmnDocumentSession } from "../service/documentSession";
import { createHostElementIdReview } from "../service/hostElementIdReview";
import { PeerSnapshot } from "../service/peerSnapshot";
import { PointerShare } from "../service/pointerShare";
import { SelectionShare } from "../service/selectionShare";
import { mountEditorChrome } from "../adapter/in/editorChrome";
import { createNewModelOffer, type NewModelOffer } from "../adapter/in/newModelOffer";
import type { Translator } from "../port/documentSessionPorts";
import type { BpmnWebviewHost, DiffPaneChannel, HostChannel } from "../port/hostChannel";
import { createLintBridge } from "../adapter/out/lintBridge";
import {
    createHostMessageRouter,
    createSessionMessageRouter,
    type DiffPaneHostMessages,
    type HostMessage,
} from "../adapter/in/messageRouter";
import { createModeController } from "../adapter/in/modeController";
import { createProtocolCapabilities } from "../adapter/out/protocolCapabilities";
import { resolveClipboard } from "../adapter/out/protocolClipboard";
import { createSurfaceBinder } from "../adapter/in/surfaceBinding";
import { loadElementIdConvention } from "../adapter/out/elementIdConvention";
import { createSurfaceDocument } from "../adapter/out/surfaceDocument";
import { createSurfaceFactories } from "../adapter/out/surfaceFactories";
import { loadSurfacePlugins, pluginsWithoutHostAnswer } from "../adapter/out/surfacePlugins";
import { createSurfaceRequests } from "../adapter/in/surfaceRequests";
import {
    hasUndoHistory,
    takeHistoryStep,
    undoesForItself,
    watchUndoHistory,
} from "../adapter/in/surfaceUndoHistory";
import { readSavedMode } from "../service/state";
import { modeEntry } from "../domain/modeEntry";
import { prefetchSurfaceModules } from "../adapter/out/surfaceModules";
import type { WebviewState } from "../port/webviewState";
import "../../../../libs/editor-chrome/src/panel/adapter/in/panelChrome.css";
import "../../../../libs/editor-chrome/src/document/adapter/in/readOnlyBanner.css";
import "../../../../libs/editor-chrome/src/document/adapter/in/undoHistoryHint.css";
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";
import "../../../../packages/bpmn-modeler/src/styles/mode.css";

interface TwoPaneMode {
    startWith(initialContent: string): Promise<void>;
}

/** The pane each readonly viewer mode boots, loaded only when the host asks for it. */
const TWO_PANE_MODES: Readonly<
    Record<
        Exclude<BpmnViewerMode, "modeler">,
        () => Promise<
            new (
                canvas: HTMLElement,
                legendParent: HTMLElement,
                host: DiffPaneChannel,
            ) => TwoPaneMode
        >
    >
> = {
    viewer: async () => (await import("../adapter/in/diffMode")).DiffMode,
    merge: async () => (await import("../adapter/in/mergeMode")).MergeMode,
};

interface BootstrapOptions {
    /** Host-specific extra bpmn-js DI modules. */
    extraModules?: unknown[];
    /**
     * Explicit per-feature ports; `undefined` selects the full protocol adapter
     * so every real host keeps all features.
     */
    capabilities?: ModelerCapabilities;
    /** The bpmnlint tier; `undefined` selects the external (host-pushed) tier that real hosts use. */
    linting?: LintingOptions;
    /**
     * The clipboard tier; `undefined` selects dev-build native, otherwise the
     * protocol bridge. `"native"` forces the browser clipboard; `{ bridge }`
     * routes through a caller-supplied override.
     */
    clipboard?: ClipboardOptions | "native";
    /**
     * In-page lint-run sink; only a consumer opting into in-page linting passes
     * one. Real hosts run the linter themselves.
     */
    onLintResults?: (event: LintRunEvent) => void;
    /** Restarts the containing webview after an engine change. */
    reload?: () => void;
}

/**
 * Starts the BPMN webview against the given host. The entry chooses the host,
 * any host-specific bpmn-js modules, and — optionally — the per-feature
 * {@link ModelerCapabilities}. Omitting `capabilities` selects the
 * full protocol adapter, so every real host keeps all features; passing a
 * partial object turns off the features whose ports it omits.
 *
 * Each call is one webview session. The modeler, resolvers, document sync,
 * flush responder, and the "is initialized" latch are scoped to it so a
 * session owns its own lifetime rather than a page-wide singleton — the
 * prerequisite for hosting more than one modeler on a page. Single-instance
 * hosts (VS Code, IntelliJ, Theia) call it exactly once.
 */
export function bootstrap(host: BpmnWebviewHost, opts: BootstrapOptions = {}): void {
    // Only the diff pane posts outside the BPMN editor's command list.
    const editorHost: HostChannel & WebviewStateHost<WebviewState> = host;
    const translator: Translator = {
        getLocale: () => i18n.getLocale(),
        setLanguage: (locale) => i18n.setLanguage(locale as SupportedLocale),
    };
    const pageInertLocks = createInertLockGroup(document.body);
    // Every pane, the diff and merge ones included: the host would zoom its window.
    const stopZoomKeyGuard = installZoomKeyGuard();
    window.addEventListener("pagehide", stopZoomKeyGuard, { once: true });
    const hostModelerState = new HostModelerState();
    const readOnlyCanvas = new ReadOnlyCanvas();
    window.addEventListener("pagehide", () => readOnlyCanvas.dispose(), { once: true });
    const peerSnapshot = new PeerSnapshot();
    const selectionShare = new SelectionShare(editorHost);
    const pointerShare = new PointerShare(editorHost);
    let undoHistoryHint: UndoHistoryHintView | undefined;
    const undoHistoryNotice = new UndoHistoryNotice(
        { show: (text) => undoHistoryHint?.show(text) },
        {
            hadHistory: () => editorHost.getState()?.hadUndoHistory === true,
            remember: (hasHistory) => editorHost.updateState({ hadUndoHistory: hasHistory }),
        },
    );
    const modeController = createModeController(editorHost, {
        hostModelerState,
        pageInertLocks,
        onSurfaceCreated: (surface) => {
            readOnlyCanvas.applyTo(editingLockOf(surface));
            const presence = peerPresenceOf(surface);
            peerSnapshot.showOn(presence);
            selectionShare.shareOf(presence);
            pointerShare.shareOf(presence);
            watchUndoHistory(surface, undoHistoryNotice);
        },
    });
    const { getSurface, focusCanvas } = modeController;
    const startupFocus = createStartupCanvasFocus(focusCanvas);

    // Theme is host policy: drive the page-level scope (host chrome + the
    // viewer/diff branch, which has no modeler) and the modeler instance's
    // own theme off the VS Code `<body>`-class signal.
    const themeAdapter = createHostThemeAdapter((kind) => {
        applyPageThemeScope("data-bpmn-theme", kind);
        modeController.setTheme(kind);
    });
    const protocolCapabilities = createProtocolCapabilities(editorHost, getSurface, () =>
        session.modelRevision(),
    );
    window.addEventListener("pagehide", () => protocolCapabilities.dispose(), { once: true });
    const stopFollowingContrast = followHostContrast((contrast) => {
        applyPageContrastScope("data-bpmn-contrast", contrast);
        modeController.setContrast(contrast);
    });
    window.addEventListener("pagehide", stopFollowingContrast, { once: true });
    const clipboard = resolveClipboard(opts.clipboard, {
        isDevelopment: process.env.NODE_ENV === "development",
        host: editorHost,
    });
    const lintBridge = createLintBridge(
        editorHost,
        { linting: opts.linting, onLintResults: opts.onLintResults },
        getSurface,
    );

    // Resolvers that signal when element templates and settings have been
    // applied. Selection restore is deferred until both complete so that
    // side-effects (e.g. transaction-boundary rendering) do not clear the
    // restored selection.
    const elementTemplatesResolver = createResolver<ElementTemplatesQuery>();
    const settingsResolver = createResolver<BpmnModelerSettingQuery>();

    const panelStateResolver = createResolver<PropertiesPanelStateQuery>();
    const pluginsResolver = createResolver<BpmnPluginsQuery>();

    const elementIdReview = createHostElementIdReview(
        editorHost,
        getSurface,
        () => editingLockOf(getSurface())?.isLocked() ?? false,
    );

    const surfaceRequests = createSurfaceRequests(editorHost, getSurface, {
        loadElementIdConvention,
        setFormPreviewAutomatic: protocolCapabilities.setFormPreviewAutomatic,
        hostModelerState,
        theme: themeAdapter,
        replies: { elementTemplates: elementTemplatesResolver, settings: settingsResolver },
    });

    const session = new BpmnDocumentSession(editorHost, {
        surface: createSurfaceDocument(editorHost, {
            getSurface,
            afterImport: elementIdReview.refresh,
            hasUndoHistory: () => hasUndoHistory(getSurface()),
            hostTextImported: (facts) => undoHistoryNotice.hostTextImported(facts),
        }),
        page: {
            cancelPendingSurfaceWork: () => {
                protocolCapabilities.dispose();
                modeController.disposeSurfaceBinding();
            },
            flushViewport: () => modeController.getViewState()?.flushViewport(),
            destroySurface: () => getSurface().destroy(),
            reloadPage: () => (opts.reload ?? (() => window.location.reload()))(),
        },
        translator,
        pageInertLocks,
        onReadabilityChanged: (change) => readOnlyCanvas.follow(change),
    });

    let offer: NewModelOffer | undefined;
    function newModelOffer(): NewModelOffer | undefined {
        const root = document.getElementById("app");
        if (!offer && root) {
            offer = createNewModelOffer(root, () =>
                editorHost.postMessage(new GetBpmnFileCommand()),
            );
        }
        return offer;
    }

    const sessionMessages = createSessionMessageRouter(
        editorHost,
        {
            // Before the spreads, so tsc rejects a group that also handles one of these.
            PropertiesPanelStateQuery: (query) => panelStateResolver.done(query),
            BpmnPluginsQuery: (query) => pluginsResolver.done(query),
            TakeFocusQuery: () => startupFocus.hostAskedForFocus(),
            EditorHistoryStepQuery: (query) => takeHistoryStep(getSurface(), query.step),
            NewModelEngineDismissedQuery: (query) => {
                if (query.locale) translator.setLanguage(query.locale);
                newModelOffer()?.show();
            },
            PeerPresenceQuery: ({ peers, wantsPointer }) => {
                peerSnapshot.show(peers);
                pointerShare.follow(wantsPointer);
            },
            ...session.handlers,
            ...surfaceRequests.handlers,
            ...elementIdReview.handlers,
            ...lintBridge.handlers,
            ...clipboard.handlers,
            ...protocolCapabilities.handlers,
        },
        session,
    );

    /**
     * Entry point executed once the webview DOM is fully loaded.
     *
     * Registers the message listener first so no backend messages are missed,
     * then requests the BPMN file together with the settings and panel state.
     * Element templates and the lint config depend on the surface kind, so they
     * are requested once the surface exists but before the import. Replies that
     * act on the diagram are held until the initial import has completed.
     *
     * There are two reasons the webview is built:
     * 1. A new `.bpmn` file was opened.
     * 2. The user switched away and back to the tab.
     */
    async function run(): Promise<void> {
        // The diff branch below swaps in its own router once the host names the pane.
        let routeHostMessage = sessionMessages.route;
        window.addEventListener("message", (event: MessageEvent<HostMessage>) =>
            routeHostMessage(event.data),
        );

        // Merge the modeler's local overlay (mode labels, script-lock
        // badges, C7/dmn-js internals the shared package lacks) onto the shared
        // dictionaries. createModeler/createDesigner also extend it, but the mode
        // tabs mount before any surface and a View-first start never builds a
        // modeler, so the webview extends here so the tabs are translated either
        // way. Idempotent — a later surface's extend is a no-op merge.
        i18n.extend(i18nExtras);

        // The instance is also born correct via `theme: resolveHostThemeKind()`
        // below, so this mainly covers the page chrome and later live theme switches.
        themeAdapter.setMode("automatic");

        editorHost.postMessage(new GetBpmnFileCommand());
        editorHost.postMessage(new GetBpmnModelerSettingCommand());
        editorHost.postMessage(new GetPropertiesPanelStateCommand());
        const savedMode = readSavedMode(editorHost);
        if (savedMode) {
            prefetchSurfaceModules(savedMode, { linting: opts.linting === undefined });
        }

        const bpmnFileQuery = await session.waitForInitialHostFile();
        offer?.remove();
        undoHistoryNotice.editorOpened(bpmnFileQuery?.reopenedWithoutHistory === true);

        // Before any surface exists, so the matching LanguageQuery later skips the re-import.
        if (bpmnFileQuery?.locale) {
            translator.setLanguage(bpmnFileQuery.locale);
        }

        /**
         * Diff or merge view: host told us this pane is one half of one, so
         * bootstrap its readonly pane and skip the editable modeler entirely.
         */
        const loadPane =
            bpmnFileQuery && bpmnFileQuery.viewerMode !== "modeler"
                ? TWO_PANE_MODES[bpmnFileQuery.viewerMode]
                : undefined;
        if (bpmnFileQuery && loadPane) {
            // A diff pane has no surface for the held replies or any later session
            // message; it only follows language changes.
            sessionMessages.discardImportBound();
            routeHostMessage = createHostMessageRouter<DiffPaneHostMessages>(editorHost, {
                LanguageQuery: (query) => translator.setLanguage(query.locale),
            });
            document.body.classList.add("viewer-mode");
            const root = document.getElementById("app");
            if (!root) {
                console.error("Diff mode: missing #app");
                return;
            }
            // One side of a diff has no properties panel.
            const { canvas, dropZone } = mountEditorCanvas(root);
            const Pane = await loadPane();
            await new Pane(canvas, dropZone, host).startWith(bpmnFileQuery.content);
            return;
        }

        // The first point that knows this is no diff pane, which takes no
        // plugins and no focus. The editable surfaces wait for the plugins while
        // their modules load. Asked this early so a palette the user opens while
        // the diagram loads sees the page give up its focus.
        editorHost.postMessage(new RequestFocusCommand());
        // A diff or merge pane keeps the host's undo of its document.
        const stopUndoKeyGuard = installUndoKeyGuard({
            takeStep: (step) => takeHistoryStep(getSurface(), step),
            undoesForItself,
        });
        window.addEventListener("pagehide", stopUndoKeyGuard, { once: true });
        editorHost.postMessage(new GetBpmnPluginsCommand());
        const plugins = pluginsResolver
            .wait(HOST_REPLY_TIMEOUT_MS)
            .then((query) =>
                query
                    ? loadSurfacePlugins(query.plugins, editorHost)
                    : pluginsWithoutHostAnswer(editorHost),
            );

        const chrome = mountEditorChrome(editorHost, {
            focusCanvas,
            isCanvasFocused: () =>
                getSurface().getService<{ isFocused(): boolean }>("canvas").isFocused(),
        });
        if (!chrome) return;
        readOnlyCanvas.attachBanner(
            mountReadOnlyBanner(chrome.canvas, (text) => i18n.translate(text)),
        );
        undoHistoryHint = mountUndoHistoryHint(chrome.canvas, (text) => i18n.translate(text));

        // The engine may be undefined here — an untagged (engine-neutral) model
        // is first-class now and opens in Design. The mode session vets the
        // requested mode against availability.
        const engine = bpmnFileQuery?.engine;
        const entry = modeEntry(bpmnFileQuery, savedMode);

        const capabilities = opts.capabilities ?? protocolCapabilities.capabilities;

        const started = await modeController.start({
            session,
            binder: createSurfaceBinder(editorHost, {
                session,
                panelRoot: chrome.panelMount,
                engine,
                capabilities,
                elementTemplatesReply: elementTemplatesResolver,
                elementIdReview,
            }),
            container: chrome.canvas,
            engine,
            surfaces: createSurfaceFactories(editorHost, {
                propertiesPanelParent: chrome.panelMount,
                capabilities,
                extraModules: opts.extraModules ?? [],
                plugins,
                // At boot nothing is imported yet; a mode switch carries what the surface last synced.
                diagramToOpen: () => session.latestDocument ?? session.latestHostFile,
                clipboard: clipboard.options,
                lintBridge,
                hostModelerState,
                openElementIdReview: bpmnFileQuery?.hostElementIdReview
                    ? () => editorHost.postMessage(new OpenElementIdReviewCommand())
                    : undefined,
                onModelerModeChanged: modeController.followModelerToggle,
            }),
            initialMode: entry.requestedMode,
            theme: resolveHostThemeKind(),
            showsModeSwitch: entry.showsModeSwitch,
            tabs: { host: chrome.panelHost, tabsEl: chrome.headerSlot },
        });
        if (!started) return;

        if (!(await session.openInitialDocument(bpmnFileQuery))) return;

        const currentBpmnFileQuery = session.latestHostFile ?? bpmnFileQuery;

        if (opts.capabilities === undefined) {
            protocolCapabilities.requestFormReferenceStatus(currentBpmnFileQuery?.engine);
        }

        console.debug("[DEBUG] Modeler is initialized...");

        const viewState = modeController.bindInitialSurface();

        // Lets the IntelliJ JCEF host drive undo/redo: it swallows Ctrl+Z/Ctrl+Y
        // at the IDE level before bpmn-js sees them.
        installHostEditorActions((action) => takeHistoryStep(getSurface(), action));

        // Phase 1: restore the persisted plane and viewport (canvas exists after
        // the initial import); the surface itself fits a fresh open.
        viewState.restoreViewport();

        await session.drainPendingActions();
        if (session.isReloadingForEngine) return;
        session.markInitialized();
        sessionMessages.openImportBound();
        // A held LanguageQuery may have queued a refresh; it must land before
        // the selection restore below.
        await session.drainPendingActions();
        if (session.isReloadingForEngine) return;

        // Not gated on templates/settings, so a slow or dropped templates reply
        // cannot leave the panel stuck at the pre-rendered default.
        if (!chrome.visibility.isDecided()) {
            const panelStateQuery = await panelStateResolver.wait(HOST_REPLY_TIMEOUT_MS);
            if (session.isReloadingForEngine) return;
            chrome.visibility.hostDefaultSettled(panelStateQuery?.visible);
        }

        // `p` focuses the panel mount (expanding it first if collapsed); `Shift+P`
        // toggles panel visibility.
        chrome.enableShortcuts();
        installCanvasAutoFocus({ focusCanvas });
        startupFocus.canvasReady();

        // Selection + panel-side UI state must wait until element-template and
        // settings side-effects have run (they clear selection; group indexes are
        // positional per selected element). The timeouts guarantee this chain
        // always reaches startPersisting even if a host reply is dropped.
        await Promise.all([
            elementTemplatesResolver.wait(HOST_REPLY_TIMEOUT_MS),
            settingsResolver.wait(HOST_REPLY_TIMEOUT_MS),
        ]);
        if (session.isReloadingForEngine) return;

        // Phase 2: restore selection + panel-side UI state (side-effects done)
        viewState.restoreSelection();
        viewState.restorePanelUiState();

        modeController.markInitialSurfaceReady();

        // Phase 3: begin persisting changes
        viewState.startPersisting();
    }

    // An edit went out with its change; panel input still in its debounce has
    // not, and VS Code may tear a hidden webview's context down before it would.
    // Best effort: the save path is covered by the flush protocol.
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden" && !session.isReloadingForEngine) {
            void session.flushPendingSync();
            modeController.getViewState()?.flushViewport();
        }
    });

    installGlobalErrorForwarding((command) => editorHost.postMessage(command));
    if (document.readyState === "complete") {
        void run();
    } else {
        window.addEventListener("load", () => void run());
    }
}
