import { vi } from "vitest";
import { EndOfLine, type TextDocument, type WebviewPanel } from "vscode";

import { ModelerSettingsSnapshot, settingKeyOf } from "@miragon/bpmn-modeler-core";
import {
    describeEditorHandleContract,
    describePageVisibilityContract,
    EditorHandleContractDocument,
    EditorHandleContractFixture,
} from "@miragon/bpmn-modeler-core/testing";

import { Uri } from "../../../__fixtures__/vscodeFileSystemFake";
import { VsCodeEditorHandle } from "./VsCodeEditorHandle";

type Listener = (event: unknown) => void;
type Subscribe = (listener: Listener) => { dispose(): void };

// The `workspace` events and edits of the fixture's VS Code, set per fixture.
const vscodeHost = vi.hoisted(() => {
    const unsubscribed: Subscribe = () => ({ dispose: () => undefined });
    return {
        applyEdit: (_edit: unknown): Promise<boolean> => Promise.resolve(false),
        onDidChangeTextDocument: unsubscribed,
        onDidChangeConfiguration: unsubscribed,
    };
});

vi.mock("vscode", () => ({
    workspace: {
        applyEdit: (edit: unknown) => vscodeHost.applyEdit(edit),
        fs: { isWritableFileSystem: () => true },
        onDidChangeTextDocument: (listener: Listener) =>
            vscodeHost.onDidChangeTextDocument(listener),
        onDidChangeConfiguration: (listener: Listener) =>
            vscodeHost.onDidChangeConfiguration(listener),
    },
    WorkspaceEdit: class {
        readonly replacements: { range: FakeRange; text: string }[] = [];

        replace(_uri: unknown, range: FakeRange, text: string): void {
            this.replacements.push({ range, text });
        }
    },
    Range: class {
        constructor(
            readonly start: { offset: number },
            readonly end: { offset: number },
        ) {}
    },
    EndOfLine: { LF: 1, CRLF: 2 },
}));

// `create` keeps the panel the bootstrap returns, which is the one VS Code handed over.
vi.mock("./bootstrapWebview", () => ({
    bootstrapWebview: (panel: unknown) => panel,
    parkWebview: () => undefined,
}));

interface FakeRange {
    readonly start: { offset: number };
    readonly end: { offset: number };
}

/** VS Code's event: disposing a listener detaches it alone. */
class Emitter<T> {
    private listeners: { readonly listener: (event: T) => void }[] = [];

    readonly event = (listener: (event: T) => void) => {
        const entry = { listener };
        this.listeners.push(entry);
        return {
            dispose: () => {
                this.listeners = this.listeners.filter((registered) => registered !== entry);
            },
        };
    };

    fire(event: T): void {
        [...this.listeners].forEach(({ listener }) => listener(event));
    }
}

/**
 * A text document that reports each change through VS Code's global
 * `onDidChangeTextDocument`, a change of its dirty flag included, as a change
 * with no content changes.
 */
class FakeTextDocument {
    isDirty = false;
    refusesSave = false;
    version = 1;
    // The contract opens no CRLF document.
    readonly eol = EndOfLine.LF;

    constructor(
        readonly uri: Uri,
        private text: string,
        private readonly changes: Emitter<unknown>,
    ) {}

    getText(): string {
        return this.text;
    }

    positionAt(offset: number): { offset: number } {
        return { offset };
    }

    /** A refused save resolves false and leaves the document dirty. */
    async save(): Promise<boolean> {
        if (this.refusesSave) return false;
        if (this.isDirty) {
            this.isDirty = false;
            this.reportDirtyFlag();
        }
        return true;
    }

    replace(start: number, end: number, text: string): void {
        this.text = this.text.slice(0, start) + text + this.text.slice(end);
        this.version++;
        const becameDirty = !this.isDirty;
        this.isDirty = true;
        this.changes.fire({ document: this, contentChanges: [{ text }] });
        if (becameDirty) this.reportDirtyFlag();
    }

    private reportDirtyFlag(): void {
        this.changes.fire({ document: this, contentChanges: [] });
    }
}

/** A custom editor's panel: VS Code opens it focused and fires a view state change only on a change. */
class FakeWebviewPanel {
    readonly options: { readonly retainContextWhenHidden: boolean };
    active = true;
    visible = true;
    readonly posted: unknown[] = [];

    private disposed = false;
    private readonly disposals = new Emitter<void>();
    private readonly viewStates = new Emitter<unknown>();
    private readonly messages = new Emitter<unknown>();

    readonly onDidDispose = this.disposals.event;
    readonly onDidChangeViewState = this.viewStates.event;
    readonly webview = {
        onDidReceiveMessage: this.messages.event,
        postMessage: async (message: unknown) => {
            this.posted.push(message);
            return true;
        },
    };

    constructor(retainContextWhenHidden: boolean) {
        this.options = { retainContextWhenHidden };
    }

    /** VS Code disposes the panel of a closed tab, and fires its dispose event once. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.disposals.fire();
    }

    receive(message: unknown): void {
        this.messages.fire(message);
    }

    show(state: { active: boolean; visible: boolean }): void {
        if (state.active === this.active && state.visible === this.visible) return;
        this.active = state.active;
        this.visible = state.visible;
        this.viewStates.fire({ webviewPanel: this });
    }
}

/** `retainContextWhenHidden`: the editor's registration keeps its webview alive while hidden. */
const vsCodeEditorFixture =
    (retainContextWhenHidden: boolean) =>
    ({ fileName, content }: EditorHandleContractDocument): EditorHandleContractFixture => {
        const textDocumentChanges = new Emitter<unknown>();
        const configurationChanges = new Emitter<unknown>();
        const document = new FakeTextDocument(
            Uri.file(`/work/${fileName}`),
            content,
            textDocumentChanges,
        );
        const otherDocument = new FakeTextDocument(
            Uri.file("/work/other.bpmn"),
            content,
            textDocumentChanges,
        );
        const panel = new FakeWebviewPanel(retainContextWhenHidden);
        let refusesEdits = false;
        let landsBeforeNextEdit: string | undefined;

        vscodeHost.onDidChangeTextDocument = textDocumentChanges.event;
        vscodeHost.onDidChangeConfiguration = configurationChanges.event;
        // VS Code applies an edit in another process and reports the change before the edit resolves.
        // It refuses an edit whose document moved past the version the edit was built on.
        vscodeHost.applyEdit = async (edit) => {
            const builtOnVersion = document.version;
            await new Promise((resolve) => setTimeout(resolve, 0));
            if (landsBeforeNextEdit !== undefined) {
                document.replace(0, document.getText().length, landsBeforeNextEdit);
                landsBeforeNextEdit = undefined;
            }
            if (refusesEdits || document.version !== builtOnVersion) return false;
            for (const { range, text } of (
                edit as { replacements: { range: FakeRange; text: string }[] }
            ).replacements) {
                document.replace(range.start.offset, range.end.offset, text);
            }
            return true;
        };

        // The editor id is the document URI, as the VS Code host names it.
        const handle = VsCodeEditorHandle.create(
            "bpmn",
            document.uri.toString(),
            panel as unknown as WebviewPanel,
            document as unknown as TextDocument,
        );
        return {
            handle,
            sendFromWebview: (message) => panel.receive(message),
            receivedByWebview: () => panel.posted,
            focus: () => panel.show({ active: true, visible: true }),
            blur: () => panel.show({ active: false, visible: true }),
            editElsewhere: (edited) => document.replace(0, document.getText().length, edited),
            editElsewhereBeforeTheWriteLands: (edited) => {
                landsBeforeNextEdit = edited;
            },
            editAnotherDocument: (edited) =>
                otherDocument.replace(0, otherDocument.getText().length, edited),
            changeSettings: (values) => {
                const sections = Object.keys(values).map(
                    (key) =>
                        `miragon.bpmnModeler.${settingKeyOf(key as keyof ModelerSettingsSnapshot)}`,
                );
                configurationChanges.fire({
                    affectsConfiguration: (section: string) =>
                        sections.some(
                            (changed) => changed === section || changed.startsWith(`${section}.`),
                        ),
                });
            },
            refuseWrites: () => {
                refusesEdits = true;
            },
            refuseSaves: () => {
                document.refusesSave = true;
            },
            close: () => panel.dispose(),
            [retainContextWhenHidden ? "hideWebviewKeepingPage" : "hideWebview"]: () =>
                panel.show({ active: false, visible: false }),
            showWebview: () => panel.show({ active: true, visible: true }),
        };
    };

describeEditorHandleContract("VsCodeEditorHandle", vsCodeEditorFixture(false));
describeEditorHandleContract("VsCodeEditorHandle retained when hidden", vsCodeEditorFixture(true));

for (const retainContextWhenHidden of [true, false]) {
    describePageVisibilityContract(
        `VsCodeEditorHandle's page, retained ${retainContextWhenHidden}`,
        () => {
            const panel = new FakeWebviewPanel(retainContextWhenHidden);
            const document = new FakeTextDocument(
                Uri.file("/work/order.bpmn"),
                "",
                new Emitter<unknown>(),
            );
            const handle = VsCodeEditorHandle.create(
                "bpmn",
                document.uri.toString(),
                panel as unknown as WebviewPanel,
                document as unknown as TextDocument,
            );
            return {
                report: handle.pageVisibility,
                keepsPageWhenHidden: retainContextWhenHidden,
                hideTab: () => panel.show({ active: false, visible: false }),
                showTab: () => panel.show({ active: true, visible: true }),
                ...(retainContextWhenHidden && { parkTab: () => void handle.park() }),
            };
        },
    );
}
