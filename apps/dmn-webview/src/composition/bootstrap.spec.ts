import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HOST_REPLY_TIMEOUT_MS, IMPORT_THROTTLE_MIN_MS } from "@miragon/bpmn-modeler-editor-chrome";
import {
    DmnFileQuery,
    DmnModelerSettingQuery,
    FlushDocumentQuery,
    INITIALLY_COLLAPSED_PANEL_ATTRIBUTE,
    LanguageQuery,
    PropertiesPanelStateQuery,
    ReleaseDocumentFlushQuery,
    TakeFocusQuery,
} from "@miragon/bpmn-modeler-shared";
import type { DmnModelerOptions } from "@miragon/dmn-modeler";

import { bootstrap } from "./bootstrap";
import { getHostApi } from "../adapter/out/host";
import type { WebviewState } from "../port/dmnHost";

const mocks = vi.hoisted(() => {
    const handle = {
        loadDiagram: vi.fn(async (_xml: string) => ({ warnings: [] })),
        exportDiagram: vi.fn(async () => "<saved />"),
        getActiveView: vi.fn(),
        getViews: vi.fn(() => []),
        openView: vi.fn(async () => ({ warnings: [] })),
        isDrdViewActive: vi.fn(() => true),
        focusCanvas: vi.fn(),
        isCanvasFocused: vi.fn(() => true),
        setTheme: vi.fn(),
        setContrast: vi.fn(),
        setLocale: vi.fn(async (_locale: string) => undefined),
        hasPendingInput: vi.fn(() => false),
        flushPendingInput: vi.fn(),
        destroy: vi.fn(),
        getService: vi.fn(),
    };
    return {
        handle,
        createModeler: vi.fn(
            async (_container: HTMLElement, _options: DmnModelerOptions) => handle,
        ),
        installCanvasAutoFocus: vi.fn((_options: { focusCanvas(): void }) => () => undefined),
        setLanguage: vi.fn(),
        getLocale: vi.fn(() => "en"),
    };
});

vi.mock("@miragon/dmn-modeler", () => ({ createModeler: mocks.createModeler }));

vi.mock("@miragon/bpmn-modeler-i18n", () => ({
    i18n: {
        translate: (text: string) => text,
        onChange: vi.fn(() => () => undefined),
        setLanguage: mocks.setLanguage,
        getLocale: mocks.getLocale,
    },
}));

vi.mock("@miragon/bpmn-modeler-editor-chrome", async () => {
    const actual = await vi.importActual<typeof import("@miragon/bpmn-modeler-editor-chrome")>(
        "@miragon/bpmn-modeler-editor-chrome",
    );
    return {
        ...actual,
        installCanvasAutoFocus: mocks.installCanvasAutoFocus,
    };
});

interface PostedMessage {
    type: string;
    content?: string;
    documentRevision?: number;
    message?: string;
    stack?: string;
    token?: number;
    status?: string;
    visible?: boolean;
}

type Replies = Record<string, () => unknown>;

const defaultReplies: Replies = {
    GetDmnFileCommand: () => new DmnFileQuery("<initial />", 7),
    GetPropertiesPanelStateCommand: () => new PropertiesPanelStateQuery(true),
    GetDmnModelerSettingCommand: () => new DmnModelerSettingQuery({ colorTheme: "automatic" }),
};

const startedSessions: Array<() => void> = [];

function startSession(...args: Parameters<typeof bootstrap>): () => void {
    const stop = bootstrap(...args);
    startedSessions.push(stop);
    return stop;
}

function dispatch(data: unknown): void {
    window.dispatchEvent(new MessageEvent("message", { data }));
}

function renderShell(): void {
    document.body.innerHTML = `<div id="app"></div>`;
}

const press = (key: string, shiftKey = false) =>
    document.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey }));

/** Renders one panel group into the properties panel's parent as the modeler is created. */
function renderPanelGroupOnCreate(open: boolean): () => HTMLElement {
    let header: HTMLElement | undefined;
    mocks.createModeler.mockImplementationOnce(async (_container, options) => {
        const parent = options.propertiesPanel!.parent as HTMLElement;
        parent.innerHTML = `
            <div class="bio-properties-panel-scroll-container">
                <div class="bio-properties-panel-group">
                    <div class="bio-properties-panel-group-header${open ? " open" : ""}"></div>
                </div>
            </div>
        `;
        header = parent.querySelector<HTMLElement>(".bio-properties-panel-group-header")!;
        header.addEventListener("click", () => header!.classList.toggle("open"));
        return mocks.handle;
    });
    return () => header!;
}

async function startBootstrap({
    savedState,
    replies = defaultReplies,
}: { savedState?: WebviewState; replies?: Replies } = {}) {
    const posted: PostedMessage[] = [];
    const host = {
        postMessage: vi.fn((message: PostedMessage) => {
            posted.push(message);
            const reply = replies[message.type];
            if (reply) {
                queueMicrotask(() => dispatch(reply()));
            }
        }),
        getState: vi.fn(() => savedState),
        setState: vi.fn(),
        updateState: vi.fn(),
    };
    const stop = startSession(host as never);
    return {
        host,
        posted,
        stop,
        ofType: (type: string) => posted.filter((message) => message.type === type),
        options: () => mocks.createModeler.mock.calls[0][1],
    };
}

// Flushes promise chains without firing the pending debounce and reply-timeout timers.
const settle = () => vi.advanceTimersByTimeAsync(0);

async function startReady(options: Parameters<typeof startBootstrap>[0] = {}) {
    const readyBefore = mocks.installCanvasAutoFocus.mock.calls.length;
    const session = await startBootstrap(options);
    await settle();
    expect(mocks.installCanvasAutoFocus).toHaveBeenCalledTimes(readyBefore + 1);
    return session;
}

describe("DMN bootstrap", () => {
    let windowAddEventListener: ReturnType<typeof vi.spyOn>;
    let documentAddEventListener: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        windowAddEventListener = vi.spyOn(window, "addEventListener");
        documentAddEventListener = vi.spyOn(document, "addEventListener");
        vi.useFakeTimers();
        document.body.className = "";
        renderShell();
        Object.defineProperty(document, "readyState", { value: "complete", configurable: true });
    });

    afterEach(() => {
        for (const stop of startedSessions.splice(0)) {
            stop();
        }
        for (const [type, listener, options] of windowAddEventListener.mock.calls) {
            window.removeEventListener(type, listener as EventListener, options);
        }
        for (const [type, listener, options] of documentAddEventListener.mock.calls) {
            document.removeEventListener(type, listener as EventListener, options);
        }
        vi.useRealTimers();
        vi.resetAllMocks();
        vi.restoreAllMocks();
        Object.defineProperty(document, "visibilityState", {
            value: "visible",
            configurable: true,
        });
        document.body.inert = false;
        document.body.innerHTML = "";
    });

    it("adapts facade callbacks, authoritative updates, flushes, warnings, and shortcuts", async () => {
        const { host, posted, options } = await startBootstrap();
        await settle();

        expect(mocks.handle.loadDiagram).toHaveBeenCalledWith("<initial />");
        const canvas = document.querySelector("#app #js-canvas");
        const panelMount = document.querySelector("#js-properties-panel > .panel-mount");
        expect(mocks.createModeler).toHaveBeenCalledWith(
            canvas,
            expect.objectContaining({ propertiesPanel: { parent: panelMount }, theme: "light" }),
        );
        // The host adapter scoped the page on `<html>` off the (light) VS Code signal.
        expect(document.documentElement.getAttribute("data-dmn-theme")).toBe("light");

        options().onWarning?.("recovered warning");
        expect(posted).toContainEqual(
            expect.objectContaining({ type: "LogWarningCommand", message: "recovered warning" }),
        );

        press("p");
        expect(mocks.handle.isCanvasFocused).toHaveBeenCalledOnce();
        press("P", true);
        expect(document.getElementById("js-properties-panel")!.classList).toContain("collapsed");
        press("P", true);
        expect(mocks.handle.isDrdViewActive).toHaveBeenCalledTimes(3);

        expect(mocks.installCanvasAutoFocus).toHaveBeenCalledOnce();
        mocks.installCanvasAutoFocus.mock.calls[0][0].focusCanvas();
        expect(mocks.handle.focusCanvas).toHaveBeenCalledOnce();

        expect(posted).toContainEqual(expect.objectContaining({ type: "RequestFocusCommand" }));
        dispatch({ type: "TakeFocusQuery" });
        await settle();
        expect(mocks.handle.focusCanvas).toHaveBeenCalledTimes(2);

        // An edit made just before a host update goes out at the revision it was made against.
        options().onContentChanged?.();
        dispatch({ type: "DmnFileQuery", content: "<host-update />", documentRevision: 8 });
        await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
        expect(mocks.handle.loadDiagram).toHaveBeenCalledWith("<host-update />");
        expect(posted.filter((message) => message.type === "SyncDocumentCommand")).toEqual([
            expect.objectContaining({ documentRevision: 7 }),
        ]);

        mocks.handle.exportDiagram.mockResolvedValueOnce("<edited-after-host />");
        options().onContentChanged?.();
        await vi.advanceTimersByTimeAsync(0);
        expect(posted).toContainEqual(
            expect.objectContaining({
                type: "SyncDocumentCommand",
                content: "<edited-after-host />",
                documentRevision: 8,
            }),
        );

        // A save sends the sync it owes ahead of its own export of the same text.
        mocks.handle.exportDiagram
            .mockResolvedValueOnce("<flush />")
            .mockResolvedValueOnce("<flush />");
        options().onContentChanged?.();
        dispatch({ type: "FlushDocumentQuery", token: 41, exportWhenEdited: true });
        await settle();
        expect(posted.slice(-2)).toEqual([
            expect.objectContaining({ type: "SyncDocumentCommand", content: "<flush />" }),
            expect.objectContaining({
                type: "DocumentFlushedCommand",
                token: 41,
                content: "<flush />",
            }),
        ]);

        // A forced colorTheme setting drives the instance's live setTheme.
        mocks.handle.setTheme.mockClear();
        dispatch({ type: "DmnModelerSettingQuery", setting: { colorTheme: "light" } });
        await settle();
        expect(mocks.handle.setTheme).toHaveBeenCalledWith("light");

        // Back in automatic, a VS Code dark body class re-themes the open editor.
        dispatch({ type: "DmnModelerSettingQuery", setting: { colorTheme: "automatic" } });
        document.body.classList.add("vscode-dark");
        await settle();
        expect(mocks.handle.setTheme).toHaveBeenCalledWith("dark");
        document.body.classList.remove("vscode-dark");

        // A LanguageQuery routes to the handle, which owns the resolved-locale
        // guard and the active-view re-open.
        dispatch({ type: "LanguageQuery", locale: "de" });
        await settle();
        expect(mocks.handle.setLocale).toHaveBeenCalledWith("de");
        expect(host.postMessage).not.toHaveBeenCalledWith(
            expect.objectContaining({ type: "LogErrorCommand" }),
        );
    });

    it("seeds a forced theme and locale from bootstrap opts", async () => {
        const host = {
            postMessage: vi.fn(),
            getState: () => undefined,
            setState: vi.fn(),
            updateState: vi.fn(),
        };

        startSession(host as never, { theme: "dark", locale: "de" });
        await settle();

        // The forced dark mode reaches the instance before any settings reply,
        // and the locale is seeded before the modeler renders.
        expect(mocks.handle.setTheme).toHaveBeenCalledWith("dark");
        expect(mocks.setLanguage).toHaveBeenCalledWith("de");
    });

    it("follows the IDE's high contrast on the modeler and the page", async () => {
        const host = {
            postMessage: vi.fn(),
            getState: () => undefined,
            setState: vi.fn(),
            updateState: vi.fn(),
        };

        startSession(host as never);
        await settle();
        document.body.classList.add("vscode-high-contrast");
        await settle();

        expect(mocks.handle.setContrast).toHaveBeenLastCalledWith("high");
        expect(document.documentElement.getAttribute("data-dmn-contrast")).toBe("high");
        document.body.classList.remove("vscode-high-contrast");
        await settle();
        expect(document.documentElement.hasAttribute("data-dmn-contrast")).toBe(false);
    });

    it("forwards injected additionalModules to createModeler", async () => {
        const host = {
            postMessage: vi.fn(),
            getState: () => undefined,
            setState: vi.fn(),
            updateState: vi.fn(),
        };

        const drdRecorder = { id: "recorder" };
        startSession(host as never, { additionalModules: { drd: [drdRecorder] } });
        await settle();

        expect(mocks.createModeler).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ additionalModules: { drd: [drdRecorder] } }),
        );
    });

    it("waits for the page load before creating the modeler", async () => {
        Object.defineProperty(document, "readyState", { value: "loading", configurable: true });
        await startBootstrap();
        await settle();

        expect(mocks.createModeler).not.toHaveBeenCalled();

        window.dispatchEvent(new Event("load"));
        await settle();

        expect(mocks.createModeler).toHaveBeenCalledOnce();
    });

    it("keeps the zoom chords from the host's window until stopped", async () => {
        const { stop } = await startBootstrap();
        const chord = () =>
            new KeyboardEvent("keydown", {
                key: "+",
                code: "Equal",
                ctrlKey: true,
                bubbles: true,
                cancelable: true,
            });

        const swallowed = chord();
        document.body.dispatchEvent(swallowed);
        stop();
        const passed = chord();
        document.body.dispatchEvent(passed);

        expect(swallowed.defaultPrevented).toBe(true);
        expect(passed.defaultPrevented).toBe(false);
    });

    it("forwards uncaught errors to the host log", async () => {
        const { ofType } = await startBootstrap();

        window.dispatchEvent(
            new ErrorEvent("error", { message: "boom", error: new Error("boom") }),
        );
        await vi.advanceTimersByTimeAsync(0);

        expect(ofType("LogErrorCommand")).toContainEqual(
            expect.objectContaining({ message: "Unhandled error: boom" }),
        );
    });

    it("keeps two bootstraps in one module instance on their own documents, revisions and hosts", async () => {
        const secondModeler = {
            ...mocks.handle,
            loadDiagram: vi.fn(async (_xml: string) => ({ warnings: [] })),
            exportDiagram: vi.fn(async () => "<second-edit />"),
        };
        const first = await startReady();
        mocks.createModeler.mockResolvedValueOnce(secondModeler);

        const second = await startReady({
            replies: {
                ...defaultReplies,
                GetDmnFileCommand: () => new DmnFileQuery("<second />", 1),
            },
        });

        expect(secondModeler.loadDiagram).toHaveBeenCalledWith("<second />");
        expect(second.ofType("GetDmnFileCommand")).toHaveLength(1);

        dispatch(new DmnFileQuery("<second-update />", 2));
        await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
        expect(secondModeler.loadDiagram).toHaveBeenCalledWith("<second-update />");
        expect(mocks.handle.loadDiagram).not.toHaveBeenCalledWith("<second-update />");

        mocks.createModeler.mock.calls[0][1].onContentChanged?.();
        mocks.createModeler.mock.calls[1][1].onContentChanged?.();
        await vi.advanceTimersByTimeAsync(0);

        expect(first.ofType("SyncDocumentCommand")).toEqual([
            expect.objectContaining({ content: "<saved />", documentRevision: 7 }),
        ]);
        expect(second.ofType("SyncDocumentCommand")).toEqual([
            expect.objectContaining({ content: "<second-edit />", documentRevision: 2 }),
        ]);
    });

    describe("focus on open", () => {
        function gateInitialImport(): () => void {
            let releaseImport!: () => void;
            mocks.handle.loadDiagram.mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        releaseImport = () => resolve({ warnings: [] });
                    }),
            );
            return () => releaseImport();
        }

        it("asks for focus while the diagram imports and focuses the canvas once it is ready", async () => {
            const releaseImport = gateInitialImport();
            const { ofType } = await startBootstrap();
            await settle();
            expect(ofType("RequestFocusCommand")).toHaveLength(1);
            dispatch({ type: "TakeFocusQuery" });
            await settle();
            expect(mocks.handle.focusCanvas).not.toHaveBeenCalled();

            releaseImport();
            await settle();

            expect(mocks.handle.focusCanvas).toHaveBeenCalledOnce();
        });

        it("leaves the focus with a palette opened while the diagram imports", async () => {
            const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
            const releaseImport = gateInitialImport();
            await startBootstrap();
            await settle();
            dispatch({ type: "TakeFocusQuery" });
            await settle();

            hasFocus.mockReturnValue(false);
            window.dispatchEvent(new FocusEvent("blur"));
            releaseImport();
            await settle();

            expect(mocks.handle.focusCanvas).not.toHaveBeenCalled();
        });
    });

    describe("undo and redo the host asks for", () => {
        // The IDE consumes Ctrl+Z / Ctrl+Y before they reach the page, so it asks through the page's hook.
        const commandStack = { undo: vi.fn(), redo: vi.fn() };

        it.each(["undo", "redo"] as const)(
            "runs %s on the command stack of the active view",
            async (action) => {
                mocks.handle.getActiveView.mockReturnValue({ type: "drd" });
                mocks.handle.getService.mockReturnValue(commandStack);
                await startReady();

                window.__modelerTriggerEditorAction!(action);

                expect(mocks.handle.getService).toHaveBeenCalledWith("commandStack");
                expect(commandStack[action]).toHaveBeenCalledOnce();
            },
        );

        // dmn-js answers `null` once an import failed and `undefined` before the first one.
        it.each([undefined, null])("does nothing while no view is open (%s)", async (noView) => {
            mocks.handle.getActiveView.mockReturnValue(noView);
            await startReady();

            window.__modelerTriggerEditorAction!("undo");

            expect(mocks.handle.getService).not.toHaveBeenCalled();
        });

        describe("while a text field holds the caret", () => {
            const execCommand = vi.fn<(commandId: string) => boolean>();

            beforeEach(() => {
                document.execCommand = execCommand as unknown as typeof document.execCommand;
            });

            function focusIn(parent: HTMLElement, tag: "div" | "input"): void {
                const field = document.createElement(tag);
                if (tag === "div") {
                    field.contentEditable = "true";
                    field.tabIndex = 0;
                }
                parent.appendChild(field);
                field.focus();
            }

            it.each(["decisionTable", "literalExpression"])(
                "undoes the model of a %s view, as its own keyboard handling does",
                async (type) => {
                    mocks.handle.getActiveView.mockReturnValue({ type });
                    mocks.handle.getService.mockReturnValue(commandStack);
                    await startReady();
                    focusIn(mocks.createModeler.mock.calls[0][0], "div");

                    window.__modelerTriggerEditorAction!("undo");

                    expect(commandStack.undo).toHaveBeenCalledOnce();
                    expect(execCommand).not.toHaveBeenCalled();
                },
            );

            it("leaves the label editor of the diagram to the browser's text undo", async () => {
                mocks.handle.getActiveView.mockReturnValue({ type: "drd" });
                mocks.handle.getService.mockReturnValue(commandStack);
                await startReady();
                focusIn(mocks.createModeler.mock.calls[0][0], "div");

                window.__modelerTriggerEditorAction!("undo");

                expect(execCommand).toHaveBeenCalledWith("undo");
                expect(commandStack.undo).not.toHaveBeenCalled();
            });

            it("leaves a field of the properties panel to the browser's text undo in every view", async () => {
                mocks.handle.getActiveView.mockReturnValue({ type: "decisionTable" });
                mocks.handle.getService.mockReturnValue(commandStack);
                await startReady();
                focusIn(
                    mocks.createModeler.mock.calls[0][1].propertiesPanel!.parent as HTMLElement,
                    "input",
                );

                window.__modelerTriggerEditorAction!("redo");

                expect(execCommand).toHaveBeenCalledWith("redo");
                expect(commandStack.redo).not.toHaveBeenCalled();
            });
        });

        it("takes the hook away when the session stops", async () => {
            const { stop } = await startReady();
            expect(window.__modelerTriggerEditorAction).toBeTypeOf("function");

            stop();

            expect(window.__modelerTriggerEditorAction).toBeUndefined();
        });
    });

    describe("stopping a session", () => {
        it("stops reacting to the host and the page", async () => {
            const pageTheme = () => document.documentElement.getAttribute("data-dmn-theme");
            const { posted, options, stop } = await startReady();
            document.body.classList.add("vscode-dark");
            await settle();
            expect(pageTheme()).toBe("dark");
            options().onContentChanged?.();
            const postedBeforeStop = posted.length;

            stop();
            dispatch(new DmnFileQuery("<after-stop />", 9));
            dispatch(new FlushDocumentQuery(12));
            dispatch(new DmnModelerSettingQuery({ colorTheme: "light" }));
            Object.defineProperty(document, "visibilityState", {
                value: "hidden",
                configurable: true,
            });
            document.dispatchEvent(new Event("visibilitychange"));
            window.dispatchEvent(new ErrorEvent("error", { message: "late" }));
            document.body.classList.remove("vscode-dark");
            await vi.runAllTimersAsync();

            expect(posted).toHaveLength(postedBeforeStop);
            expect(mocks.handle.loadDiagram).not.toHaveBeenCalledWith("<after-stop />");
            expect(mocks.handle.exportDiagram).not.toHaveBeenCalled();
            expect(pageTheme()).toBe("dark");
        });

        it("destroys the modeler and the resizer, unlocks a flush, and detaches the canvas shortcuts", async () => {
            const removeCanvasAutoFocus = vi.fn();
            mocks.installCanvasAutoFocus.mockReturnValue(removeCanvasAutoFocus);
            const { ofType, stop } = await startReady();
            dispatch(new FlushDocumentQuery(4, true, true));
            await settle();
            expect(ofType("DocumentFlushedCommand")).toHaveLength(1);
            expect(document.body.inert).toBe(true);

            stop();

            expect(mocks.handle.destroy).toHaveBeenCalledOnce();
            expect(document.body.inert).toBe(false);
            expect(removeCanvasAutoFocus).toHaveBeenCalledOnce();
            document.querySelector<HTMLButtonElement>(".panel-header-close")!.click();
            press("P", true);
            expect(document.getElementById("js-properties-panel")!.classList).not.toContain(
                "collapsed",
            );
        });

        it("drops an export that finishes after the stop", async () => {
            const { ofType, options, stop } = await startReady();
            let finishExport!: (xml: string) => void;
            mocks.handle.exportDiagram.mockImplementationOnce(
                () => new Promise<string>((resolve) => (finishExport = resolve)),
            );
            options().onContentChanged?.();
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.handle.exportDiagram).toHaveBeenCalledOnce();

            stop();
            finishExport("<late-edit />");
            await settle();

            expect(ofType("SyncDocumentCommand")).toHaveLength(0);
        });

        it("destroys a modeler that finishes creating after the stop", async () => {
            let finishCreating!: () => void;
            mocks.createModeler.mockImplementationOnce(
                () => new Promise((resolve) => (finishCreating = () => resolve(mocks.handle))),
            );
            const { ofType, stop } = await startBootstrap();
            await settle();
            expect(mocks.createModeler).toHaveBeenCalledOnce();

            stop();
            finishCreating();
            await settle();

            expect(mocks.handle.destroy).toHaveBeenCalledOnce();
            expect(ofType("GetDmnFileCommand")).toHaveLength(0);
            expect(window.__modelerTriggerEditorAction).toBeUndefined();
        });

        it("skips the restore when stopped while waiting for the host settings", async () => {
            const { GetDmnModelerSettingCommand: _, ...withoutSettings } = defaultReplies;
            const { stop } = await startBootstrap({ replies: withoutSettings });
            await settle();
            expect(mocks.handle.loadDiagram).toHaveBeenCalledWith("<initial />");

            stop();
            await vi.advanceTimersByTimeAsync(HOST_REPLY_TIMEOUT_MS);

            expect(mocks.installCanvasAutoFocus).not.toHaveBeenCalled();
        });

        it("never starts when stopped before the page loaded", async () => {
            Object.defineProperty(document, "readyState", { value: "loading", configurable: true });
            const { stop } = await startBootstrap();

            stop();
            window.dispatchEvent(new Event("load"));
            await settle();

            expect(mocks.createModeler).not.toHaveBeenCalled();
        });
    });

    describe("document flush on close", () => {
        it("locks the editor, drains the pending edit, and unlocks on release", async () => {
            const { posted, options } = await startReady();
            mocks.handle.exportDiagram.mockResolvedValue("<edited />");

            options().onContentChanged?.();
            dispatch(new FlushDocumentQuery(5, true));
            await settle();

            const types = posted.map((message) => message.type);
            expect(types).toContain("DocumentFlushedCommand");
            expect(types.indexOf("SyncDocumentCommand")).toBeLessThan(
                types.indexOf("DocumentFlushedCommand"),
            );
            expect(posted.at(-1)).toMatchObject({
                token: 5,
                status: "flushed",
                content: "<edited />",
                documentRevision: 7,
            });
            expect(document.body.inert).toBe(true);

            dispatch(new ReleaseDocumentFlushQuery(5));
            await settle();

            expect(document.body.inert).toBe(false);
        });

        it("keeps an editor that was already inert locked after the release", async () => {
            const { ofType } = await startReady();
            document.body.inert = true;

            dispatch(new FlushDocumentQuery(6, true, true));
            await settle();
            expect(ofType("DocumentFlushedCommand")).toHaveLength(1);
            dispatch(new ReleaseDocumentFlushQuery(6));
            await settle();

            expect(document.body.inert).toBe(true);
        });

        it("sends an edit once, whether the hide or its own task sends it", async () => {
            const { ofType, options } = await startReady();

            options().onContentChanged?.();
            Object.defineProperty(document, "visibilityState", {
                value: "hidden",
                configurable: true,
            });
            document.dispatchEvent(new Event("visibilitychange"));
            await settle();

            expect(ofType("SyncDocumentCommand")).toHaveLength(1);
        });
    });

    describe("host document updates", () => {
        it("reports an unreadable initial document and still finishes starting", async () => {
            mocks.handle.loadDiagram.mockRejectedValueOnce(new Error("not DMN"));

            const { ofType } = await startReady();

            expect(ofType("LogErrorCommand")).toContainEqual(
                expect.objectContaining({ message: "Unable to open XML not DMN" }),
            );
        });

        it("finishes starting when a host update fails while the first import runs", async () => {
            let releaseInitialImport!: () => void;
            const initialImport = new Promise<void>((resolve) => {
                releaseInitialImport = resolve;
            });
            mocks.handle.loadDiagram.mockImplementation(async (xml: string) => {
                if (xml === "<initial />") await initialImport;
                if (xml === "<broken />") throw new Error("broken host xml");
                return { warnings: [] };
            });
            const { ofType } = await startBootstrap();
            await settle();
            expect(mocks.handle.loadDiagram).toHaveBeenCalledWith("<initial />");

            dispatch(new DmnFileQuery("<broken />", 8));
            releaseInitialImport();
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);

            expect(mocks.installCanvasAutoFocus).toHaveBeenCalledOnce();
            expect(ofType("LogErrorCommand")).toContainEqual(
                expect.objectContaining({
                    message: "Something went wrong when receiving the message broken host xml",
                }),
            );
            dispatch(new FlushDocumentQuery(3));
            await settle();
            expect(ofType("DocumentFlushedCommand")).toContainEqual(
                expect.objectContaining({ token: 3, status: "clean" }),
            );
        });

        it("ignores a host document older than the one already shown", async () => {
            await startReady();

            dispatch(new DmnFileQuery("<stale />", 5));
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);

            expect(mocks.handle.loadDiagram).not.toHaveBeenCalledWith("<stale />");
        });

        it("sends an export a host update overtook, at the revision it was made against", async () => {
            const { ofType, options } = await startReady();
            let finishExport!: (xml: string) => void;
            mocks.handle.exportDiagram.mockImplementationOnce(
                () => new Promise<string>((resolve) => (finishExport = resolve)),
            );

            options().onContentChanged?.();
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.handle.exportDiagram).toHaveBeenCalledOnce();
            dispatch(new DmnFileQuery("<host-update />", 8));
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
            expect(mocks.handle.loadDiagram).toHaveBeenCalledWith("<host-update />");
            finishExport("<stale-edit />");
            await settle();

            expect(ofType("SyncDocumentCommand")).toEqual([
                expect.objectContaining({ content: "<stale-edit />", documentRevision: 7 }),
            ]);
        });

        it("sends an edit in the task of its change, without a timer", async () => {
            const { ofType, options } = await startReady();

            options().onContentChanged?.();
            for (let turn = 0; turn < 10; turn++) await Promise.resolve();

            expect(ofType("SyncDocumentCommand")).toEqual([
                expect.objectContaining({ content: "<saved />", documentRevision: 7 }),
            ]);
        });

        it("imports a host update on arrival and throttles a stream to the newest", async () => {
            await startReady();

            dispatch(new DmnFileQuery("<first />", 8));
            await settle();
            expect(mocks.handle.loadDiagram).toHaveBeenLastCalledWith("<first />");
            dispatch(new DmnFileQuery("<second />", 9));
            dispatch(new DmnFileQuery("<third />", 10));
            await settle();
            expect(mocks.handle.loadDiagram).toHaveBeenLastCalledWith("<first />");
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);

            expect(mocks.handle.loadDiagram).toHaveBeenLastCalledWith("<third />");
            expect(mocks.handle.loadDiagram).not.toHaveBeenCalledWith("<second />");
        });

        it("loads nothing for an empty document but still tracks its revision", async () => {
            const { ofType, options } = await startReady({
                replies: { ...defaultReplies, GetDmnFileCommand: () => new DmnFileQuery("", 3) },
            });

            dispatch(new DmnFileQuery("", 4));
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
            options().onContentChanged?.();
            await vi.advanceTimersByTimeAsync(0);

            expect(ofType("SyncDocumentCommand")).toEqual([
                expect.objectContaining({ content: "<saved />", documentRevision: 4 }),
            ]);
            expect(mocks.handle.loadDiagram).not.toHaveBeenCalled();
        });

        it("reports a failed outbound sync", async () => {
            const { ofType, options } = await startReady();
            mocks.handle.exportDiagram.mockRejectedValueOnce(new Error("export broke"));

            options().onContentChanged?.();
            await vi.advanceTimersByTimeAsync(0);

            expect(ofType("LogErrorCommand")).toContainEqual(
                expect.objectContaining({
                    message: "Failed to sync diagram changes: export broke",
                }),
            );
        });

        it("reports a language the modeler could not switch to", async () => {
            const { ofType } = await startReady();
            mocks.handle.setLocale.mockRejectedValueOnce(new Error("no such locale"));

            dispatch(new LanguageQuery("xx"));
            await settle();

            expect(ofType("LogErrorCommand")).toContainEqual(
                expect.objectContaining({ message: "Failed to set language: no such locale" }),
            );
        });
    });

    describe("in the serve preview", () => {
        afterEach(() => {
            vi.unstubAllEnvs();
        });

        it("syncs an edit to the development host without logging an error", async () => {
            vi.stubEnv("NODE_ENV", "development");
            vi.spyOn(console, "debug").mockImplementation(() => undefined);
            const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
            const previewHost = getHostApi();
            const postMessage = vi.spyOn(previewHost, "postMessage");

            startSession(previewHost);
            await settle();
            expect(postMessage).toHaveBeenCalledWith(
                expect.objectContaining({ type: "RequestFocusCommand" }),
            );
            mocks.createModeler.mock.calls[0][1].onContentChanged?.();
            await vi.advanceTimersByTimeAsync(0);

            expect(postMessage).toHaveBeenCalledWith(
                expect.objectContaining({ type: "SyncDocumentCommand", content: "<saved />" }),
            );
            expect(consoleError).not.toHaveBeenCalled();
        });
    });

    describe("properties panel", () => {
        const panel = () => document.getElementById("js-properties-panel")!;
        const isCollapsed = () => panel().classList.contains("collapsed");

        it("hides the panel and its resizer outside the DRD, where it stays empty", async () => {
            const { options } = await startReady();
            const resizer = document.getElementById("js-panel-resizer")!;
            const showView = (type: string) =>
                options().onViewChanged?.({ views: [], activeView: { type } } as never);

            showView("decisionTable");
            expect([panel().hidden, resizer.hidden]).toEqual([true, true]);

            showView("drd");
            expect([panel().hidden, resizer.hidden]).toEqual([false, false]);
        });

        it("applies the editor's saved visibility instead of the host default", async () => {
            const { ofType } = await startReady({ savedState: { panelVisible: false } });

            expect(isCollapsed()).toBe(true);
            expect(ofType("SetPropertiesPanelStateCommand")).toEqual([]);
        });

        it("applies the host default to a new editor without reporting it back", async () => {
            const { host, ofType } = await startReady({
                replies: {
                    ...defaultReplies,
                    GetPropertiesPanelStateCommand: () => new PropertiesPanelStateQuery(false),
                },
            });

            expect(isCollapsed()).toBe(true);
            expect(ofType("SetPropertiesPanelStateCommand")).toEqual([]);
            expect(host.updateState).not.toHaveBeenCalledWith({ panelVisible: false });
        });

        it("opens a pre-collapsed panel without reporting it when the host never answers", async () => {
            document.getElementById("app")!.setAttribute(INITIALLY_COLLAPSED_PANEL_ATTRIBUTE, "");
            const { GetPropertiesPanelStateCommand: _, ...withoutPanelState } = defaultReplies;
            const { ofType } = await startBootstrap({ replies: withoutPanelState });
            await settle();

            await vi.advanceTimersByTimeAsync(HOST_REPLY_TIMEOUT_MS - 1);
            expect(isCollapsed()).toBe(true);

            await vi.advanceTimersByTimeAsync(1);
            expect(isCollapsed()).toBe(false);
            expect(ofType("SetPropertiesPanelStateCommand")).toEqual([]);
            expect(mocks.installCanvasAutoFocus).toHaveBeenCalledOnce();
        });

        it("persists a toggle per editor and as the new host default", async () => {
            const { host, ofType } = await startReady();

            document.querySelector<HTMLButtonElement>(".panel-header-close")!.click();

            expect(isCollapsed()).toBe(true);
            expect(host.updateState).toHaveBeenCalledWith({ panelVisible: false });
            expect(ofType("SetPropertiesPanelStateCommand")).toEqual([
                expect.objectContaining({ visible: false }),
            ]);
        });

        it("opens the panel at the editor's saved width", async () => {
            await startReady({ savedState: { panelWidth: 720 } });

            expect(panel().style.width).toBe("720px");
        });

        it("persists a dragged width per editor", async () => {
            const { host } = await startReady();
            const resizer = document.getElementById("js-panel-resizer")!;

            resizer.dispatchEvent(new MouseEvent("mousedown", { clientX: 1000, bubbles: true }));
            document.dispatchEvent(new MouseEvent("mousemove", { clientX: 400 }));
            document.dispatchEvent(new MouseEvent("mouseup"));

            expect(host.updateState).toHaveBeenCalledWith({ panelWidth: 600 });
        });

        it("focuses a re-shown editor without waiting for the host default", async () => {
            const { GetPropertiesPanelStateCommand: _, ...withoutPanelState } = defaultReplies;
            await startBootstrap({
                savedState: { panelVisible: false },
                replies: { ...withoutPanelState, RequestFocusCommand: () => new TakeFocusQuery() },
            });
            await settle();

            expect(isCollapsed()).toBe(true);
            expect(mocks.handle.focusCanvas).toHaveBeenCalledOnce();
        });

        it("keeps and reports a toggle made while the host default is pending", async () => {
            const { GetPropertiesPanelStateCommand: _, ...withoutPanelState } = defaultReplies;
            const { host, ofType } = await startBootstrap({ replies: withoutPanelState });
            await settle();

            document.querySelector<HTMLButtonElement>(".panel-header-close")!.click();
            await vi.advanceTimersByTimeAsync(HOST_REPLY_TIMEOUT_MS);

            expect(isCollapsed()).toBe(true);
            expect(host.updateState).toHaveBeenCalledWith({ panelVisible: false });
            expect(ofType("SetPropertiesPanelStateCommand")).toEqual([
                expect.objectContaining({ visible: false }),
            ]);
        });

        it("restores the saved group expansion inside its own panel", async () => {
            const header = renderPanelGroupOnCreate(false);

            await startReady({ savedState: { expandedGroupIndexes: [0] } });
            vi.advanceTimersToNextFrame();

            expect(header().classList.contains("open")).toBe(true);
        });

        it("collapses a default-open group when every group was saved collapsed", async () => {
            const header = renderPanelGroupOnCreate(true);

            await startReady({ savedState: { expandedGroupIndexes: [] } });
            vi.advanceTimersToNextFrame();

            expect(header().classList.contains("open")).toBe(false);
        });
    });
});
