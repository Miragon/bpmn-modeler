// The page chrome first, then the package's own light base and scoped dark theme
// (folded into the bundle via `@miragon/dmn-modeler`'s styles import).
import "../../../../libs/editor-chrome/src/panel/adapter/in/panelChrome.css";
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";

import {
    applyPageContrastScope,
    applyPageThemeScope,
    createHostThemeAdapter,
    createInertLock,
    followHostContrast,
    createResolver,
    createStartupCanvasFocus,
    createWebviewStateStore,
    HOST_REPLY_TIMEOUT_MS,
    type HostThemeMode,
    installCanvasAutoFocus,
    installGlobalErrorForwarding,
    installHostEditorActions,
    installZoomKeyGuard,
    mountPanelChrome,
    PropertiesPanelUiStateAdapter,
    resolveHostContrast,
    resolveHostThemeKind,
} from "@miragon/bpmn-modeler-editor-chrome";
import {
    Command,
    DmnModelerSettingQuery,
    GetDmnFileCommand,
    GetDmnModelerSettingCommand,
    GetPropertiesPanelStateCommand,
    LogWarningCommand,
    PropertiesPanelStateQuery,
    Query,
    RequestFocusCommand,
    SetPropertiesPanelStateCommand,
} from "@miragon/bpmn-modeler-shared";
import { i18n, type SupportedLocale } from "@miragon/bpmn-modeler-i18n";
import { createModeler, type DmnAdditionalModules } from "@miragon/dmn-modeler";

import { viewOwnsUndoInText } from "../domain/textUndo";
import { DmnDocumentSession } from "../service/documentSession";
import { routeDmnHostMessage } from "../adapter/in/hostMessageRouter";
import type { DmnHost } from "../port/dmnHost";

/**
 * Injection seam for the entry. `theme`/`locale` seed the initial
 * mode; `additionalModules` lets the dev entry register per-view didi modules
 * (the translate-harvest recorder) without touching the production path.
 */
interface BootstrapOptions {
    theme?: HostThemeMode;
    locale?: SupportedLocale;
    additionalModules?: DmnAdditionalModules;
}

/**
 * Starts the DMN webview against the given host. The entry chooses the host
 * and, optionally, seeds the initial theme mode / locale when it has no host
 * settings reply to wait on. Every call starts an independent session.
 *
 * @returns Stops the session: it no longer reacts to the host or the page,
 *   drops its pending syncs, and destroys its modeler.
 */
export function bootstrap(host: DmnHost, opts: BootstrapOptions = {}): () => void {
    const session = new DmnDocumentSession(host, createInertLock(document.body));
    const lifetime = new AbortController();
    const stopErrorForwarding = installGlobalErrorForwarding((command) =>
        host.postMessage(command),
    );
    const stopZoomKeyGuard = installZoomKeyGuard();

    // Best-effort flush of the outbound sync debounce when the webview is hidden
    // (tab switch / close). Reliable in the persistent JCEF host; in VS Code the
    // webview context may die mid-export, so this only mitigates the ≤300ms
    // hide-loss window — the save path is fully covered by the flush protocol.
    document.addEventListener(
        "visibilitychange",
        () => {
            if (document.visibilityState === "hidden") {
                void session.flushPendingSync();
            }
        },
        { signal: lifetime.signal },
    );

    const start = (): void => void run(host, opts, session, lifetime.signal);
    if (document.readyState === "complete") {
        start();
    } else {
        window.addEventListener("load", start, { signal: lifetime.signal });
    }

    return () => {
        lifetime.abort();
        stopErrorForwarding();
        stopZoomKeyGuard();
        session.dispose();
    };
}

/**
 * The Main function that gets executed after the webview is fully loaded.
 * This way we can ensure that when the backend sends a message, it is caught.
 * There are two reasons why a webview gets build:
 * 1. A new .dmn file was opened
 * 2. User switched to another tab and now switched back
 */
async function run(
    host: DmnHost,
    opts: BootstrapOptions,
    session: DmnDocumentSession,
    stopSignal: AbortSignal,
): Promise<void> {
    const panelStateStore = createWebviewStateStore(host);
    // Bound before the modeler, so the saved visibility shows without waiting on the
    // host and a toggle while the editor opens is already remembered and reported.
    const chrome = mountPanelChrome(requireElement("#app"), {
        store: panelStateStore,
        onVisibilityChosen: (visible) =>
            host.postMessage(new SetPropertiesPanelStateCommand(visible)),
        translate: (key) => i18n.translate(key),
        onLanguageChange: (apply) => i18n.onChange(apply),
        focusCanvas: () => session.focusCanvas(),
        isCanvasFocused: () => session.requireModeler().isCanvasFocused(),
        // Gated to the DRD view so the shortcuts stay inert in decision-table and
        // literal-expression views, where Escape must not steal focus from cell editing.
        isEnabled: () => session.modeler?.isDrdViewActive() ?? false,
        escapeToCanvas: true,
    });
    stopSignal.addEventListener("abort", () => chrome.dispose());
    const panelUiState = new PropertiesPanelUiStateAdapter(panelStateStore, chrome.panelMount);
    const panelStateReply = createResolver<PropertiesPanelStateQuery>();
    const settingsReply = createResolver<DmnModelerSettingQuery>();

    // Theme is host policy: drive the page-level scope (host chrome, keyed off
    // `:root[data-dmn-theme="dark"]`) and the modeler instance's own theme off
    // the VS Code `<body>`-class signal. The instance is also born correct via
    // `theme: resolveHostThemeKind()` below; the adapter covers the page chrome,
    // a forced `opts.theme` seam, and later live theme switches. The host's
    // `colorTheme` preference (which may force light) is applied once the setting
    // query arrives below.
    const themeAdapter = createHostThemeAdapter((kind) => {
        applyPageThemeScope("data-dmn-theme", kind);
        session.modeler?.setTheme(kind);
    });
    stopSignal.addEventListener("abort", () => themeAdapter.dispose());
    stopSignal.addEventListener(
        "abort",
        followHostContrast((contrast) => {
            applyPageContrastScope("data-dmn-contrast", contrast);
            session.modeler?.setContrast(contrast);
        }),
    );

    const startupFocus = createStartupCanvasFocus(() => session.focusCanvas());
    stopSignal.addEventListener("abort", () => startupFocus.dispose());

    const replies = {
        panelState: panelStateReply,
        settings: settingsReply,
        theme: themeAdapter,
        focus: startupFocus,
    };
    window.addEventListener(
        "message",
        (event: MessageEvent<Query | Command>) =>
            void routeDmnHostMessage(event.data, session, replies),
        { signal: stopSignal },
    );
    // This page is always an editor, so it asks before the modeler loads; a palette the
    // user opens meanwhile then sees the page give up its focus.
    host.postMessage(new RequestFocusCommand());

    // Seed the locale before the modeler renders so the resizer labels and the
    // dmn-js UI come up translated on first paint.
    if (opts.locale) {
        i18n.setLanguage(opts.locale);
    }

    const modeler = await createModeler(chrome.canvas, {
        propertiesPanel: { parent: chrome.panelMount },
        theme: resolveHostThemeKind(),
        contrast: resolveHostContrast(),
        additionalModules: opts.additionalModules,
        onContentChanged: () => session.scheduleSync(),
        // dmn-js-properties-panel renders only for the DRD.
        onViewChanged: ({ activeView }) => chrome.hidePanel(activeView?.type !== "drd"),
        onWarning: (message) => host.postMessage(new LogWarningCommand(message)),
    });
    if (stopSignal.aborted) {
        modeler.destroy();
        return;
    }
    session.attachModeler(modeler);
    // A contrast change while the modeler was building reached no modeler.
    modeler.setContrast(resolveHostContrast());

    // The IntelliJ host swallows Ctrl+Z / Ctrl+Y before the page sees them and
    // asks through this hook, so it undoes what the keystroke would have.
    stopSignal.addEventListener(
        "abort",
        installHostEditorActions(
            (action) => {
                if (!modeler.getActiveView()) return;
                modeler.getService<{ undo(): void; redo(): void }>("commandStack")[action]();
            },
            {
                modelerUndoesIn: (surface) => {
                    const view = modeler.getActiveView();
                    return (
                        !!view && viewOwnsUndoInText(view.type) && chrome.canvas.contains(surface)
                    );
                },
            },
        ),
    );

    // Drive the mode only after the instance exists so a forced `opts.theme`
    // (an entry that never gets a settings reply) actually reaches
    // `modeler.setTheme`; "automatic" reproduces today's follow-the-IDE
    // behaviour and installs the live `<body>`-class observer.
    themeAdapter.setMode(opts.theme ?? "automatic");

    host.postMessage(new GetDmnFileCommand());
    host.postMessage(new GetPropertiesPanelStateCommand());
    host.postMessage(new GetDmnModelerSettingCommand());
    await session.openInitialDocument();

    // Block until the host's color-theme preference has been applied (the
    // settings reply re-themes via the adapter) so the modeler doesn't settle on
    // the wrong theme before the user setting arrives. Timed out so a dropped
    // reply can't stall the restore chain below.
    await settingsReply.wait(HOST_REPLY_TIMEOUT_MS);

    if (!chrome.visibility.isDecided()) {
        const panelState = await panelStateReply.wait(HOST_REPLY_TIMEOUT_MS);
        chrome.visibility.hostDefaultSettled(panelState?.visible);
    }
    if (stopSignal.aborted) return;

    // Ungated, unlike the shortcuts: the handle's focusCanvas already ignores non-DRD views.
    const removeCanvasAutoFocus = installCanvasAutoFocus({
        focusCanvas: () => session.focusCanvas(),
    });
    stopSignal.addEventListener("abort", removeCanvasAutoFocus);
    startupFocus.canvasReady();

    panelUiState.restoreGroupsAndScroll();
    panelUiState.startPersisting();
}

function requireElement(selector: string): HTMLElement {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) {
        throw new Error(`Missing required DMN modeler element <${selector}>`);
    }
    return element;
}
