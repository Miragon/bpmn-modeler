import { beforeEach, describe, expect, it, vi } from "vitest";

const applyEditMock = vi.fn();

// `workspace.fs.isWritableFileSystem` decides whether a non-`file:` document may
// be edited: `true` for a writable provider, `false` for a read-only one,
// `undefined` when VS Code knows no provider for the scheme.
const isWritableFileSystemMock = vi.fn<(scheme: string) => boolean | undefined>();

// `WorkspaceEdit.replace` is the only method the subject calls; capturing the
// args lets us assert which range of the document the edit replaces.
const replaceMock = vi.fn();

vi.mock("vscode", () => ({
    workspace: {
        applyEdit: (...args: unknown[]) => applyEditMock(...args),
        fs: { isWritableFileSystem: (scheme: string) => isWritableFileSystemMock(scheme) },
        onDidChangeTextDocument: vi.fn(() => ({ dispose: vi.fn() })),
        onDidChangeConfiguration: vi.fn(),
    },
    WorkspaceEdit: class {
        replace = replaceMock;
    },
    EndOfLine: { LF: 1, CRLF: 2 },
    // Records the two positions, which the fake document reports as offsets.
    Range: class {
        constructor(
            readonly start: unknown,
            readonly end: unknown,
        ) {}
    },
}));

// `create` delegates HTML bootstrapping to this module and stores whatever
// panel it returns; returning the fake panel lets us drive panel state.
let nextPanel: unknown;
vi.mock("./bootstrapWebview", () => ({
    bootstrapWebview: vi.fn(() => nextPanel),
    parkWebview: vi.fn(),
}));

import { EndOfLine, workspace } from "vscode";

import { EditorSessionStore, SettingChange } from "@miragon/bpmn-modeler-core";

import { bootstrapWebview, parkWebview } from "./bootstrapWebview";
import { VsCodeEditorHandle } from "./VsCodeEditorHandle";

interface FakePanel {
    options: { retainContextWhenHidden: boolean };
    visible: boolean;
    active: boolean;
    webview: { postMessage: ReturnType<typeof vi.fn> };
    dispose: ReturnType<typeof vi.fn>;
    onDidChangeViewState: ReturnType<typeof vi.fn>;
}

function makePanel(overrides: Partial<FakePanel> = {}): FakePanel {
    return {
        options: { retainContextWhenHidden: false },
        visible: true,
        active: false,
        webview: { postMessage: vi.fn().mockResolvedValue(true) },
        dispose: vi.fn(),
        onDidChangeViewState: vi.fn(() => ({ dispose: vi.fn() })),
        ...overrides,
    };
}

interface FakeDocument {
    uri: {
        scheme: string;
        authority?: string;
        path: string;
        fsPath: string;
        toString: () => string;
    };
    getText: () => string;
    eol: number;
    positionAt: (offset: number) => { offset: number };
    lineCount: number;
    isDirty: boolean;
    save: ReturnType<typeof vi.fn>;
}

function makeDocument(overrides: Partial<FakeDocument> = {}): FakeDocument {
    const scheme = overrides.uri?.scheme ?? "file";
    return {
        uri: {
            scheme,
            path: "/a.bpmn",
            fsPath: "/a.bpmn",
            toString: () => `${scheme}:/a.bpmn`,
        },
        getText: () => "<old/>",
        eol: EndOfLine.LF,
        positionAt: (offset) => ({ offset }),
        lineCount: 3,
        isDirty: false,
        save: vi.fn().mockResolvedValue(true),
        ...overrides,
    };
}

/**
 * Builds a handle via the real `create` factory while injecting the fake panel
 * the mocked `bootstrapWebview` hands back. Casting to `never` only at the
 * `create` boundary keeps the doubles' inferred types available to assertions.
 */
function createHandle(panel: FakePanel, document: FakeDocument): VsCodeEditorHandle {
    nextPanel = panel;
    return VsCodeEditorHandle.create("bpmn", "editor-1", panel as never, document as never);
}

beforeEach(() => {
    vi.clearAllMocks();
});

function makeSchemeDocument(scheme: string, overrides: Partial<FakeDocument> = {}): FakeDocument {
    return makeDocument({
        uri: { scheme, path: "/a.bpmn", fsPath: "/a.bpmn", toString: () => `${scheme}:/a.bpmn` },
        ...overrides,
    });
}

describe("VsCodeEditorHandle.writeContent", () => {
    it("throws for a read-only file system (git:) without issuing an edit", async () => {
        isWritableFileSystemMock.mockReturnValue(false);
        const handle = createHandle(makePanel(), makeSchemeDocument("git"));

        await expect(handle.writeContent("<new/>")).rejects.toThrow(/git/);
        expect(isWritableFileSystemMock).toHaveBeenCalledWith("git");
        expect(applyEditMock).not.toHaveBeenCalled();
    });

    it("throws for a scheme VS Code knows no file system for (untitled:)", async () => {
        isWritableFileSystemMock.mockReturnValue(undefined);
        const handle = createHandle(makePanel(), makeSchemeDocument("untitled"));

        await expect(handle.writeContent("<new/>")).rejects.toThrow(/untitled/);
        expect(applyEditMock).not.toHaveBeenCalled();
    });

    it("applies an edit to a document on a writable custom file system (a collaborative provider)", async () => {
        isWritableFileSystemMock.mockReturnValue(true);
        applyEditMock.mockResolvedValue(true);
        const document = makeSchemeDocument("bpm-live", { getText: () => "<old/>", lineCount: 3 });
        const handle = createHandle(makePanel(), document);

        const result = await handle.writeContent("<new/>");

        expect(result).toBe("applied");
        expect(isWritableFileSystemMock).toHaveBeenCalledWith("bpm-live");
        expect(replaceMock).toHaveBeenCalledWith(
            document.uri,
            { start: { offset: 1 }, end: { offset: 4 } },
            "new",
        );
    });

    it("never consults the file-system registry for a file: document", async () => {
        applyEditMock.mockResolvedValue(true);
        const handle = createHandle(makePanel(), makeDocument());

        await handle.writeContent("<new/>");

        expect(isWritableFileSystemMock).not.toHaveBeenCalled();
    });

    it("answers unchanged without an edit when content is unchanged", async () => {
        const document = makeDocument({ getText: () => "<same/>" });
        const handle = createHandle(makePanel(), document);

        const result = await handle.writeContent("<same/>");

        expect(result).toBe("unchanged");
        expect(applyEditMock).not.toHaveBeenCalled();
    });

    // A side-by-side text editor keeps its cursor, and undo restores just this change.
    it("replaces only the text that changed and answers applied when VS Code applies it", async () => {
        applyEditMock.mockResolvedValue(true);
        const document = makeDocument({ getText: () => '{\n  "name": "Old"\n}' });
        const handle = createHandle(makePanel(), document);

        const result = await handle.writeContent('{\n  "name": "New"\n}');

        expect(result).toBe("applied");
        expect(applyEditMock).toHaveBeenCalledTimes(1);
        expect(replaceMock).toHaveBeenCalledWith(
            document.uri,
            { start: { offset: 13 }, end: { offset: 16 } },
            "New",
        );
    });

    // VS Code holds a CRLF file with CRLF line breaks, and the page writes LF.
    it("replaces only the text that changed in a CRLF document", async () => {
        applyEditMock.mockResolvedValue(true);
        const document = makeDocument({
            getText: () => '{\r\n  "name": "Old"\r\n}',
            eol: EndOfLine.CRLF,
        });
        const handle = createHandle(makePanel(), document);

        await expect(handle.writeContent('{\n  "name": "New"\n}')).resolves.toBe("applied");

        expect(replaceMock).toHaveBeenCalledWith(
            document.uri,
            { start: { offset: 14 }, end: { offset: 17 } },
            "New",
        );
    });

    it("answers unchanged without an edit when a CRLF document holds the content with other line endings", async () => {
        const document = makeDocument({ getText: () => "<a>\r\n</a>\r\n", eol: EndOfLine.CRLF });
        const handle = createHandle(makePanel(), document);

        await expect(handle.writeContent("<a>\n</a>\n")).resolves.toBe("unchanged");

        expect(applyEditMock).not.toHaveBeenCalled();
    });
});

describe("VsCodeEditorHandle.save", () => {
    it("throws for a scheme without a writable file system (untitled:)", async () => {
        isWritableFileSystemMock.mockReturnValue(undefined);
        const document = makeSchemeDocument("untitled");
        const handle = createHandle(makePanel(), document);

        await expect(handle.save()).rejects.toThrow(/untitled/);
        expect(document.save).not.toHaveBeenCalled();
    });

    it("delegates to document.save on a writable custom file system", async () => {
        isWritableFileSystemMock.mockReturnValue(true);
        const document = makeSchemeDocument("bpm-live");
        const handle = createHandle(makePanel(), document);

        expect(await handle.save()).toBe(true);
        expect(document.save).toHaveBeenCalledTimes(1);
    });

    it("delegates to document.save for a file scheme", async () => {
        const document = makeDocument();
        const handle = createHandle(makePanel(), document);

        const result = await handle.save();

        expect(result).toBe(true);
        expect(document.save).toHaveBeenCalledTimes(1);
    });

    it("reports a clean document as saved when VS Code refuses to save it (read-only)", async () => {
        const document = makeDocument({ isDirty: false, save: vi.fn().mockResolvedValue(false) });
        const handle = createHandle(makePanel(), document);

        expect(await handle.save()).toBe(true);
    });

    it("reports a document that stays dirty after the save as not saved", async () => {
        const document = makeDocument({ isDirty: true, save: vi.fn().mockResolvedValue(false) });
        const handle = createHandle(makePanel(), document);

        expect(await handle.save()).toBe(false);
    });
});

describe("VsCodeEditorHandle.reload", () => {
    it("re-bootstraps the same panel with the session's viewType and visibility", () => {
        const panel = makePanel();
        // Session opened with viewType "bpmn" and the default visibility (true);
        // reload must rebuild the exact same HTML in place.
        const handle = createHandle(panel, makeDocument());
        vi.mocked(bootstrapWebview).mockClear();

        handle.reload();

        expect(bootstrapWebview).toHaveBeenCalledWith(panel, {
            viewType: "bpmn",
            initialPanelVisible: true,
        });
    });
});

describe("VsCodeEditorHandle.park", () => {
    const message = { type: "x" } as never;

    function hiddenRetainedPanel(): FakePanel {
        return makePanel({ options: { retainContextWhenHidden: true }, visible: false });
    }

    /** VS Code fires the view state change to every listener of the panel. */
    function changeViewState(panel: FakePanel, visible: boolean): void {
        panel.visible = visible;
        for (const [listener] of panel.onDidChangeViewState.mock.calls) (listener as () => void)();
    }

    function parkedHandle() {
        const panel = hiddenRetainedPanel();
        const handle = createHandle(panel, makeDocument());
        const parked = handle.park();
        vi.mocked(bootstrapWebview).mockClear();
        return { panel, handle, parked };
    }

    it("blanks a hidden page and reads it unloaded", () => {
        const { panel, handle, parked } = parkedHandle();

        expect(parked).toBe(true);
        expect(parkWebview).toHaveBeenCalledExactlyOnceWith(panel);
        expect(handle.pageVisibility.current()).toBe("unloaded");
    });

    it("rejects a post to a parked page with the unloaded error", async () => {
        const { panel, handle } = parkedHandle();

        await expect(handle.postMessage(message)).rejects.toThrow("The active editor is hidden.");
        expect(panel.webview.postMessage).not.toHaveBeenCalled();
    });

    it("reports the park to the page visibility's listeners", () => {
        const panel = hiddenRetainedPanel();
        const handle = createHandle(panel, makeDocument());
        const reported: string[] = [];
        handle.pageVisibility.onDidChange((page) => reported.push(page));

        handle.park();

        expect(reported).toEqual(["unloaded"]);
    });

    it("re-bootstraps a parked page once when shown, which then takes posts", async () => {
        const { panel, handle } = parkedHandle();

        changeViewState(panel, false);
        changeViewState(panel, true);
        changeViewState(panel, true);

        expect(bootstrapWebview).toHaveBeenCalledExactlyOnceWith(panel, {
            viewType: "bpmn",
            initialPanelVisible: true,
        });
        expect(handle.pageVisibility.current()).toBe("shown");
        await expect(handle.postMessage(message)).resolves.toBe(true);
    });

    it("reads a page shown and hidden again after its park as kept hidden", () => {
        const { panel, handle } = parkedHandle();
        changeViewState(panel, true);

        changeViewState(panel, false);

        expect(handle.pageVisibility.current()).toBe("keptHidden");
    });

    // A plugin change would otherwise boot the slow page while it is hidden.
    it("reloads nothing while parked", () => {
        const { handle } = parkedHandle();

        handle.reload();

        expect(bootstrapWebview).not.toHaveBeenCalled();
    });

    it("parks nothing while visible", () => {
        const panel = makePanel({ options: { retainContextWhenHidden: true }, visible: true });
        const handle = createHandle(panel, makeDocument());

        expect(handle.park()).toBe(false);
        expect(parkWebview).not.toHaveBeenCalled();
        expect(handle.pageVisibility.current()).toBe("shown");
    });

    it("blanks a page parked twice once", () => {
        const { handle } = parkedHandle();

        expect(handle.park()).toBe(true);
        expect(parkWebview).toHaveBeenCalledOnce();
    });
});

describe("VsCodeEditorHandle.postMessage", () => {
    const message = { type: "x" } as never;

    it("throws the exact hidden-editor message when hidden and not retained", async () => {
        const panel = makePanel({ options: { retainContextWhenHidden: false }, visible: false });
        const handle = createHandle(panel, makeDocument());

        // Replay logic downstream string-matches this exact text; keep verbatim.
        await expect(handle.postMessage(message)).rejects.toThrow("The active editor is hidden.");
        expect(panel.webview.postMessage).not.toHaveBeenCalled();
    });

    it("posts when hidden but context is retained", async () => {
        const panel = makePanel({ options: { retainContextWhenHidden: true }, visible: false });
        const handle = createHandle(panel, makeDocument());

        const result = await handle.postMessage(message);

        expect(result).toBe(true);
        expect(panel.webview.postMessage).toHaveBeenCalledWith(message);
    });

    it("throws the webview-failure message when postMessage returns false", async () => {
        const panel = makePanel();
        panel.webview.postMessage.mockResolvedValue(false);
        const handle = createHandle(panel, makeDocument());

        await expect(handle.postMessage(message)).rejects.toThrow(
            "Failed to send message to the webview.",
        );
    });
});

describe("VsCodeEditorHandle.documentPath", () => {
    it("lowercases a Windows drive letter so it matches workspace-root paths", () => {
        const document = makeDocument({
            uri: {
                scheme: "file",
                path: "/C:/ws/order.bpmn",
                fsPath: "C:\\ws\\order.bpmn",
                toString: () => "file:///c%3A/ws/order.bpmn",
            },
        });

        expect(createHandle(makePanel(), document).documentPath()).toBe("/c:/ws/order.bpmn");
    });

    it("keeps the server of a document on a UNC share", () => {
        const document = makeDocument({
            uri: {
                scheme: "file",
                authority: "server",
                path: "/share/ws/order.bpmn",
                fsPath: "\\\\server\\share\\ws\\order.bpmn",
                toString: () => "file://server/share/ws/order.bpmn",
            },
        });

        expect(createHandle(makePanel(), document).documentPath()).toBe(
            "//server/share/ws/order.bpmn",
        );
    });
});

describe("VsCodeEditorHandle.dispose", () => {
    it("disposes the panel and every subscription only once", () => {
        const panel = makePanel();
        const subscription = { dispose: vi.fn() };
        const handle = createHandle(panel, makeDocument());
        handle.addSubscription(subscription);

        handle.dispose();
        handle.dispose();

        expect(panel.dispose).toHaveBeenCalledOnce();
        expect(subscription.dispose).toHaveBeenCalledOnce();
    });
});

describe("VsCodeEditorHandle.isActive", () => {
    it.each([
        { state: "active and visible", active: true, visible: true, reported: "active" },
        { state: "active but hidden", active: true, visible: false, reported: "not active" },
        { state: "visible but inactive", active: false, visible: true, reported: "not active" },
        { state: "inactive and hidden", active: false, visible: false, reported: "not active" },
    ])("reports a panel that is $state as $reported", ({ active, visible, reported }) => {
        const handle = createHandle(makePanel({ active, visible }), makeDocument());

        expect(handle.isActive()).toBe(reported === "active");
    });
});

describe("VsCodeEditorHandle.onDidChangeActive", () => {
    function viewStateListener(panel: FakePanel): () => void {
        return panel.onDidChangeViewState.mock.calls[0][0] as () => void;
    }

    it("reports the panel's focus state on every view-state change", () => {
        const panel = makePanel();
        const activeChanged = vi.fn();
        createHandle(panel, makeDocument()).onDidChangeActive(activeChanged);

        panel.active = false;
        viewStateListener(panel)();
        panel.active = true;
        viewStateListener(panel)();

        expect(activeChanged.mock.calls).toEqual([[false], [true]]);
    });

    it("reports a panel that stays active but turns hidden as blurred", () => {
        const panel = makePanel({ active: true, visible: true });
        const activeChanged = vi.fn();
        createHandle(panel, makeDocument()).onDidChangeActive(activeChanged);

        panel.visible = false;
        viewStateListener(panel)();

        expect(activeChanged.mock.calls).toEqual([[false]]);
    });

    // Theia creates every panel active and visible, then reports a restored
    // background tab as its active widget while the tab stays hidden.
    it("hands the command target back to the visible diagram when a hidden tab reports active", () => {
        const store = new EditorSessionStore(() => undefined);
        const visiblePanel = makePanel({ active: true, visible: true });
        const hiddenPanel = makePanel({ active: true, visible: true });
        store.register(createSessionHandle("file:///repo/1.bpmn", visiblePanel));
        store.subscribeToTabChangeEvent("file:///repo/1.bpmn");
        store.register(createSessionHandle("file:///repo/3.bpmn", hiddenPanel));
        store.subscribeToTabChangeEvent("file:///repo/3.bpmn");

        hiddenPanel.visible = false;
        viewStateListener(hiddenPanel)();

        expect(store.getActiveEditorId()).toBe("file:///repo/1.bpmn");
        expect(store.isFocused("file:///repo/3.bpmn")).toBe(false);
    });

    // Theia reports every changed panel in one pass, in creation order, so the
    // visible diagram can blur before the hidden tab reports. The handle cannot
    // tell the core which diagram is visible, so the target stays hidden.
    it.fails(
        "hands the command target to the visible diagram when it blurs before the hidden tab reports",
        () => {
            const store = new EditorSessionStore(() => undefined);
            const visiblePanel = makePanel({ active: true, visible: true });
            const hiddenPanel = makePanel({ active: true, visible: true });
            store.register(createSessionHandle("file:///repo/1.bpmn", visiblePanel));
            store.subscribeToTabChangeEvent("file:///repo/1.bpmn");
            store.register(createSessionHandle("file:///repo/3.bpmn", hiddenPanel));
            store.subscribeToTabChangeEvent("file:///repo/3.bpmn");

            visiblePanel.active = false;
            viewStateListener(visiblePanel)();
            hiddenPanel.visible = false;
            viewStateListener(hiddenPanel)();

            expect(store.getActiveEditorId()).toBe("file:///repo/1.bpmn");
        },
    );

    function createSessionHandle(editorId: string, panel: FakePanel): VsCodeEditorHandle {
        nextPanel = panel;
        return VsCodeEditorHandle.create("bpmn", editorId, panel as never, makeDocument() as never);
    }
});

describe("VsCodeEditorHandle.onDidChangeDocument", () => {
    function emitTextDocumentChange(
        contentChanges: unknown[],
        uri: object = { path: "/ws/other.bpmn", toString: () => "file:///ws/other.bpmn" },
    ) {
        const listener = vi.mocked(workspace.onDidChangeTextDocument).mock.calls[0][0] as (
            event: unknown,
        ) => void;
        listener({ contentChanges, document: { uri } });
    }

    it("reports which document changed and whether its content did", () => {
        const received = vi.fn();
        createHandle(makePanel(), makeDocument()).onDidChangeDocument(received);

        emitTextDocumentChange([{ text: "x" }]);
        emitTextDocumentChange([]);

        const [edit, saveOnly] = received.mock.calls.map(([event]) => event);
        expect(edit.documentUriString()).toBe("file:///ws/other.bpmn");
        expect(edit.documentPath()).toBe("/ws/other.bpmn");
        expect(edit.hasContentChanges()).toBe(true);
        expect(saveOnly.hasContentChanges()).toBe(false);
    });

    it("keeps the server in the path of a changed document on a UNC share", () => {
        const received = vi.fn();
        createHandle(makePanel(), makeDocument()).onDidChangeDocument(received);

        emitTextDocumentChange([{ text: "x" }], {
            scheme: "file",
            authority: "server",
            path: "/share/ws/other.bpmn",
            toString: () => "file://server/share/ws/other.bpmn",
        });

        expect(received.mock.calls[0][0].documentPath()).toBe("//server/share/ws/other.bpmn");
    });
});

describe("VsCodeEditorHandle.onDidChangeSetting", () => {
    it("looks a setting key up below the miragon.bpmnModeler section", () => {
        const received = vi.fn<(change: SettingChange) => void>();
        createHandle(makePanel(), makeDocument()).onDidChangeSetting(received);
        const listener = vi.mocked(workspace.onDidChangeConfiguration).mock.calls[0][0] as (
            event: unknown,
        ) => void;

        listener({
            affectsConfiguration: (section: string) =>
                section === "miragon.bpmnModeler.scripting.spin",
        });

        const [[change]] = received.mock.calls;
        expect(change.affects("scripting.spin")).toBe(true);
        expect(change.affects("language")).toBe(false);
    });
});
