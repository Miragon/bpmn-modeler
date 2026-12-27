/**
 * The slice of the `vscode` module the composition features touch while they
 * register, for `vi.mock("vscode", () => import(".../vscodeCompositionFake"))`.
 * Every registration returns an inert disposable.
 */
import * as windowFake from "./vscodeWindowFake";

export * from "./vscodeWindowFake";

const disposable = { dispose: () => undefined };

export const ConfigurationTarget = { Global: 1 };

export class EventEmitter<T> {
    readonly event = (_listener: (value: T) => void) => disposable;

    fire(_value: T): void {
        return undefined;
    }

    dispose(): void {
        return undefined;
    }
}

/** Present, as in VS Code; Theia's API may lack it. */
export class TabInputTextDiff {}

export class TabInputCustom {}

export const env = {
    remoteName: undefined as string | undefined,
    appName: "Visual Studio Code",
    uriScheme: "vscode",
};

/** A VS Code with checkbox trees, so the element ID review builds its panel. */
export const version = "1.104.0";

export const workspace = {
    fs: {},
    workspaceFolders: [],
    // Restricted Mode never runs the extension.
    isTrusted: true,
    onDidGrantWorkspaceTrust: () => disposable,
    getConfiguration: () => ({
        get: () => undefined,
        inspect: () => undefined,
        update: () => Promise.resolve(),
    }),
    onDidChangeConfiguration: () => disposable,
    onDidChangeTextDocument: () => disposable,
    onWillSaveTextDocument: () => disposable,
    onDidSaveTextDocument: () => disposable,
    textDocuments: [],
    registerFileSystemProvider: () => disposable,
    registerTextDocumentContentProvider: () => disposable,
    createFileSystemWatcher: () => ({
        onDidCreate: () => disposable,
        onDidChange: () => disposable,
        onDidDelete: () => disposable,
        dispose: () => undefined,
    }),
};

const windowStateListeners = new Set<(state: { focused: boolean }) => void>();

/** Plays VS Code's window gaining or losing focus to every `onDidChangeWindowState` listener. */
export function changeWindowFocus(focused: boolean): void {
    windowStateListeners.forEach((listener) => listener({ focused }));
}

/** The other extensions of the window, by id; a spec installs what it needs. */
export const installedExtensions = new Map<string, unknown>();

export const extensions = { getExtension: (id: string) => installedExtensions.get(id) };

const viewProviders = new Map<string, { provider: unknown; options: unknown }>();

/** The webview view providers registered so far, by view id. */
export const registeredViewProviders: ReadonlyMap<string, { provider: unknown; options: unknown }> =
    viewProviders;

const customEditors = new Map<string, { provider: unknown; options: unknown }>();

/** The custom editor providers registered so far, by view type. */
export const registeredCustomEditors: ReadonlyMap<string, { provider: unknown; options: unknown }> =
    customEditors;

export const window = {
    ...windowFake.window,
    onDidChangeWindowState: (listener: (state: { focused: boolean }) => void) => {
        windowStateListeners.add(listener);
        return { dispose: () => windowStateListeners.delete(listener) };
    },
    tabGroups: {
        all: [],
        activeTabGroup: { activeTab: undefined },
        onDidChangeTabs: () => disposable,
        onDidChangeTabGroups: () => disposable,
    },
    onDidChangeActiveTextEditor: () => disposable,
    registerCustomEditorProvider: (viewType: string, provider: unknown, options?: unknown) => {
        customEditors.set(viewType, { provider, options });
        return { dispose: () => customEditors.delete(viewType) };
    },
    registerWebviewViewProvider: (viewId: string, provider: unknown, options?: unknown) => {
        viewProviders.set(viewId, { provider, options });
        return { dispose: () => viewProviders.delete(viewId) };
    },
    createTreeView: () => ({
        onDidChangeCheckboxState: () => disposable,
        dispose: () => undefined,
    }),
};

export const commands = {
    ...windowFake.commands,
    registerCommand: () => disposable,
    getCommands: () => Promise.resolve([]),
};

export const languages = {
    createDiagnosticCollection: () => ({
        set: () => undefined,
        delete: () => undefined,
        dispose: () => undefined,
    }),
};
