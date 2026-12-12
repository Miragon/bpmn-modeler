import { beforeEach, describe, expect, it } from "vitest";

import {
    Command,
    LanguageQuery,
    RequestFocusCommand,
    SyncDocumentCommand,
    TakeFocusQuery,
} from "@miragon/bpmn-modeler-shared";

import { EditorSubscription, SettingChange } from "../editorSession/domain/EditorSession";
import { EditorHandle } from "../editorSession/port/EditorHandle";
import { isHiddenEditorError } from "../kernel/domain/errors";
import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";
import { RawModelerSettings, SettingKey } from "../kernel/domain/modelerSettings";

/** The document a scenario opens: a file on disk. */
export interface EditorHandleContractDocument {
    readonly fileName: string;
    readonly content: string;
}

/** One {@link EditorHandle} adapter under the {@link describeEditorHandleContract} scenarios. */
export interface EditorHandleContractFixture {
    /** The editor of the scenario's document, built as its host builds one. */
    readonly handle: EditorHandle;
    /** The webview sends a message to the host. */
    sendFromWebview(message: Command): void;
    /** The messages that reached the webview, in order. */
    receivedByWebview(): readonly unknown[];
    /** The user focuses the editor's tab. */
    focus(): void;
    /** The user moves the focus to another tab. */
    blur(): void;
    /** Another editor or program changes the document. */
    editElsewhere(content: string): void;
    /** Another open document of the same host changes. */
    editAnotherDocument(content: string): void;
    /** The user gives modeler settings these values. */
    changeSettings(values: RawModelerSettings): void;
    /** The host refuses every later write and leaves the document as it was. */
    refuseWrites(): void;
    /** The host refuses every later save, as on a veto or a failed disk write, and leaves the document unsaved. */
    refuseSaves(): void;
    /** The user closes the editor's tab. */
    close(): void;
    /** The user switches away and the host tears the webview down; absent where the host never does. */
    hideWebview?(): void;
    /** The user switches away and the host keeps the webview alive; absent where the host never does. */
    hideWebviewKeepingPage?(): void;
    /** The user switches back to the editor's tab; absent where the host never hides its webview. */
    showWebview?(): void;
}

interface HandleEvent {
    readonly event: string;
    subscribe(handle: EditorHandle, listener: () => void): EditorSubscription;
    happen(fixture: EditorHandleContractFixture): void;
}

const DOCUMENT: EditorHandleContractDocument = {
    fileName: "order.bpmn",
    content: '<definitions id="order">\n  <process id="ship"/>\n</definitions>\n',
};
const EDITED = '<definitions id="order">\n  <process id="pay"/>\n</definitions>\n';

const HANDLE_EVENTS: readonly HandleEvent[] = [
    {
        event: "a webview message",
        subscribe: (handle, listener) => handle.onDidReceiveMessage(listener),
        happen: (fixture) => fixture.sendFromWebview(new RequestFocusCommand()),
    },
    {
        event: "a focus change",
        subscribe: (handle, listener) => handle.onDidChangeActive(listener),
        happen: (fixture) => {
            fixture.focus();
            fixture.blur();
        },
    },
    {
        event: "a document change",
        subscribe: (handle, listener) => handle.onDidChangeDocument(listener),
        happen: (fixture) => fixture.editElsewhere(EDITED),
    },
    {
        event: "a settings change",
        subscribe: (handle, listener) => handle.onDidChangeSetting(listener),
        happen: (fixture) => fixture.changeSettings({ language: "de" }),
    },
    {
        event: "the user closing the editor",
        subscribe: (handle, listener) => handle.onDidDispose(listener),
        happen: (fixture) => fixture.close(),
    },
    {
        event: "the core disposing the editor",
        subscribe: (handle, listener) => handle.onDidDispose(listener),
        happen: (fixture) => fixture.handle.dispose(),
    },
];

/**
 * The rules of {@link EditorHandle} the core relies on, run against one
 * adapter. Where the hosts differ, VS Code is the reference.
 *
 * Left out, because the hosts differ and the core relies on neither:
 * - Whether a change of the dirty flag is reported: VS Code reports one as a
 *   change without content changes, the bridge and the fake report none. The
 *   rows on an edit and a save compare only the changes with content.
 * - Whether an edit of another document reaches a listener: VS Code's event is
 *   global, the bridge's is per document; the participants filter by
 *   `documentUriString()`. The suite asserts only that such an edit is never
 *   reported as a change of this document.
 * - The focus before the first change, and whether a repeated focus fires
 *   again: VS Code opens a panel active, the bridge opens one inactive and its
 *   register handler activates it.
 * - The path of a document on a Windows drive or share: the host that builds
 *   the identity spells it (VS Code's `canonicalPath`, IntelliJ's file path),
 *   and the bridge and the fake take it as given.
 * - The expected document revision of a write, and a write to a read-only
 *   document: the core checks the revision before it calls the handle, VS Code
 *   ignores it and the bridge's host checks it again; VS Code's handle throws
 *   on a read-only file system, where the bridge leaves the write to its host.
 * - `reload` and `webviewUrlOf`: optional, and each host restarts its webview
 *   and spells a webview URL its own way.
 * - A host that never hides its page (the bridge) leaves out the page
 *   visibility and the hide and show fixtures.
 */
export function describeEditorHandleContract(
    adapter: string,
    createFixture: (document: EditorHandleContractDocument) => EditorHandleContractFixture,
): void {
    describe(`${adapter} keeps the EditorHandle contract`, () => {
        let fixture: EditorHandleContractFixture;

        beforeEach(() => {
            fixture = createFixture(DOCUMENT);
        });

        describe("identity", () => {
            // `/c:/…` on VS Code and `C:/…` on IntelliJ are both absolute.
            // The OS path may also be a `\\…` share.
            it("names the session by its document's URI, and a file on disk by an absolute, /-separated path and an absolute OS path", () => {
                const { handle } = fixture;
                const path = handle.documentPath();
                const fsPath = handle.documentFsPath();

                expect({
                    id: handle.id,
                    scheme: handle.documentScheme(),
                    uriScheme: handle.documentUriString().split(":")[0],
                    absolutePath: /^(\/|[A-Za-z]:\/)/.test(path),
                    backslashInPath: path.includes("\\"),
                    pathFile: path.split("/").pop(),
                    absoluteFsPath: /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(fsPath),
                    fsPathFile: fsPath.split(/[\\/]/).pop(),
                }).toEqual({
                    id: handle.documentUriString(),
                    scheme: "file",
                    uriScheme: "file",
                    absolutePath: true,
                    backslashInPath: false,
                    pathFile: DOCUMENT.fileName,
                    absoluteFsPath: true,
                    fsPathFile: DOCUMENT.fileName,
                });
            });
        });

        describe("subscriptions", () => {
            it.each(HANDLE_EVENTS)(
                "reports $event to every live subscription and never to a disposed one",
                ({ subscribe, happen }) => {
                    const heard = { first: false, disposed: false, last: false };
                    subscribe(fixture.handle, () => (heard.first = true));
                    const disposed = subscribe(fixture.handle, () => (heard.disposed = true));
                    subscribe(fixture.handle, () => (heard.last = true));

                    disposed.dispose();
                    happen(fixture);

                    expect(heard).toEqual({ first: true, disposed: false, last: true });
                },
            );

            // A one-shot reply listener disposes itself when the reply arrives.
            it.each(HANDLE_EVENTS)(
                "reports $event to the next subscription every time when one disposes itself on hearing it",
                ({ subscribe, happen }) => {
                    const heard = { before: 0, next: 0 };
                    subscribe(fixture.handle, () => heard.before++);
                    const selfDisposing: EditorSubscription = subscribe(fixture.handle, () =>
                        selfDisposing.dispose(),
                    );
                    subscribe(fixture.handle, () => heard.next++);

                    happen(fixture);

                    expect(heard.before).toBeGreaterThan(0);
                    expect(heard.next).toBe(heard.before);
                },
            );
        });

        describe("webview messages", () => {
            it("hands every subscription the webview's messages in the order it sent them", () => {
                const messages = [new SyncDocumentCommand(EDITED, 1), new RequestFocusCommand()];
                const first: Command[] = [];
                const second: Command[] = [];
                fixture.handle.onDidReceiveMessage((message) => first.push(message));
                fixture.handle.onDidReceiveMessage((message) => second.push(message));

                messages.forEach((message) => fixture.sendFromWebview(message));

                expect({ first, second }).toEqual({ first: messages, second: messages });
            });

            it("delivers each post to the webview in order and resolves true", async () => {
                const queries = [new LanguageQuery("de"), new TakeFocusQuery()];

                for (const query of queries) {
                    await expect(fixture.handle.postMessage(query)).resolves.toBe(true);
                }

                expect(fixture.receivedByWebview()).toEqual(queries);
            });

            it("rejects a post to a hidden webview with the hidden-editor error", async ({
                skip,
            }) => {
                const hideWebview = fixture.hideWebview?.bind(fixture);
                if (!hideWebview) return skip("the host never hides its webview");
                hideWebview();

                const error = await fixture.handle.postMessage(new LanguageQuery("de")).then(
                    () => undefined,
                    (reason: unknown) => reason,
                );

                expect(isHiddenEditorError(error)).toBe(true);
                expect(fixture.receivedByWebview()).toEqual([]);
                expect(fixture.handle.pageVisibility?.() ?? "unloaded").toBe("unloaded");
            });

            it("delivers a post to a webview kept alive while hidden", async ({ skip }) => {
                const hideWebviewKeepingPage = fixture.hideWebviewKeepingPage?.bind(fixture);
                if (!hideWebviewKeepingPage) return skip("the host never keeps a hidden webview");
                hideWebviewKeepingPage();
                const query = new LanguageQuery("de");

                await expect(fixture.handle.postMessage(query)).resolves.toBe(true);

                expect(fixture.receivedByWebview()).toEqual([query]);
            });
        });

        describe("page visibility", () => {
            // The core owes a page kept hidden its document and renders it on the shown report.
            it.for([
                { hide: "tears it down", hideWith: "hideWebview", hidden: "unloaded" },
                {
                    hide: "keeps it alive",
                    hideWith: "hideWebviewKeepingPage",
                    hidden: "keptHidden",
                },
            ] as const)(
                "reports a page the host $hide while hidden as $hidden, and as shown again with the value pageVisibility() reads",
                ({ hideWith, hidden }, { skip }) => {
                    const hide = fixture[hideWith]?.bind(fixture);
                    const show = fixture.showWebview?.bind(fixture);
                    const { handle } = fixture;
                    if (!hide || !show || !handle.onDidChangePageVisibility) {
                        return skip("the host does not hide its webview that way");
                    }
                    const reported: { page: string; read: string | undefined }[] = [];
                    const before = handle.pageVisibility?.();
                    handle.onDidChangePageVisibility((page) =>
                        reported.push({ page, read: handle.pageVisibility?.() }),
                    );

                    hide();
                    show();

                    expect(before).toBe("shown");
                    expect(reported).toEqual([
                        { page: hidden, read: hidden },
                        { page: "shown", read: "shown" },
                    ]);
                },
            );
        });

        describe("focus", () => {
            it("reports each focus change with the state isActive() reads in it", () => {
                const { handle } = fixture;
                const reported: { active: boolean; isActive: boolean }[] = [];
                handle.onDidChangeActive((active) =>
                    reported.push({ active, isActive: handle.isActive() }),
                );
                fixture.focus();
                const before = reported.length;

                fixture.blur();
                fixture.focus();

                expect(reported.slice(before)).toEqual([
                    { active: false, isActive: false },
                    { active: true, isActive: true },
                ]);
            });
        });

        describe("document", () => {
            /** What each change names, and the content the handle reads while it is reported. */
            function recordChanges(): Record<string, unknown>[] {
                const changes: Record<string, unknown>[] = [];
                fixture.handle.onDidChangeDocument((event) =>
                    changes.push({
                        documentUriString: event.documentUriString(),
                        documentPath: event.documentPath(),
                        hasContentChanges: event.hasContentChanges(),
                        content: fixture.handle.getContent(),
                    }),
                );
                return changes;
            }

            function withContentChanges(
                changes: readonly Record<string, unknown>[],
            ): Record<string, unknown>[] {
                return changes.filter((change) => change.hasContentChanges);
            }

            function changeOfThisDocument(content: string): Record<string, unknown> {
                return {
                    documentUriString: fixture.handle.documentUriString(),
                    documentPath: fixture.handle.documentPath(),
                    hasContentChanges: true,
                    content,
                };
            }

            it("reads the document's content", () => {
                expect(fixture.handle.getContent()).toBe(DOCUMENT.content);
            });

            it.each([
                { lineEndings: "LF", content: EDITED },
                { lineEndings: "CRLF", content: EDITED.replace(/\n/g, "\r\n") },
            ])(
                "applies a write with $lineEndings line endings and reads it back",
                async ({ content }) => {
                    await expect(fixture.handle.writeContent(content)).resolves.toBe("applied");

                    expect(normalizeLineEndings(fixture.handle.getContent())).toBe(
                        normalizeLineEndings(content),
                    );
                },
            );

            // The document sync takes a change that reads the content it is writing for its own echo.
            it("reports its own write as a change of this document before the write resolves", async () => {
                const changes = recordChanges();

                const reportedBeforeResolving = await fixture.handle
                    .writeContent(EDITED)
                    .then(() => withContentChanges(changes));

                expect(reportedBeforeResolving).toEqual([changeOfThisDocument(EDITED)]);
            });

            // The core confirms an unchanged write without reading it back, and tells the user of a refused one.
            it.each([
                {
                    write: "of the content it holds",
                    prepare: () => undefined,
                    content: DOCUMENT.content,
                    result: "unchanged",
                },
                {
                    write: "the host refuses",
                    prepare: (host: EditorHandleContractFixture) => host.refuseWrites(),
                    content: EDITED,
                    result: "refused",
                },
            ])(
                "answers a write $write with $result, no change and the content it held",
                async ({ prepare, content, result }) => {
                    prepare(fixture);
                    const changes = recordChanges();

                    await expect(fixture.handle.writeContent(content)).resolves.toBe(result);

                    expect(changes).toEqual([]);
                    expect(fixture.handle.getContent()).toBe(DOCUMENT.content);
                },
            );

            it("reports an edit made elsewhere as a change of this document that reads the new content", () => {
                const changes = recordChanges();

                fixture.editElsewhere(EDITED);

                expect(withContentChanges(changes)).toEqual([changeOfThisDocument(EDITED)]);
            });

            // Each participant acts on every change that names its session's document.
            it("never reports an edit of another document as a change of this document", () => {
                const changes = recordChanges();

                fixture.editAnotherDocument(EDITED);

                expect(
                    changes.filter(
                        (change) => change.documentUriString === fixture.handle.documentUriString(),
                    ),
                ).toEqual([]);
                expect(fixture.handle.getContent()).toBe(DOCUMENT.content);
            });

            // The core deploys only after a save that resolves true.
            it.each([
                {
                    save: "after an edit",
                    prepare: async (host: EditorHandleContractFixture) => {
                        await host.handle.writeContent(EDITED);
                    },
                    saved: true,
                },
                { save: "with nothing to save", prepare: async () => undefined, saved: true },
                {
                    save: "the host refuses after an edit",
                    prepare: async (host: EditorHandleContractFixture) => {
                        await host.handle.writeContent(EDITED);
                        host.refuseSaves();
                    },
                    saved: false,
                },
            ])(
                "answers a save $save with $saved and reports no content change",
                async ({ prepare, saved }) => {
                    await prepare(fixture);
                    const changes = recordChanges();

                    await expect(fixture.handle.save()).resolves.toBe(saved);

                    expect(withContentChanges(changes)).toEqual([]);
                },
            );
        });

        describe("settings", () => {
            it("names the settings that changed and no other", () => {
                const changes: SettingChange[] = [];
                fixture.handle.onDidChangeSetting((change) => changes.push(change));

                fixture.changeSettings({ language: "de", lintingEnabled: false });

                const affected = (key: SettingKey) => changes.some((change) => change.affects(key));
                expect({
                    language: affected("language"),
                    lintingEnabled: affected("linting.enabled"),
                    configFolder: affected("configFolder"),
                }).toEqual({ language: true, lintingEnabled: true, configFolder: false });
            });
        });

        describe("closing", () => {
            it("runs each dispose listener and releases each added subscription once, disposed twice", () => {
                const { handle } = fixture;
                const counts = { listened: 0, released: 0 };
                handle.onDidDispose(() => counts.listened++);
                handle.addSubscription({ dispose: () => counts.released++ });

                handle.dispose();
                handle.dispose();

                expect(counts).toEqual({ listened: 1, released: 1 });
            });

            // The store disposes the handle from its own dispose listener.
            it("runs each dispose listener once when the user closes the editor and a listener disposes it", () => {
                const { handle } = fixture;
                const counts = { listened: 0, released: 0 };
                handle.onDidDispose(() => {
                    counts.listened++;
                    handle.dispose();
                });
                handle.addSubscription({ dispose: () => counts.released++ });

                fixture.close();
                handle.dispose();

                expect(counts).toEqual({ listened: 1, released: 1 });
            });

            it("stops a message subscription in its bag once disposed", () => {
                const { handle } = fixture;
                const received: Command[] = [];
                handle.addSubscription(
                    handle.onDidReceiveMessage((message) => received.push(message)),
                );

                handle.dispose();
                fixture.sendFromWebview(new RequestFocusCommand());

                expect(received).toEqual([]);
            });
        });
    });
}
