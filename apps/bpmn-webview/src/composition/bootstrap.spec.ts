import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import {
    HOST_REPLY_TIMEOUT_MS,
    IMPORT_THROTTLE_MIN_MS,
    installCanvasAutoFocus,
    installHostEditorActions,
} from "@miragon/bpmn-modeler-editor-chrome";
import {
    BpmnFileQuery,
    BpmnModelerSettingQuery,
    BpmnPluginsQuery,
    EditorPointerMovedCommand,
    EditorSelectionChangedCommand,
    ElementTemplatesQuery,
    FlushDocumentQuery,
    FocusElementQuery,
    GetDiagramAsSVGCommand,
    INITIALLY_COLLAPSED_PANEL_ATTRIBUTE,
    LanguageQuery,
    NewModelEngineDismissedQuery,
    PeerPresenceQuery,
    PropertiesPanelStateQuery,
    ReleaseDocumentFlushQuery,
    TakeFocusQuery,
    UpdateOpenScriptEditorsQuery,
} from "@miragon/bpmn-modeler-shared";
import { i18n } from "@miragon/bpmn-modeler-i18n";
import type { ModelerCapabilities } from "@miragon/bpmn-modeler";

const mocks = vi.hoisted(() => ({
    createModeler: vi.fn(),
    createViewer: vi.fn(),
    createDesigner: vi.fn(),
    locale: "en",
    reload: vi.fn(),
    flushViewport: vi.fn(),
    startPersisting: vi.fn(),
    savedMode: undefined as string | undefined,
    stateManagerCreated: vi.fn(),
    prefetchSurfaceModules: vi.fn(),
    loadPluginFeatures: vi.fn(),
    panesStarted: [] as [string, string][],
}));

vi.mock("@miragon/bpmn-modeler/unpublished-plugins", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@miragon/bpmn-modeler/unpublished-plugins")>()),
    loadPluginFeatures: mocks.loadPluginFeatures,
}));

// The loader's chunk is a dynamic import; loaded once here, a boot reaches it within `settle()`.
beforeAll(async () => {
    await import("@miragon/bpmn-modeler/unpublished-plugins");
});

// The fake surfaces have no injector; the read-only canvas has its own browser spec.
// The fake texts stand for readable ones, so a text of another engine reloads the page.
vi.mock("@miragon/bpmn-modeler/unpublished-editing", () => ({
    editingLockOf: () => undefined,
    peerPresenceOf: (surface: {
        showPeers?: (peers: unknown) => void;
        onSelection?: (listener: (ids: string[]) => void) => () => void;
        onPointer?: (listener: (pointer: { x: number; y: number }) => void) => () => void;
    }) =>
        (surface.showPeers || surface.onSelection || surface.onPointer) && {
            show: surface.showPeers ?? (() => undefined),
            onSelection: surface.onSelection ?? (() => () => undefined),
            onPointer: surface.onPointer ?? (() => () => undefined),
        },
    isReadableBy: async () => true,
    lastReloadPatched: () => false,
    lastReloadKeptHistory: () => false,
    redrawDiagram: (surface: { reloadDiagram(xml: string): Promise<unknown> }, xml: string) =>
        surface.reloadDiagram(xml),
}));

vi.mock("../adapter/out/surfaceModules", () => ({
    loadModelerModule: vi.fn(async () => ({ createModeler: mocks.createModeler })),
    loadViewerModule: vi.fn(async () => ({ createViewer: mocks.createViewer })),
    loadDesignerModule: vi.fn(async () => ({ createDesigner: mocks.createDesigner })),
    loadLintModule: vi.fn(async () => ({
        createElementIdConvention: () => ({
            prefixesFor: () => [],
            case: { label: "", pattern: /./ },
        }),
    })),
    prefetchSurfaceModules: mocks.prefetchSurfaceModules,
}));

vi.mock("@miragon/bpmn-modeler-i18n-extras", () => ({
    extras: {},
}));

vi.mock("@miragon/bpmn-modeler-editor-chrome", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@miragon/bpmn-modeler-editor-chrome")>();
    return {
        ...actual,
        installCanvasAutoFocus: vi.fn(),
        installHostEditorActions: vi.fn(),
    };
});

vi.mock("@miragon/bpmn-modeler-i18n", () => ({
    i18n: {
        getLocale: vi.fn(() => mocks.locale),
        onChange: vi.fn(),
        setLanguage: vi.fn((locale: string) => {
            mocks.locale = locale;
        }),
        translate: vi.fn((value: string) => value),
        extend: vi.fn(),
    },
}));

vi.mock("../adapter/in/diffMode", () => ({
    DiffMode: class {
        startWith = vi.fn(async (content: string) => mocks.panesStarted.push(["diff", content]));
    },
}));
vi.mock("../adapter/in/mergeMode", () => ({
    MergeMode: class {
        startWith = vi.fn(async (content: string) => mocks.panesStarted.push(["merge", content]));
    },
}));
vi.mock("../service/state", () => ({
    readSavedMode: vi.fn(() => mocks.savedMode),
    WebviewStateManager: class {
        constructor() {
            mocks.stateManagerCreated(this);
        }
        restoreViewport = vi.fn();
        restoreSelection = vi.fn();
        restorePanelUiState = vi.fn();
        persistMode = vi.fn();
        startPersisting = mocks.startPersisting;
        flushViewport = mocks.flushViewport;
    },
}));

import { bootstrap } from "./bootstrap";
import {
    loadDesignerModule,
    loadModelerModule,
    loadViewerModule,
} from "../adapter/out/surfaceModules";
import type { WebviewState } from "../port/webviewState";

function dispatch(data: unknown): void {
    window.dispatchEvent(new MessageEvent("message", { data }));
}

// Flushes promise chains without firing the pending debounce and reply-timeout timers.
const settle = () => vi.advanceTimersByTimeAsync(0);

const settingsQuery = () =>
    new BpmnModelerSettingQuery({
        alignToOrigin: false,
        showTransactionBoundaries: false,
        colorTheme: "light",
    });

const tagged = (engine: "c7" | "c8" = "c7") =>
    new BpmnFileQuery("<tagged />", engine, "modeler", 1);

type Replies = Record<string, () => unknown[]>;

const unanswered = (): unknown[] => [];

/** Answers every boot request; without a `file` the test dispatches the document itself. */
function makeHost({
    file,
    replies = {},
    state = {},
}: { file?: BpmnFileQuery; replies?: Replies; state?: Partial<WebviewState> } = {}) {
    const answers: Replies = {
        GetBpmnFileCommand: () => (file ? [file] : []),
        GetElementTemplatesCommand: () => [new ElementTemplatesQuery([], [])],
        GetBpmnModelerSettingCommand: () => [settingsQuery()],
        GetPropertiesPanelStateCommand: () => [new PropertiesPanelStateQuery(true)],
        GetBpmnPluginsCommand: () => [new BpmnPluginsQuery([])],
        ...replies,
    };
    return {
        getState: vi.fn(() => state),
        setState: vi.fn(),
        updateState: vi.fn(),
        postMessage: vi.fn((message: { type: string }) => {
            answers[message.type]?.().forEach((reply) => dispatch(reply));
        }),
    };
}

type Host = ReturnType<typeof makeHost>;
type Posted = { type: string } & Record<string, unknown>;

const sentTypes = (host: Host): string[] =>
    host.postMessage.mock.calls.map(([message]) => (message as Posted).type);

const sentOfType = (host: Host, type: string): Posted[] =>
    host.postMessage.mock.calls
        .map(([message]) => message as Posted)
        .filter((message) => message.type === type);

function boot(host: Host, opts: Parameters<typeof bootstrap>[1] = {}): void {
    bootstrap(host as never, {
        capabilities: {},
        clipboard: "native",
        linting: false,
        reload: mocks.reload,
        ...opts,
    });
}

/** Every service of the fake surfaces: the canvas, and the command stack the undo history reads. */
function makeCanvas() {
    return {
        focus: vi.fn(),
        getContainer: () => document.getElementById("js-canvas")!,
        isFocused: () => false,
        canUndo: () => false,
        canRedo: () => false,
        undo: vi.fn(),
        redo: vi.fn(),
    };
}

function makeModeler(overrides: Record<string, unknown> = {}) {
    const canvas = makeCanvas();
    return {
        loadDiagram: vi.fn(async (_xml: string) => ({ warnings: [] as unknown[] })),
        // The real surface keeps the view around this same load.
        reloadDiagram(xml: string) {
            return this.loadDiagram(xml);
        },
        exportDiagram: vi.fn(async () => "<exported />"),
        alignElementsToOrigin: vi.fn(),
        newDiagram: vi.fn(async () => ({ warnings: [] })),
        onCommandStackChanged: vi.fn(() => () => undefined),
        hasPendingInput: vi.fn(() => false),
        flushPendingInput: vi.fn(),
        onFormatted: vi.fn(() => () => undefined),
        setElementTemplates: vi.fn(),
        setHiddenElementTemplates: vi.fn(),
        setSettings: vi.fn(),
        setElementIdSettings: vi.fn(),
        setTheme: vi.fn(),
        setContrast: vi.fn(),
        setMode: vi.fn(),
        getMode: vi.fn(() => "implement"),
        captureViewState: vi.fn(() => ({})),
        applyViewState: vi.fn(),
        getDiagramSvg: vi.fn(),
        getDefinitions: vi.fn(() => ({})),
        applyLintResults: vi.fn(),
        applyLintingDisabled: vi.fn(),
        startInPageLinting: vi.fn(),
        destroy: vi.fn(),
        getService: vi.fn((_name: string) => canvas),
        viewport: { centerOnElement: vi.fn() },
        ...overrides,
    };
}

function makeViewer() {
    const canvas = makeCanvas();
    // No setMode, no newDiagram → the readonly viewer surface.
    return {
        loadDiagram: vi.fn(async (_xml: string) => ({ warnings: [] })),
        reloadDiagram(xml: string) {
            return this.loadDiagram(xml);
        },
        exportDiagram: vi.fn(async () => "<exported />"),
        getDiagramSvg: vi.fn(),
        captureViewState: vi.fn(() => ({})),
        applyViewState: vi.fn(),
        setTheme: vi.fn(),
        setContrast: vi.fn(),
        destroy: vi.fn(),
        getService: vi.fn((_name: string) => canvas),
        viewport: { centerOnElement: vi.fn() },
    };
}

function makeDesigner() {
    const canvas = makeCanvas();
    // Has newDiagram (editable) but no setMode → the designer surface.
    return {
        loadDiagram: vi.fn(async (_xml: string) => ({ warnings: [] })),
        reloadDiagram(xml: string) {
            return this.loadDiagram(xml);
        },
        exportDiagram: vi.fn(async () => "<exported />"),
        newDiagram: vi.fn(async () => ({ warnings: [] })),
        onCommandStackChanged: vi.fn(() => () => undefined),
        hasPendingInput: vi.fn(() => false),
        flushPendingInput: vi.fn(),
        onFormatted: vi.fn(() => () => undefined),
        getDiagramSvg: vi.fn(),
        setFavouriteBpmnElements: vi.fn(),
        setElementIdSettings: vi.fn(),
        captureViewState: vi.fn(() => ({})),
        applyViewState: vi.fn(),
        setTheme: vi.fn(),
        setContrast: vi.fn(),
        applyLintResults: vi.fn(),
        applyLintingDisabled: vi.fn(),
        startInPageLinting: vi.fn(),
        destroy: vi.fn(),
        getService: vi.fn((_name: string) => canvas),
        viewport: { centerOnElement: vi.fn() },
    };
}

function gateFirstImport(modeler: ReturnType<typeof makeModeler>): () => void {
    let releaseImport!: () => void;
    modeler.loadDiagram.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                releaseImport = () => resolve({ warnings: [] });
            }),
    );
    return () => releaseImport();
}

function deferredSurface<Surface>(): { surface: Promise<Surface>; finish(value: Surface): void } {
    let finish!: (value: Surface) => void;
    const surface = new Promise<Surface>((resolve) => {
        finish = resolve;
    });
    return { surface, finish };
}

function hidePage(): void {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
}

const modeButtons = () => Array.from(document.querySelectorAll<HTMLButtonElement>(".mode-tab"));

const firstCall = (fn: { mock: { invocationCallOrder: number[] } }) =>
    fn.mock.invocationCallOrder[0];

describe("bootstrap", () => {
    let windowAddEventListener: ReturnType<typeof vi.spyOn>;
    let documentAddEventListener: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        windowAddEventListener = vi.spyOn(window, "addEventListener");
        documentAddEventListener = vi.spyOn(document, "addEventListener");
        vi.useFakeTimers();
        document.body.innerHTML = `<div id="app"></div>`;
        Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
    });

    afterEach(() => {
        for (const [type, listener, options] of windowAddEventListener.mock.calls) {
            window.removeEventListener(type, listener as EventListener, options);
        }
        for (const [type, listener, options] of documentAddEventListener.mock.calls) {
            document.removeEventListener(type, listener as EventListener, options);
        }
        windowAddEventListener.mockRestore();
        documentAddEventListener.mockRestore();
        vi.useRealTimers();
        document.body.innerHTML = "";
        document.body.inert = false;
        mocks.locale = "en";
        mocks.savedMode = undefined;
        mocks.panesStarted.length = 0;
        document.body.classList.remove("viewer-mode");
        vi.clearAllMocks();
    });

    describe("host handshake", () => {
        it("requests settings and panel state together with the document", () => {
            const host = makeHost();

            boot(host);

            expect(sentTypes(host)).toEqual([
                "GetBpmnFileCommand",
                "GetBpmnModelerSettingCommand",
                "GetPropertiesPanelStateCommand",
            ]);
        });

        it("requests element templates and the lint config before the import completes", async () => {
            const modeler = makeModeler();
            gateFirstImport(modeler);
            mocks.createModeler.mockResolvedValue(modeler);
            const host = makeHost({ file: tagged() });

            boot(host);
            await settle();

            expect(modeler.loadDiagram).toHaveBeenCalled();
            expect(mocks.startPersisting).not.toHaveBeenCalled();
            expect(sentTypes(host)).toEqual(
                expect.arrayContaining(["GetElementTemplatesCommand", "GetBpmnlintConfigCommand"]),
            );
        });

        it("applies replies that overtake the document after the import, in arrival order", async () => {
            const applyOpenScriptEditors = vi.fn();
            const modeler = makeModeler({ applyOpenScriptEditors });
            mocks.createModeler.mockResolvedValue(modeler);
            const host = makeHost({
                replies: {
                    GetBpmnModelerSettingCommand: () => [
                        settingsQuery(),
                        new UpdateOpenScriptEditorsQuery([]),
                    ],
                },
            });

            boot(host);
            await settle();
            dispatch(tagged());
            await settle();

            expect(firstCall(modeler.loadDiagram)).toBeLessThan(firstCall(modeler.setSettings));
            expect(firstCall(modeler.setSettings)).toBeLessThan(firstCall(applyOpenScriptEditors));
            expect(firstCall(applyOpenScriptEditors)).toBeLessThan(
                firstCall(modeler.setElementTemplates),
            );
            expect(sentTypes(host)).not.toContain("LogErrorCommand");
        });

        it("clears busy without another host request after the import", async () => {
            const modeler = makeModeler();
            const releaseImport = gateFirstImport(modeler);
            mocks.createModeler.mockResolvedValue(modeler);
            const host = makeHost({ file: tagged() });
            boot(host);
            await settle();
            host.postMessage.mockClear();

            releaseImport();
            await settle();

            expect(sentTypes(host).filter((type) => type.startsWith("Get"))).toEqual([]);
            expect(document.getElementById("js-properties-panel")!.getAttribute("aria-busy")).toBe(
                "false",
            );
        });

        it("waits for the page to load before asking the host for the document", async () => {
            Object.defineProperty(document, "readyState", { configurable: true, value: "loading" });
            mocks.createModeler.mockResolvedValue(makeModeler());
            const host = makeHost({ file: tagged() });

            boot(host);
            await settle();
            expect(host.postMessage).not.toHaveBeenCalled();

            window.dispatchEvent(new Event("load"));
            await settle();

            expect(sentTypes(host)).toContain("GetBpmnFileCommand");
            expect(mocks.createModeler).toHaveBeenCalledOnce();
        });

        it("stops the boot when the initial document cannot be opened", async () => {
            const modeler = makeModeler({
                loadDiagram: vi.fn().mockRejectedValue(new Error("not BPMN")),
            });
            mocks.createModeler.mockResolvedValue(modeler);
            const host = makeHost({
                file: tagged(),
                replies: { RequestFocusCommand: () => [new TakeFocusQuery()] },
            });

            boot(host);
            await vi.runAllTimersAsync();

            expect(sentOfType(host, "LogErrorCommand")).toEqual([
                expect.objectContaining({ message: "Unable to open XML\nnot BPMN" }),
            ]);
            expect(modeler.getService("canvas").focus).not.toHaveBeenCalled();
            expect(mocks.startPersisting).not.toHaveBeenCalled();
        });
    });

    describe("dismissed platform prompt", () => {
        const chooseButton = () =>
            [...document.querySelectorAll("button")].find(
                (button) => button.textContent === "Choose execution platform",
            );

        it("offers to choose the platform again, in the host's language", async () => {
            const host = makeHost();
            boot(host);
            await settle();

            dispatch(new NewModelEngineDismissedQuery("de"));
            await settle();

            expect(i18n.getLocale()).toBe("de");
            expect(document.getElementById("app")!.textContent).toContain(
                "This BPMN file is empty.",
            );
            expect(chooseButton()).toBeDefined();
        });

        it("asks the host for the file again when the user chooses to pick the platform", async () => {
            const host = makeHost();
            boot(host);
            await settle();
            dispatch(new NewModelEngineDismissedQuery());
            await settle();
            host.postMessage.mockClear();

            chooseButton()!.click();

            expect(sentTypes(host)).toEqual(["GetBpmnFileCommand"]);
        });

        it("shows the offer once however often the prompt is dismissed", async () => {
            boot(makeHost());
            await settle();

            dispatch(new NewModelEngineDismissedQuery());
            dispatch(new NewModelEngineDismissedQuery());
            await settle();

            expect(document.querySelectorAll("button")).toHaveLength(1);
        });

        it("replaces the offer with the modeler once the file arrives", async () => {
            mocks.createModeler.mockResolvedValue(makeModeler());
            boot(makeHost());
            await settle();
            dispatch(new NewModelEngineDismissedQuery());
            await settle();

            dispatch(tagged());
            await settle();

            expect(chooseButton()).toBeUndefined();
            expect(mocks.createModeler).toHaveBeenCalledOnce();
        });
    });

    describe("BPMN plugins", () => {
        it("asks for the plugins once, however often a mode switch rebuilds the surface", async () => {
            mocks.createModeler.mockResolvedValue(makeModeler());
            mocks.createViewer.mockResolvedValue(makeViewer());
            const host = makeHost({ file: tagged() });
            boot(host);
            await settle();

            modeButtons()[0].click();
            await settle();
            modeButtons()[2].click();
            await settle();

            expect(mocks.createModeler).toHaveBeenCalledTimes(2);
            expect(sentOfType(host, "GetBpmnPluginsCommand")).toHaveLength(1);
        });

        it("loads the surface while the host has not answered the plugins request yet", async () => {
            const host = makeHost({
                file: tagged(),
                replies: { GetBpmnPluginsCommand: unanswered },
            });
            mocks.createModeler.mockResolvedValue(makeModeler());

            boot(host);
            await settle();

            expect(loadModelerModule).toHaveBeenCalled();
            expect(mocks.createModeler).not.toHaveBeenCalled();
        });

        it("opens the editor without plugins when the host never answers", async () => {
            const modeler = makeModeler();
            mocks.createModeler.mockResolvedValue(modeler);
            boot(makeHost({ file: tagged(), replies: { GetBpmnPluginsCommand: unanswered } }));
            await vi.advanceTimersByTimeAsync(HOST_REPLY_TIMEOUT_MS - 1);
            expect(mocks.createModeler).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(1);

            expect(mocks.createModeler).toHaveBeenCalledOnce();
            expect(mocks.createModeler.mock.calls[0][1]).toMatchObject({ plugins: [] });
            expect(modeler.loadDiagram).toHaveBeenCalledWith("<tagged />");
        });

        it("tells the host it opened without plugins when the host never answers", async () => {
            mocks.createModeler.mockResolvedValue(makeModeler());
            const host = makeHost({
                file: tagged(),
                replies: { GetBpmnPluginsCommand: unanswered },
            });
            boot(host);
            await vi.advanceTimersByTimeAsync(HOST_REPLY_TIMEOUT_MS - 1);
            expect(sentOfType(host, "LogWarningCommand")).toEqual([]);

            await vi.advanceTimersByTimeAsync(1);

            expect(sentOfType(host, "LogWarningCommand")).toEqual([
                expect.objectContaining({
                    message:
                        "The host did not answer the BPMN plugins request in time, so the editor opened without plugins",
                }),
            ]);
            expect(sentTypes(host)).not.toContain("ShowInfoCommand");
        });

        it("logs nothing about the plugins when the host answers with none", async () => {
            mocks.createModeler.mockResolvedValue(makeModeler());
            const host = makeHost({ file: tagged() });
            boot(host);
            await vi.advanceTimersByTimeAsync(HOST_REPLY_TIMEOUT_MS);

            expect(mocks.createModeler).toHaveBeenCalledOnce();
            expect(sentOfType(host, "LogWarningCommand")).toEqual([]);
        });

        it("opens without plugins and tells the host when the plugins fail to load during View", async () => {
            mocks.savedMode = "view";
            mocks.loadPluginFeatures.mockRejectedValue(new Error("plugin chunk unavailable"));
            mocks.createViewer.mockResolvedValue(makeViewer());
            const modeler = makeModeler();
            mocks.createModeler.mockResolvedValue(modeler);
            const host = makeHost({
                file: tagged(),
                replies: {
                    GetBpmnPluginsCommand: () => [
                        new BpmnPluginsQuery([{ name: "acme", scriptUrl: "acme.js" }]),
                    ],
                },
            });
            boot(host);
            await settle();

            modeButtons()[2].click();
            await settle();

            expect(mocks.createModeler).toHaveBeenCalledOnce();
            expect(mocks.createModeler.mock.calls[0][1]).toMatchObject({ plugins: [] });
            expect(sentOfType(host, "LogWarningCommand")).toContainEqual(
                expect.objectContaining({
                    message: expect.stringContaining("plugin chunk unavailable"),
                }),
            );
            expect(sentTypes(host)).toContain("ShowInfoCommand");
        });
    });

    describe("BPMN plugins that break the first import", () => {
        const ACME_ASSET = { name: "acme", scriptUrl: "acme.js" };
        const pluginReply = { GetBpmnPluginsCommand: () => [new BpmnPluginsQuery([ACME_ASSET])] };

        beforeEach(() => {
            mocks.loadPluginFeatures.mockResolvedValue({
                plugins: [{ name: "acme", registrations: [] }],
                failures: [],
                ignored: [],
                modulesFor: () => ({ additionalModules: [], moddleExtensions: {} }),
                featuresFor: () => [{ id: "acme", modules: [] }],
            });
        });

        const brokenImport = () =>
            makeModeler({
                loadDiagram: vi.fn(async () => {
                    throw new Error("plugin broke the import");
                }),
            });

        it("opens the diagram without the plugins and tells the host", async () => {
            const withPlugins = brokenImport();
            const plain = makeModeler();
            mocks.createModeler.mockImplementation(
                async (_container, options: { plugins?: unknown[] }) =>
                    options.plugins?.length ? withPlugins : plain,
            );
            const host = makeHost({ file: tagged(), replies: pluginReply });

            boot(host);
            await settle();

            expect(withPlugins.destroy).toHaveBeenCalled();
            expect(plain.loadDiagram).toHaveBeenLastCalledWith("<tagged />");
            expect(sentOfType(host, "LogWarningCommand")).toContainEqual(
                expect.objectContaining({
                    message: expect.stringContaining("plugin broke the import"),
                }),
            );
            expect(sentTypes(host)).toContain("ShowInfoCommand");
            expect(sentTypes(host)).not.toContain("LogErrorCommand");
            expect(modeButtons()[0]?.getAttribute("aria-busy")).not.toBe("true");
        });

        it("keeps the plugins and blames nothing when the document cannot be opened either way", async () => {
            const built: ReturnType<typeof makeModeler>[] = [];
            mocks.createModeler.mockImplementation(async () => {
                const modeler = brokenImport();
                built.push(modeler);
                return modeler;
            });
            const host = makeHost({ file: tagged(), replies: pluginReply });

            boot(host);
            await settle();

            expect(
                mocks.createModeler.mock.calls.map(([, options]) => options.plugins?.length),
            ).toEqual([1, 0, 1]);
            expect(built.map((modeler) => modeler.destroy.mock.calls.length > 0)).toEqual([
                true,
                true,
                false,
            ]);
            expect(sentTypes(host)).not.toContain("ShowInfoCommand");
            expect(sentOfType(host, "LogErrorCommand")).toContainEqual(
                expect.objectContaining({ message: expect.stringContaining("Unable to open XML") }),
            );
        });
    });

    describe("initial mode", () => {
        it("opens an untagged model in Design with Implement disabled", async () => {
            mocks.createDesigner.mockResolvedValue(makeDesigner());

            boot(makeHost({ file: new BpmnFileQuery("<untagged />", undefined, "modeler", 1) }));
            await settle();

            expect(mocks.createModeler).not.toHaveBeenCalled();
            // The designer's panel mounts in the runtime-created mount, not the host.
            expect(mocks.createDesigner.mock.calls[0][1].propertiesPanel.parent.id).toBe(
                "js-properties-panel-mount",
            );
            const [view, design, implement] = modeButtons();
            expect(view.getAttribute("aria-disabled")).toBeNull();
            expect(design.getAttribute("aria-selected")).toBe("true");
            expect(implement.getAttribute("aria-disabled")).toBe("true");
        });

        it("opens a saved View mode as the readonly viewer without asking for templates", async () => {
            mocks.savedMode = "view";
            mocks.createViewer.mockResolvedValue(makeViewer());
            const host = makeHost({ file: tagged() });

            boot(host);
            await settle();
            dispatch(new ElementTemplatesQuery([{ id: "tpl" }], []));
            await settle();

            expect(mocks.createModeler).not.toHaveBeenCalled();
            expect(modeButtons()[0].getAttribute("aria-selected")).toBe("true");
            expect(sentTypes(host)).not.toContain("GetElementTemplatesCommand");
            expect(sentTypes(host)).not.toContain("LogErrorCommand");
        });

        it("prefetches the saved surface before the host replies with the document", () => {
            mocks.savedMode = "implement";

            boot(makeHost(), { linting: undefined });

            expect(mocks.prefetchSurfaceModules).toHaveBeenCalledWith("implement", {
                linting: true,
            });
        });

        it("loads neither the viewer nor the designer for a tagged Implement open", async () => {
            mocks.createModeler.mockResolvedValue(makeModeler());

            boot(makeHost({ file: tagged() }));
            await settle();

            expect(mocks.createModeler).toHaveBeenCalledOnce();
            expect(mocks.prefetchSurfaceModules).not.toHaveBeenCalled();
            expect(loadViewerModule).not.toHaveBeenCalled();
            expect(loadDesignerModule).not.toHaveBeenCalled();
        });

        it("seeds the initial mode from the host defaultMode when nothing is saved", async () => {
            mocks.createViewer.mockResolvedValue(makeViewer());

            boot(
                makeHost({
                    file: new BpmnFileQuery("<tagged />", "c7", "modeler", 1, {
                        defaultMode: "view",
                    }),
                }),
            );
            await settle();

            expect(mocks.createViewer).toHaveBeenCalledOnce();
            expect(mocks.createModeler).not.toHaveBeenCalled();
        });

        describe("on a host without a mode switch", () => {
            const withoutSwitch = (engine: "c7" | undefined, defaultMode?: "view" | "design") =>
                new BpmnFileQuery("<model />", engine, "modeler", 1, {
                    defaultMode,
                    locale: "en",
                    hostElementIdReview: false,
                    modeSwitch: false,
                });

            it("opens a tagged model in Implement over a saved mode and the host default", async () => {
                // Saved before the model gained its platform, as after an engine reload.
                mocks.savedMode = "design";
                mocks.createModeler.mockResolvedValue(makeModeler());

                boot(makeHost({ file: withoutSwitch("c7", "view") }));
                await settle();

                expect(mocks.createModeler).toHaveBeenCalledOnce();
                expect(mocks.createModeler.mock.calls[0][1]).toMatchObject({ mode: "implement" });
                expect(mocks.createViewer).not.toHaveBeenCalled();
            });

            it("opens an untagged model in Design over a saved View", async () => {
                mocks.savedMode = "view";
                mocks.createDesigner.mockResolvedValue(makeDesigner());

                boot(makeHost({ file: withoutSwitch(undefined) }));
                await settle();

                expect(mocks.createDesigner).toHaveBeenCalledOnce();
                expect(mocks.createViewer).not.toHaveBeenCalled();
            });

            it("shows no mode tabs but still marks the settled mode on the panel host", async () => {
                mocks.createModeler.mockResolvedValue(makeModeler());

                boot(makeHost({ file: withoutSwitch("c7") }));
                await settle();

                expect(mocks.createModeler).toHaveBeenCalledOnce();
                expect(modeButtons()).toEqual([]);
                expect(document.querySelector(".panel-header-slot")?.textContent).toBe(
                    "Properties",
                );
                const panelHost = document.getElementById("js-properties-panel")!;
                expect(panelHost.getAttribute("data-surface-mode")).toBe("implement");
                expect(panelHost.getAttribute("aria-busy")).toBe("false");
            });
        });

        it("keeps preference changes received during asynchronous surface creation on the rebuilt surface", async () => {
            const viewer = deferredSurface<ReturnType<typeof makeViewer>>();
            mocks.createModeler.mockResolvedValue(makeModeler());
            mocks.createViewer.mockReturnValueOnce(viewer.surface);
            boot(makeHost({ file: tagged("c8") }), { capabilities: undefined });
            await settle();
            const firstOptions = mocks.createModeler.mock.calls[0][1];
            const firstPort = (firstOptions.capabilities as ModelerCapabilities).modelNavigation!
                .formPreview!;
            modeButtons()[0].click();
            await settle();
            dispatch(new BpmnModelerSettingQuery(settingsQuery().setting, false));
            await settle();
            viewer.finish(makeViewer());
            await settle();
            const viewerOptions = mocks.createViewer.mock.calls[0][1];
            const rebuiltPort = (viewerOptions.capabilities as ModelerCapabilities).modelNavigation!
                .formPreview!;
            expect(rebuiltPort).toBe(firstPort);
            expect(rebuiltPort.isAutomaticEnabled!()).toBe(false);
            dispatch(new BpmnModelerSettingQuery(settingsQuery().setting, true));
            await settle();
            expect(rebuiltPort.isAutomaticEnabled!()).toBe(true);
        });
    });

    describe("locale", () => {
        it("applies the host locale before the first surface, so a matching LanguageQuery does not re-import", async () => {
            const modeler = makeModeler();
            mocks.createModeler.mockResolvedValue(modeler);
            const host = makeHost({
                replies: {
                    GetBpmnModelerSettingCommand: () => [settingsQuery(), new LanguageQuery("de")],
                },
            });

            boot(host);
            await settle();
            dispatch(new BpmnFileQuery("<tagged />", "c7", "modeler", 1, { locale: "de" }));
            await settle();

            expect(firstCall(vi.mocked(i18n.setLanguage))).toBeLessThan(
                firstCall(mocks.createModeler),
            );
            expect(modeler.loadDiagram).toHaveBeenCalledOnce();
            expect(i18n.getLocale()).toBe("de");
        });

        it("ignores the locale on later host pushes", async () => {
            const modeler = makeModeler();
            mocks.createModeler.mockResolvedValue(modeler);

            boot(
                makeHost({
                    file: new BpmnFileQuery("<tagged />", "c7", "modeler", 1, { locale: "de" }),
                }),
            );
            await settle();
            dispatch(new BpmnFileQuery("<pushed />", "c7", "modeler", 2, { locale: "fr" }));
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);

            expect(modeler.loadDiagram).toHaveBeenLastCalledWith("<pushed />");
            expect(i18n.setLanguage).not.toHaveBeenCalledWith("fr");
            expect(i18n.getLocale()).toBe("de");
        });

        it("holds focus and language changes sent during the initial import until it finished", async () => {
            const modeler = makeModeler();
            const releaseImport = gateFirstImport(modeler);
            mocks.createModeler.mockResolvedValue(modeler);
            boot(makeHost({ file: tagged() }));
            await settle();

            dispatch(new FocusElementQuery("Task_1"));
            dispatch(new LanguageQuery("de"));
            await settle();
            expect(modeler.viewport.centerOnElement).not.toHaveBeenCalled();
            expect(i18n.getLocale()).toBe("en");

            releaseImport();
            await settle();

            expect(i18n.getLocale()).toBe("de");
            expect(modeler.viewport.centerOnElement).toHaveBeenCalledExactlyOnceWith("Task_1");
        });
    });

    describe("page inert locks", () => {
        it.each([false, true])(
            "restores the page's inert state (%s) only once both a mode switch and a destructive flush ended",
            async (inertBeforeSwitch) => {
                const viewer = deferredSurface<ReturnType<typeof makeViewer>>();
                mocks.createModeler.mockResolvedValue(makeModeler());
                mocks.createViewer.mockReturnValueOnce(viewer.surface);
                boot(makeHost({ file: tagged() }));
                await settle();
                document.body.inert = inertBeforeSwitch;

                modeButtons()[0].click();
                await settle();
                expect(document.body.inert).toBe(true);
                dispatch(new FlushDocumentQuery(8, true));
                await settle();
                viewer.finish(makeViewer());
                await settle();
                expect(modeButtons()[0].getAttribute("aria-selected")).toBe("true");
                expect(document.body.inert).toBe(true);

                dispatch(new ReleaseDocumentFlushQuery(8));
                await settle();

                expect(document.body.inert).toBe(inertBeforeSwitch);
            },
        );

        it("keeps the page locked when an engine reload lands during a mode switch", async () => {
            const viewer = deferredSurface<ReturnType<typeof makeViewer>>();
            mocks.createModeler.mockResolvedValue(makeModeler());
            mocks.createViewer.mockReturnValueOnce(viewer.surface);
            boot(makeHost({ file: tagged() }));
            await settle();

            modeButtons()[0].click();
            await settle();
            dispatch(new BpmnFileQuery("<c8 />", "c8", "modeler", 2));
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
            viewer.finish(makeViewer());
            await settle();

            expect(mocks.reload).toHaveBeenCalledOnce();
            expect(document.body.inert).toBe(true);
        });
    });

    describe("who else works on the document", () => {
        const peers = [
            {
                clientId: 1,
                user: { name: "Ada", color: "#0e7490", colorSlot: 1, kind: "human" as const },
                canvas: { cursor: null, selection: ["Task_1"] },
            },
        ];

        it("reaches a surface built after the host sent it, before that surface's import", async () => {
            const showPeers = vi.fn();
            const modeler = makeModeler({ showPeers });
            mocks.createModeler.mockResolvedValue(modeler);
            boot(makeHost());
            await settle();
            dispatch(new PeerPresenceQuery(peers));
            dispatch(tagged());
            await settle();

            expect(showPeers.mock.calls).toEqual([[peers]]);
            expect(firstCall(showPeers)).toBeLessThan(firstCall(modeler.loadDiagram));
        });

        it("moves to the surface a mode switch builds and leaves the one before", async () => {
            const [inViewer, inModeler] = [vi.fn(), vi.fn()];
            mocks.createModeler.mockResolvedValue(makeModeler({ showPeers: inModeler }));
            mocks.createViewer.mockResolvedValue({ ...makeViewer(), showPeers: inViewer });
            boot(makeHost({ file: tagged() }));
            await settle();
            dispatch(new PeerPresenceQuery(peers));
            modeButtons()[0].click();
            await settle();
            expect(inViewer.mock.calls).toEqual([[peers]]);

            inModeler.mockClear();
            dispatch(new PeerPresenceQuery([]));
            expect(inViewer).toHaveBeenLastCalledWith([]);
            expect(inModeler).not.toHaveBeenCalled();
        });
    });

    it("tells the host what the user selects, in the surface a mode switch builds too", async () => {
        const selecting: Record<string, (ids: string[]) => void> = {};
        const onSelection = (mode: string) => (listener: (ids: string[]) => void) => {
            selecting[mode] = listener;
            return () => delete selecting[mode];
        };
        mocks.createModeler.mockResolvedValue(
            makeModeler({ onSelection: onSelection("Implement") }),
        );
        mocks.createViewer.mockResolvedValue({
            ...makeViewer(),
            onSelection: onSelection("View"),
        });
        const host = makeHost({ file: tagged() });
        boot(host);
        await settle();

        selecting["Implement"]!(["Task_1"]);
        modeButtons()[0].click();
        await settle();
        expect(Object.keys(selecting)).toEqual(["View"]);
        selecting["View"]!(["Task_2"]);

        expect(sentOfType(host, "EditorSelectionChangedCommand")).toEqual([
            new EditorSelectionChangedCommand(["Task_1"]),
            new EditorSelectionChangedCommand(["Task_2"]),
        ]);
    });

    it("tells the host where the user points, only while someone there can see it", async () => {
        let point: ((pointer: { x: number; y: number }) => void) | undefined;
        const onPointer = (listener: NonNullable<typeof point>) => {
            point = listener;
            return () => (point = undefined);
        };
        mocks.createModeler.mockResolvedValue(makeModeler({ onPointer }));
        const host = makeHost({ file: tagged() });
        boot(host);
        await settle();
        expect(point).toBeUndefined();

        window.dispatchEvent(
            new MessageEvent("message", { data: new PeerPresenceQuery([], true) }),
        );
        await settle();
        point!({ x: 10, y: 20 });
        window.dispatchEvent(new MessageEvent("message", { data: new PeerPresenceQuery([]) }));
        await settle();

        expect(point).toBeUndefined();
        expect(sentOfType(host, "EditorPointerMovedCommand")).toEqual([
            new EditorPointerMovedCommand({ x: 10, y: 20 }),
            new EditorPointerMovedCommand(null),
        ]);
    });

    describe("engine change", () => {
        it("destroys the live surface, reloads through the host and skips the hide flush", async () => {
            const modeler = makeModeler();
            mocks.createModeler.mockResolvedValue(modeler);
            const host = makeHost({ file: tagged("c7") });
            boot(host);
            await settle();

            dispatch(new BpmnFileQuery("<c8 />", "c8", "modeler", 2));
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
            expect(modeler.loadDiagram).not.toHaveBeenCalledWith("<c8 />");
            expect(modeler.destroy).toHaveBeenCalledOnce();
            expect(mocks.reload).toHaveBeenCalledOnce();
            const viewportFlushes = mocks.flushViewport.mock.calls.length;

            hidePage();
            await settle();

            expect(mocks.flushViewport).toHaveBeenCalledTimes(viewportFlushes);
            expect(sentTypes(host)).not.toContain("SyncDocumentCommand");
        });

        it("stops the boot before binding the surface when another engine arrives during the update after the first import", async () => {
            const modeler = makeModeler();
            const releaseImport = gateFirstImport(modeler);
            mocks.createModeler.mockResolvedValue(modeler);
            boot(makeHost({ file: tagged("c7") }));
            await settle();

            dispatch(new BpmnFileQuery("<queued />", "c7", "modeler", 2));
            const releaseQueuedImport = gateFirstImport(modeler);
            releaseImport();
            await settle();
            dispatch(new BpmnFileQuery("<c8 />", "c8", "modeler", 3));
            releaseQueuedImport();
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);

            expect(modeler.loadDiagram.mock.calls.map(([xml]) => xml)).toEqual([
                "<tagged />",
                "<queued />",
            ]);
            expect(mocks.reload).toHaveBeenCalledOnce();
            expect(mocks.stateManagerCreated).not.toHaveBeenCalled();
            expect(installHostEditorActions).not.toHaveBeenCalled();
        });
    });

    describe("focus and keyboard", () => {
        it("asks the host for focus and focuses the ready canvas when told to", async () => {
            const modeler = makeModeler();
            mocks.createModeler.mockResolvedValue(modeler);
            const host = makeHost({ file: tagged() });

            boot(host);
            await settle();
            expect(sentTypes(host)).toContain("RequestFocusCommand");
            expect(modeler.getService("canvas").focus).not.toHaveBeenCalled();

            dispatch(new TakeFocusQuery());
            await settle();

            expect(modeler.getService("canvas").focus).toHaveBeenCalledOnce();
        });

        it("asks for focus while the diagram imports and focuses the canvas once it is ready", async () => {
            const modeler = makeModeler();
            const releaseImport = gateFirstImport(modeler);
            mocks.createModeler.mockResolvedValue(modeler);
            const host = makeHost({ file: tagged() });

            boot(host);
            await settle();
            expect(sentTypes(host)).toContain("RequestFocusCommand");
            dispatch(new TakeFocusQuery());
            await settle();
            expect(modeler.getService("canvas").focus).not.toHaveBeenCalled();

            releaseImport();
            await settle();

            expect(modeler.getService("canvas").focus).toHaveBeenCalledOnce();
        });

        it("leaves the focus with a palette opened while the diagram imports", async () => {
            const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
            onTestFinished(() => hasFocus.mockRestore());
            const modeler = makeModeler();
            const releaseImport = gateFirstImport(modeler);
            mocks.createModeler.mockResolvedValue(modeler);
            boot(makeHost({ file: tagged() }));
            await settle();
            dispatch(new TakeFocusQuery());
            await settle();

            hasFocus.mockReturnValue(false);
            window.dispatchEvent(new FocusEvent("blur"));
            releaseImport();
            await settle();

            expect(modeler.getService("canvas").focus).not.toHaveBeenCalled();
        });

        it("auto-focuses the canvas of the current surface after a recreate", async () => {
            const modeler = makeModeler();
            const viewer = makeViewer();
            mocks.createModeler.mockResolvedValue(modeler);
            mocks.createViewer.mockResolvedValue(viewer);

            boot(makeHost({ file: tagged() }));
            await settle();
            modeButtons()[0].click();
            await settle();
            vi.mocked(installCanvasAutoFocus).mock.calls[0][0].focusCanvas();

            expect(installCanvasAutoFocus).toHaveBeenCalledOnce();
            expect(viewer.getService("canvas").focus).toHaveBeenCalledOnce();
            expect(modeler.getService("canvas").focus).not.toHaveBeenCalled();
        });

        it("lets the host trigger undo on an editable surface only", async () => {
            const editorActions = { trigger: vi.fn() };
            const canvas = makeCanvas();
            const modeler = makeModeler({
                getService: vi.fn((name: string) =>
                    name === "editorActions" ? editorActions : canvas,
                ),
            });
            const viewer = makeViewer();
            mocks.createModeler.mockResolvedValue(modeler);
            mocks.createViewer.mockResolvedValue(viewer);
            boot(makeHost({ file: tagged() }));
            await settle();
            const triggerHostAction = vi.mocked(installHostEditorActions).mock.calls[0][0];

            triggerHostAction("undo");
            modeButtons()[0].click();
            await settle();
            triggerHostAction("redo");

            expect(editorActions.trigger.mock.calls).toEqual([["undo"]]);
            expect(viewer.getService).not.toHaveBeenCalledWith("editorActions");
        });
    });

    it("keeps the zoom chords from the host's window until the page hides", () => {
        boot(makeHost({ file: tagged() }));
        const chord = () =>
            new KeyboardEvent("keydown", {
                key: "=",
                code: "Equal",
                ctrlKey: true,
                bubbles: true,
                cancelable: true,
            });

        const swallowed = chord();
        document.body.dispatchEvent(swallowed);
        window.dispatchEvent(new Event("pagehide"));
        const passed = chord();
        document.body.dispatchEvent(passed);

        expect(swallowed.defaultPrevented).toBe(true);
        expect(passed.defaultPrevented).toBe(false);
    });

    it("follows the IDE's high contrast on the modeler and the page", async () => {
        const modeler = makeModeler();
        mocks.createModeler.mockResolvedValue(modeler);
        boot(makeHost({ file: tagged() }));
        await settle();

        document.body.classList.add("vscode-high-contrast");
        await settle();
        const marked = document.documentElement.getAttribute("data-bpmn-contrast");
        document.body.classList.remove("vscode-high-contrast");
        await settle();

        expect(marked).toBe("high");
        expect(modeler.setContrast).toHaveBeenCalledWith("high");
        expect(modeler.setContrast).toHaveBeenLastCalledWith("normal");
        expect(document.documentElement.hasAttribute("data-bpmn-contrast")).toBe(false);
    });

    it("hides an editor that still waits for its document without logging", async () => {
        const host = makeHost();
        boot(host);
        await settle();

        hidePage();
        await settle();

        expect(sentOfType(host, "LogWarningCommand")).toEqual([]);
    });

    it("sends an edit made right before a hide once and flushes the viewport", async () => {
        let commandStackChanged!: () => void;
        mocks.createModeler.mockResolvedValue(
            makeModeler({
                onCommandStackChanged: vi.fn((listener: () => void) => {
                    commandStackChanged = listener;
                    return () => undefined;
                }),
            }),
        );
        const host = makeHost({ file: tagged() });
        boot(host);
        await settle();

        commandStackChanged();
        hidePage();
        await settle();

        expect(sentOfType(host, "SyncDocumentCommand")).toHaveLength(1);
        expect(mocks.flushViewport).toHaveBeenCalledOnce();
    });

    describe("properties panel", () => {
        const panelHost = () => document.getElementById("js-properties-panel")!;
        const isCollapsed = () => panelHost().classList.contains("collapsed");

        const panelReply = (visible: boolean) => () => [new PropertiesPanelStateQuery(visible)];

        it.each([
            ["the host default hides it", false, {}],
            ["the editor saved it hidden", true, { panelVisible: false }],
        ])(
            "collapses the panel without reporting it back when %s",
            async (_, replyVisible, state) => {
                mocks.createModeler.mockResolvedValue(makeModeler());
                const host = makeHost({
                    file: tagged(),
                    replies: { GetPropertiesPanelStateCommand: panelReply(replyVisible) },
                    state,
                });

                boot(host);
                await settle();

                expect(isCollapsed()).toBe(true);
                expect(sentOfType(host, "SetPropertiesPanelStateCommand")).toEqual([]);
                expect(host.updateState).not.toHaveBeenCalledWith({ panelVisible: false });
            },
        );

        it("persists a toggle per editor and as the new host default", async () => {
            mocks.createModeler.mockResolvedValue(makeModeler());
            const host = makeHost({ file: tagged() });
            boot(host);
            await settle();

            document.querySelector<HTMLButtonElement>(".panel-header-close")!.click();

            expect(isCollapsed()).toBe(true);
            expect(host.updateState).toHaveBeenCalledExactlyOnceWith({ panelVisible: false });
            expect(sentOfType(host, "SetPropertiesPanelStateCommand")).toEqual([
                expect.objectContaining({ visible: false }),
            ]);
        });

        const pressShiftP = () =>
            document.body.dispatchEvent(
                new KeyboardEvent("keydown", { key: "P", shiftKey: true, bubbles: true }),
            );

        it("toggles the panel with Shift+P once the editor restored it", async () => {
            mocks.createModeler.mockResolvedValue(makeModeler());
            boot(makeHost({ file: tagged() }));
            await settle();

            pressShiftP();

            expect(isCollapsed()).toBe(true);
        });

        it("leaves Shift+P inert while the host's panel default is pending", async () => {
            mocks.createModeler.mockResolvedValue(makeModeler());
            boot(
                makeHost({
                    file: tagged(),
                    replies: { GetPropertiesPanelStateCommand: unanswered },
                }),
            );
            await settle();

            pressShiftP();

            expect(isCollapsed()).toBe(false);
        });

        it("opens a pre-collapsed panel without reporting it when the host never answers", async () => {
            document.getElementById("app")!.setAttribute(INITIALLY_COLLAPSED_PANEL_ATTRIBUTE, "");
            mocks.createModeler.mockResolvedValue(makeModeler());
            const host = makeHost({
                file: tagged(),
                replies: { GetPropertiesPanelStateCommand: unanswered },
            });
            boot(host);
            await settle();

            await vi.advanceTimersByTimeAsync(HOST_REPLY_TIMEOUT_MS - 1);
            expect(isCollapsed()).toBe(true);

            await vi.advanceTimersByTimeAsync(1);
            expect(isCollapsed()).toBe(false);
            expect(sentOfType(host, "SetPropertiesPanelStateCommand")).toEqual([]);
        });

        it("focuses a re-shown editor without waiting for the host default", async () => {
            const modeler = makeModeler();
            mocks.createModeler.mockResolvedValue(modeler);
            const host = makeHost({
                file: tagged(),
                replies: {
                    GetPropertiesPanelStateCommand: unanswered,
                    RequestFocusCommand: () => [new TakeFocusQuery()],
                },
                state: { panelVisible: false },
            });
            boot(host);
            await settle();

            expect(isCollapsed()).toBe(true);
            expect(modeler.getService("canvas").focus).toHaveBeenCalledOnce();
        });

        it("keeps and reports a toggle made while the host default is pending", async () => {
            mocks.createModeler.mockResolvedValue(makeModeler());
            const host = makeHost({
                file: tagged(),
                replies: { GetPropertiesPanelStateCommand: unanswered },
            });
            boot(host);
            await settle();

            document.querySelector<HTMLButtonElement>(".panel-header-close")!.click();
            await vi.advanceTimersByTimeAsync(HOST_REPLY_TIMEOUT_MS);

            expect(isCollapsed()).toBe(true);
            expect(host.updateState).toHaveBeenCalledWith({ panelVisible: false });
            expect(sentOfType(host, "SetPropertiesPanelStateCommand")).toEqual([
                expect.objectContaining({ visible: false }),
            ]);
        });

        it("keeps a toggle made during the import even when the host already answered", async () => {
            const modeler = makeModeler();
            const releaseImport = gateFirstImport(modeler);
            mocks.createModeler.mockResolvedValue(modeler);
            const host = makeHost({ file: tagged() });
            boot(host);
            await settle();

            document.querySelector<HTMLButtonElement>(".panel-header-close")!.click();
            releaseImport();
            await settle();

            expect(isCollapsed()).toBe(true);
            expect(host.updateState).toHaveBeenCalledWith({ panelVisible: false });
            expect(sentOfType(host, "SetPropertiesPanelStateCommand")).toEqual([
                expect.objectContaining({ visible: false }),
            ]);
        });
    });

    describe("boot restore chain", () => {
        type RestoringStateManager = Record<
            "restoreSelection" | "restorePanelUiState",
            ReturnType<typeof vi.fn>
        >;
        const stateManager = () =>
            mocks.stateManagerCreated.mock.calls[0][0] as RestoringStateManager;

        // A c8 file: the c7 process-variable publish would add its own 300 ms timer.
        async function bootAwaitingReplies(opts: Parameters<typeof bootstrap>[1] = {}) {
            const modeler = makeModeler();
            mocks.createModeler.mockResolvedValue(modeler);
            boot(
                makeHost({
                    file: tagged("c8"),
                    replies: {
                        GetElementTemplatesCommand: unanswered,
                        GetBpmnModelerSettingCommand: unanswered,
                    },
                }),
                opts,
            );
            await settle();
            return modeler;
        }

        it("restores selection and panel UI only after templates and settings were applied", async () => {
            const modeler = await bootAwaitingReplies();
            expect(stateManager().restoreSelection).not.toHaveBeenCalled();

            dispatch(new ElementTemplatesQuery([], []));
            await settle();
            expect(stateManager().restoreSelection).not.toHaveBeenCalled();

            dispatch(settingsQuery());
            await settle();

            const { restoreSelection, restorePanelUiState } = stateManager();
            expect(firstCall(modeler.setElementTemplates)).toBeLessThan(
                firstCall(restoreSelection),
            );
            expect(firstCall(modeler.setSettings)).toBeLessThan(firstCall(restoreSelection));
            expect(firstCall(restoreSelection)).toBeLessThan(firstCall(restorePanelUiState));
            expect(firstCall(restorePanelUiState)).toBeLessThan(firstCall(mocks.startPersisting));
        });

        it("applies persisted automatic-preview opt-out before restoring selection", async () => {
            await bootAwaitingReplies({ capabilities: undefined });
            const options = mocks.createModeler.mock.calls[0][1];
            const preview = (options.capabilities as ModelerCapabilities).modelNavigation!
                .formPreview!;
            expect(stateManager().restoreSelection).not.toHaveBeenCalled();
            dispatch(new BpmnModelerSettingQuery(settingsQuery().setting, false));
            await settle();
            expect(preview.isAutomaticEnabled!()).toBe(false);
            expect(stateManager().restoreSelection).not.toHaveBeenCalled();
            dispatch(new ElementTemplatesQuery([], []));
            await settle();
            expect(stateManager().restoreSelection).toHaveBeenCalledOnce();
            expect(preview.isAutomaticEnabled!()).toBe(false);
        });

        it.each([
            ["ElementTemplatesQuery", settingsQuery],
            ["BpmnModelerSettingQuery", () => new ElementTemplatesQuery([], [])],
        ])("still starts persisting when the host drops the %s reply", async (_, answered) => {
            await bootAwaitingReplies();
            dispatch(answered());
            await settle();

            await vi.advanceTimersByTimeAsync(HOST_REPLY_TIMEOUT_MS - 1);
            expect(stateManager().restoreSelection).not.toHaveBeenCalled();
            expect(mocks.startPersisting).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(1);
            expect(stateManager().restoreSelection).toHaveBeenCalledOnce();
            expect(mocks.startPersisting).toHaveBeenCalledOnce();
        });
    });

    describe("production defaults", () => {
        beforeEach(() => {
            vi.stubEnv("NODE_ENV", "production");
        });

        afterEach(() => {
            vi.unstubAllEnvs();
        });

        // Mirrors main.ts: no capabilities, clipboard or linting options.
        async function bootLikeMain() {
            mocks.createModeler.mockResolvedValue(makeModeler());
            const host = makeHost({ file: tagged() });
            bootstrap(host as never);
            await settle();
            const options = mocks.createModeler.mock.calls[0][1] as {
                capabilities: Required<ModelerCapabilities>;
                clipboard?: unknown;
            };
            return { host, options };
        }

        it("hands the modeler every protocol port", async () => {
            const { host, options } = await bootLikeMain();

            void options.capabilities.modelNavigation.openReference({ id: "Form_1", kind: "form" });

            expect(Object.keys(options.capabilities).sort()).toEqual([
                "codeLink",
                "definitionSearch",
                "modelNavigation",
                "scripting",
            ]);
            expect(sentOfType(host, "NavigateToReferencedModelCommand")).toEqual([
                expect.objectContaining({ referenceId: "Form_1", referenceKind: "form" }),
            ]);
        });

        it.each([
            ["c8", 1],
            ["c7", 0],
        ] as const)(
            "asks for the form reference status of a %s diagram after the open",
            async (engine, requests) => {
                const modeler = makeModeler();
                const releaseImport = gateFirstImport(modeler);
                mocks.createModeler.mockResolvedValue(modeler);
                const host = makeHost({ file: tagged(engine) });
                bootstrap(host as never);
                await settle();
                expect(sentOfType(host, "GetFormReferenceStatusCommand")).toEqual([]);

                releaseImport();
                await settle();

                expect(sentOfType(host, "GetFormReferenceStatusCommand")).toHaveLength(requests);
            },
        );

        it("keeps the browser clipboard in the development preview", async () => {
            vi.stubEnv("NODE_ENV", "development");

            const { options } = await bootLikeMain();

            expect(options.clipboard).toBeUndefined();
        });
    });

    describe("diff pane", () => {
        const leftPane = () => new BpmnFileQuery("<left />", "c7", "viewer", 1);

        const deliverToSession = (data: unknown): Promise<unknown> =>
            Promise.all(
                (windowAddEventListener.mock.calls as Array<[string, unknown]>)
                    .filter(([type]) => type === "message")
                    .map(([, listener]) =>
                        (listener as (event: MessageEvent) => unknown)(
                            new MessageEvent("message", { data }),
                        ),
                    ),
            );

        it.each([
            ["BpmnModelerSettingQuery", settingsQuery],
            ["ElementTemplatesQuery", () => new ElementTemplatesQuery([], [])],
            ["GetDiagramAsSVGCommand", () => new GetDiagramAsSVGCommand()],
            ["TakeFocusQuery", () => new TakeFocusQuery()],
        ])("ignores %s without an error", async (_type, query) => {
            const host = makeHost({ file: leftPane() });
            boot(host);
            await settle();

            await deliverToSession(query());

            expect(sentOfType(host, "LogErrorCommand")).toEqual([]);
        });

        it("ignores session messages even when the diff view cannot start", async () => {
            document.getElementById("app")!.remove();
            const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
            onTestFinished(() => consoleError.mockRestore());
            const host = makeHost({ file: leftPane() });
            boot(host);
            await settle();

            await deliverToSession(new GetDiagramAsSVGCommand());

            expect(consoleError).toHaveBeenCalledWith("Diff mode: missing #app");
            expect(sentOfType(host, "LogErrorCommand")).toEqual([]);
        });

        it.each([
            ["viewer", "diff"],
            ["merge", "merge"],
        ] as const)("boots a %s pane as a %s pane", async (viewerMode, pane) => {
            const host = makeHost({ file: new BpmnFileQuery("<side />", "c7", viewerMode, 1) });
            boot(host);
            await settle();

            expect(mocks.panesStarted).toEqual([[pane, "<side />"]]);
            expect(document.body.classList.contains("viewer-mode")).toBe(true);
            expect(mocks.createModeler).not.toHaveBeenCalled();
            expect(sentTypes(host)).not.toContain("GetBpmnPluginsCommand");
            expect(sentTypes(host)).not.toContain("RequestFocusCommand");
        });

        it.each(["viewer", "merge"] as const)(
            "hides a %s pane without logging",
            async (viewerMode) => {
                const host = makeHost({ file: new BpmnFileQuery("<side />", "c7", viewerMode, 1) });
                boot(host);
                await settle();

                hidePage();
                await settle();

                expect(sentOfType(host, "LogWarningCommand")).toEqual([]);
            },
        );

        it("drops held replies and follows later language changes without a surface", async () => {
            const host = makeHost({
                replies: {
                    GetBpmnModelerSettingCommand: () => [settingsQuery(), new LanguageQuery("de")],
                },
            });
            boot(host);
            await settle();
            dispatch(leftPane());
            await settle();
            expect(i18n.setLanguage).not.toHaveBeenCalledWith("de");

            dispatch(new LanguageQuery("fr"));
            await settle();

            expect(i18n.getLocale()).toBe("fr");
            expect(sentTypes(host)).not.toContain("LogErrorCommand");
            expect(sentTypes(host)).not.toContain("GetBpmnPluginsCommand");
            expect(mocks.createViewer).not.toHaveBeenCalled();
            expect(mocks.createDesigner).not.toHaveBeenCalled();
            expect(mocks.createModeler).not.toHaveBeenCalled();
            expect(mocks.stateManagerCreated).not.toHaveBeenCalled();
        });
    });
});
