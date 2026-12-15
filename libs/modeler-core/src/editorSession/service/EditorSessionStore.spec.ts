import { describe, expect, it, vi } from "vitest";

import { type Command, LanguageQuery } from "@miragon/bpmn-modeler-shared";

import type { LoggerPort } from "../../kernel/port/hostPorts";
import { FakeEditorHandle } from "../../testing";
import type { DocumentChangeEvent, SettingChange } from "../domain/EditorSession";
import { EditorSessionStore } from "./EditorSessionStore";

const A_PATH = "/repo/a.bpmn";
const A_ID = "file:///repo/a.bpmn";

const aCommand = { type: "command" } as unknown as Command;
const anotherCommand = { type: "another-command" } as unknown as Command;

describe("EditorSessionStore", () => {
    // ─── register ──────────────────────────────────────────────────────────

    it("register makes the first handle the command target and reports the open count", () => {
        const onOpenCountChanged = vi.fn();
        const store = new EditorSessionStore(onOpenCountChanged);
        const handle = new FakeEditorHandle(A_PATH);

        store.register(handle);

        expect(store.getActiveEditorId()).toBe(A_ID);
        expect(onOpenCountChanged).toHaveBeenLastCalledWith(1);
    });

    it("distinguishes a replacement registered with the same editor id", () => {
        const store = new EditorSessionStore(vi.fn());
        const original = new FakeEditorHandle(A_PATH);
        store.register(original);
        store.subscribeToDisposeEvent(original.id);
        const originalSession = store.captureEditorSession(original.id)!;

        original.dispose();
        const replacement = new FakeEditorHandle(A_PATH);
        store.register(replacement);

        expect(store.isCurrentEditorSession(A_ID, originalSession)).toBe(false);
        expect(store.isCurrentEditorSession(A_ID, store.captureEditorSession(A_ID)!)).toBe(true);
    });

    it("rejects a webview revision after a host document update", () => {
        const store = new EditorSessionStore(vi.fn());
        const handle = new FakeEditorHandle(A_PATH);
        store.register(handle);

        expect(store.isHostDocumentRevisionCurrent(handle.id, 0)).toBe(true);

        expect(store.markHostDocumentUpdated(handle.id)).toBe(1);
        expect(store.currentHostDocumentRevision(handle.id)).toBe(1);
        expect(store.isHostDocumentRevisionCurrent(handle.id, 0)).toBe(false);
        expect(store.isHostDocumentRevisionCurrent(handle.id, 1)).toBe(true);
    });

    it("restores a host-owned revision without allowing it to move backwards", () => {
        const store = new EditorSessionStore(vi.fn());
        const handle = new FakeEditorHandle(A_PATH);
        store.register(handle);

        expect(store.setHostDocumentRevision(handle.id, 4)).toBe(true);
        expect(store.currentHostDocumentRevision(handle.id)).toBe(4);
        expect(store.setHostDocumentRevision(handle.id, 3)).toBe(false);
        expect(store.currentHostDocumentRevision(handle.id)).toBe(4);
    });

    describe("the text of recent revisions", () => {
        function open() {
            const store = new EditorSessionStore(vi.fn());
            const handle = new FakeEditorHandle(A_PATH);
            store.register(handle);
            const session = store.captureEditorSession(A_ID)!;
            return { store, handle, session };
        }

        it("remembers a revision's text for the exact session only", () => {
            const { store, session } = open();
            const otherSession = new FakeEditorHandle(A_PATH);

            store.recordRevisionText(A_ID, session, 0, "loaded");
            store.recordRevisionText(A_ID, otherSession, 1, "not this session's");

            expect(store.textAtRevision(A_ID, session, 0)).toBe("loaded");
            expect(store.textAtRevision(A_ID, session, 1)).toBeUndefined();
            expect(store.textAtRevision(A_ID, otherSession, 0)).toBeUndefined();
            expect(store.textAtRevision("file:///repo/unknown.bpmn", session, 0)).toBeUndefined();
        });

        it("closes a revision for the exact session only", () => {
            const { store, session } = open();
            store.recordRevisionText(A_ID, session, 0, "loaded");

            store.closeRevisionText(A_ID, new FakeEditorHandle(A_PATH), 0);
            expect(store.textAtRevision(A_ID, session, 0)).toBe("loaded");

            store.closeRevisionText(A_ID, session, 0);
            expect(store.textAtRevision(A_ID, session, 0)).toBeUndefined();
        });

        it("keeps a session's texts when the same session registers again", () => {
            const { store, handle, session } = open();
            store.recordRevisionText(A_ID, session, 0, "loaded");

            store.register(handle);

            expect(store.textAtRevision(A_ID, session, 0)).toBe("loaded");
        });

        it("starts a same-id replacement with no texts and ignores a record from the replaced session", () => {
            const { store, session: replaced } = open();
            store.recordRevisionText(A_ID, replaced, 0, "replaced session's text");
            const replacement = new FakeEditorHandle(A_PATH);
            store.register(replacement);

            store.recordRevisionText(A_ID, replaced, 1, "late write of the replaced session");

            expect(store.textAtRevision(A_ID, replacement, 0)).toBeUndefined();
            expect(store.textAtRevision(A_ID, replacement, 1)).toBeUndefined();
        });

        it("forgets a replaced session's texts", () => {
            const { store, handle: replaced, session } = open();
            store.recordRevisionText(A_ID, session, 0, "replaced session's text");
            store.register(new FakeEditorHandle(A_PATH));

            store.register(replaced);

            expect(store.textAtRevision(A_ID, session, 0)).toBeUndefined();
        });

        it("forgets a session's texts when it is unregistered", () => {
            const { store, handle, session } = open();
            store.recordRevisionText(A_ID, session, 0, "loaded");

            store.unregister(A_ID, session);
            store.register(handle);

            expect(store.textAtRevision(A_ID, session, 0)).toBeUndefined();
        });

        it("forgets every session's texts when the store is disposed, and keeps none recorded after", () => {
            const { store, session } = open();
            store.recordRevisionText(A_ID, session, 0, "loaded");

            store.dispose();
            expect(store.textAtRevision(A_ID, session, 0)).toBeUndefined();

            store.recordRevisionText(A_ID, session, 1, "after the store was disposed");
            expect(store.textAtRevision(A_ID, session, 1)).toBeUndefined();
        });
    });

    it("unregisters only the exact same-id session", () => {
        const store = new EditorSessionStore(vi.fn());
        const original = new FakeEditorHandle(A_PATH);
        const replacement = new FakeEditorHandle(A_PATH);
        store.register(original);
        store.register(replacement);

        expect(store.unregister(A_ID, original)).toBe(false);
        expect(store.hasEditor(A_ID)).toBe(true);
        expect(store.unregister(A_ID, replacement)).toBe(true);
        expect(store.hasEditor(A_ID)).toBe(false);
    });

    // ─── findEditorIdByPath ──────────────────────────────────────────────────

    it("findEditorIdByPath returns the file: handle, never the git: counterpart", () => {
        const store = new EditorSessionStore(vi.fn());
        const path = "/repo/diagram.bpmn";
        const file = new FakeEditorHandle(path);
        // The diff view registers both schemes for one fs path; the store must
        // hand back the writable file: session, not the readonly git: one.
        store.register(new FakeEditorHandle(path, { scheme: "git" }));
        store.register(file);

        expect(store.findEditorIdByPath(path)).toBe(file.id);
    });

    it("findEditorIdByPath returns undefined when only a git: handle exists", () => {
        const store = new EditorSessionStore(vi.fn());
        store.register(new FakeEditorHandle("/repo/diagram.bpmn", { scheme: "git" }));

        expect(store.findEditorIdByPath("/repo/diagram.bpmn")).toBeUndefined();
    });

    // ─── focus ──────────────────────────────────────────────────────────────

    it("reports focus from the handle, not from the active-editor pointer", () => {
        const store = new EditorSessionStore(vi.fn());
        const target = new FakeEditorHandle("/repo/1.bpmn");
        target.active = true;
        store.register(target);
        store.register(new FakeEditorHandle("/repo/2.bpmn"));

        // A text editor takes focus; the diagram keeps the command target.
        target.loseFocus();

        expect(store.getActiveEditorId()).toBe(target.id);
        expect(store.isFocused(target.id)).toBe(false);
        expect(store.getFocusedEditorId()).toBeUndefined();
    });

    // ─── command target (the active-editor pointer) ──────────────────────────

    it("keeps the command target on the focused editor when another session registers in the background", () => {
        const store = new EditorSessionStore(vi.fn());
        const focused = new FakeEditorHandle("/repo/1.bpmn");
        focused.active = true;
        store.register(focused);

        store.register(new FakeEditorHandle("/repo/2.bpmn"));

        expect(store.getActiveEditorId()).toBe(focused.id);
    });

    it("keeps the command target on the diagram focused last when a session registers while a text editor has focus", () => {
        const store = new EditorSessionStore(vi.fn());
        const focusedLast = new FakeEditorHandle("/repo/1.bpmn");
        store.register(focusedLast);
        store.subscribeToTabChangeEvent(focusedLast.id);
        focusedLast.becomeActive();
        focusedLast.loseFocus();

        store.register(new FakeEditorHandle("/repo/2.bpmn"));

        expect(store.getActiveEditorId()).toBe(focusedLast.id);
    });

    it("does not announce a target change when a session registers in the background", () => {
        const store = new EditorSessionStore(vi.fn());
        const focused = new FakeEditorHandle("/repo/1.bpmn");
        focused.active = true;
        store.register(focused);
        const announced: string[] = [];
        store.onDidChangeActiveEditor((editorId) => {
            announced.push(editorId);
        });

        store.register(new FakeEditorHandle("/repo/2.bpmn"));

        expect(announced).toEqual([]);
    });

    it("hands the command target to a session that registers focused", () => {
        const store = new EditorSessionStore(vi.fn());
        store.register(new FakeEditorHandle("/repo/1.bpmn"));
        const focused = new FakeEditorHandle("/repo/2.bpmn");
        focused.active = true;

        store.register(focused);

        expect(store.getActiveEditorId()).toBe(focused.id);
    });

    it("keeps the command target on a document whose session is replaced in the background", () => {
        const store = new EditorSessionStore(vi.fn());
        const original = new FakeEditorHandle(A_PATH);
        original.active = true;
        store.register(original);
        store.subscribeToDisposeEvent(original.id);
        store.register(new FakeEditorHandle("/repo/other.bpmn"));

        store.register(new FakeEditorHandle(A_PATH));

        expect(store.getActiveEditorId()).toBe(A_ID);
    });

    it("does not announce another target while the target's session is replaced", () => {
        const store = new EditorSessionStore(vi.fn());
        const original = new FakeEditorHandle(A_PATH);
        original.active = true;
        store.register(original);
        store.subscribeToDisposeEvent(original.id);
        store.register(new FakeEditorHandle("/repo/other.bpmn"));
        const announced: string[] = [];
        store.onDidChangeActiveEditor((editorId) => {
            announced.push(editorId);
        });

        store.register(new FakeEditorHandle(A_PATH));

        expect(announced).toEqual([]);
    });

    it("keeps the open count while a session is replaced", () => {
        const onOpenCountChanged = vi.fn();
        const store = new EditorSessionStore(onOpenCountChanged);
        const original = new FakeEditorHandle(A_PATH);
        store.register(original);
        store.subscribeToDisposeEvent(original.id);
        store.register(new FakeEditorHandle("/repo/other.bpmn"));

        store.register(new FakeEditorHandle(A_PATH));

        expect(onOpenCountChanged.mock.calls.map(([count]) => count)).toEqual([1, 2, 2]);
    });

    it("moves the command target to a background session once its panel becomes active", () => {
        const store = new EditorSessionStore(vi.fn());
        const focused = new FakeEditorHandle("/repo/1.bpmn");
        focused.active = true;
        store.register(focused);
        const background = new FakeEditorHandle("/repo/2.bpmn");
        store.register(background);
        store.subscribeToTabChangeEvent(background.id);

        focused.loseFocus();
        background.becomeActive();

        expect(store.getActiveEditorId()).toBe(background.id);
    });

    it("hands the command target back to the focused diagram when a background panel that registered as active turns inactive", () => {
        const store = new EditorSessionStore(vi.fn());
        const focused = new FakeEditorHandle("/repo/1.bpmn");
        focused.active = true;
        store.register(focused);
        store.subscribeToTabChangeEvent(focused.id);
        // Theia creates every custom-editor panel active and blurs a background one afterwards.
        const background = new FakeEditorHandle("/repo/2.bpmn");
        background.active = true;
        store.register(background);
        store.subscribeToTabChangeEvent(background.id);
        const announced: string[] = [];
        store.onDidChangeActiveEditor((editorId) => {
            announced.push(editorId);
        });

        background.loseFocus();

        expect(store.getActiveEditorId()).toBe(focused.id);
        expect(announced).toEqual([focused.id]);
    });

    it("keeps the command target on a diagram the host activated when it blurs while a background panel still reports active", () => {
        const store = new EditorSessionStore(vi.fn());
        const focused = new FakeEditorHandle("/repo/1.bpmn");
        focused.active = true;
        store.register(focused);
        store.subscribeToTabChangeEvent(focused.id);
        // Theia drops the blur of a background panel whose view state it cached before the panel existed.
        const neverBlurred = new FakeEditorHandle("/repo/2.bpmn");
        neverBlurred.active = true;
        store.register(neverBlurred);
        store.subscribeToTabChangeEvent(neverBlurred.id);
        focused.loseFocus();
        focused.becomeActive();
        const announced: string[] = [];
        store.onDidChangeActiveEditor((editorId) => {
            announced.push(editorId);
        });

        focused.loseFocus();

        expect(store.getActiveEditorId()).toBe(focused.id);
        expect(announced).toEqual([]);
    });

    it("keeps the command target on a diagram opened after an activation when it blurs while a background panel still reports active", () => {
        const store = new EditorSessionStore(vi.fn());
        const activated = new FakeEditorHandle("/repo/1.bpmn");
        activated.active = true;
        store.register(activated);
        store.subscribeToTabChangeEvent(activated.id);
        const neverBlurred = new FakeEditorHandle("/repo/2.bpmn");
        neverBlurred.active = true;
        store.register(neverBlurred);
        store.subscribeToTabChangeEvent(neverBlurred.id);
        activated.loseFocus();
        activated.becomeActive();
        const opened = new FakeEditorHandle("/repo/3.bpmn");
        opened.active = true;
        store.register(opened);
        store.subscribeToTabChangeEvent(opened.id);
        activated.loseFocus();

        opened.loseFocus();

        expect(store.getActiveEditorId()).toBe(opened.id);
    });

    it("ignores a blur from an old handle after a same-id replacement", () => {
        const store = new EditorSessionStore(vi.fn());
        const focused = new FakeEditorHandle("/repo/other.bpmn");
        focused.active = true;
        store.register(focused);
        const original = new FakeEditorHandle(A_PATH);
        original.active = true;
        store.register(original);
        store.subscribeToTabChangeEvent(original.id);
        store.register(new FakeEditorHandle(A_PATH));

        original.loseFocus();

        expect(store.getActiveEditorId()).toBe(A_ID);
    });

    it("stops reporting focus once the editor blurs or closes", () => {
        const store = new EditorSessionStore(vi.fn());
        const blurred = new FakeEditorHandle("/repo/1.bpmn");
        const closed = new FakeEditorHandle("/repo/2.bpmn");
        [blurred, closed].forEach((handle) => {
            handle.active = true;
            store.register(handle);
        });

        blurred.loseFocus();
        store.unregister(closed.id, closed);

        expect(store.isFocused(blurred.id)).toBe(false);
        expect(store.isFocused(closed.id)).toBe(false);
        expect(store.isFocused("file:///repo/never-opened.bpmn")).toBe(false);
        expect(store.getFocusedEditorId()).toBeUndefined();
    });

    // ─── dispose (via the dispose-event path) ────────────────────────────────

    it("disposing the active editor hands the target back to the editor focused before it", () => {
        const onOpenCountChanged = vi.fn();
        const store = new EditorSessionStore(onOpenCountChanged);
        const focusedBefore = new FakeEditorHandle("/repo/1.bpmn");
        const background = new FakeEditorHandle("/repo/2.bpmn");
        const active = new FakeEditorHandle("/repo/3.bpmn");
        const activeDisposeListener = vi.spyOn(active, "onDidDispose");
        focusedBefore.active = true;
        active.active = true;
        [focusedBefore, background, active].forEach((handle) => {
            store.register(handle);
            store.subscribeToDisposeEvent(handle.id);
        });

        // Fires only the dispose event, so the store itself must dispose the handle.
        activeDisposeListener.mock.calls[0][0]();

        expect(active.disposed).toBe(true);
        expect(store.getActiveEditorId()).toBe(focusedBefore.id);
        expect(onOpenCountChanged).toHaveBeenLastCalledWith(2);
    });

    it("disposing the last editor clears the active pointer", () => {
        const store = new EditorSessionStore(vi.fn());
        const only = new FakeEditorHandle("/repo/1.bpmn");
        store.register(only);
        store.subscribeToDisposeEvent(only.id);

        only.dispose();

        expect(() => store.getActiveEditorId()).toThrow("No active editor.");
    });

    it("disposing a non-active editor leaves the active pointer untouched", () => {
        const store = new EditorSessionStore(vi.fn());
        const background = new FakeEditorHandle("/repo/1.bpmn");
        const active = new FakeEditorHandle("/repo/2.bpmn");
        active.active = true;
        store.register(background);
        store.register(active);
        store.subscribeToDisposeEvent(background.id);

        background.dispose();

        expect(store.getActiveEditorId()).toBe(active.id);
    });

    it("runs the caller's onDispose after store bookkeeping", () => {
        const store = new EditorSessionStore(vi.fn());
        const handle = new FakeEditorHandle(A_PATH);
        const onDispose = vi.fn();
        store.register(handle);
        store.subscribeToDisposeEvent(handle.id, onDispose);

        handle.dispose();

        expect(onDispose).toHaveBeenCalledOnce();
    });

    it("retires an old handle before registering a same-id replacement", () => {
        const store = new EditorSessionStore(vi.fn());
        const original = new FakeEditorHandle(A_PATH);
        const replacement = new FakeEditorHandle(A_PATH);
        const originalDisposeListener = vi.spyOn(original, "onDidDispose");
        const onDispose = vi.fn();
        store.register(original);
        store.subscribeToDisposeEvent(original.id, onDispose);
        store.register(replacement);

        expect(store.captureEditorSession(A_ID)).toBe(replacement);
        expect(original.disposed).toBe(true);
        expect(replacement.disposed).toBe(false);
        expect(onDispose).toHaveBeenCalledOnce();

        // A late dispose event from the retired handle must not run onDispose again.
        originalDisposeListener.mock.calls[0][0]();
        expect(onDispose).toHaveBeenCalledOnce();
    });

    // ─── subscription wiring captures editorId at subscription time ──────────

    it("subscribeToMessageEvent reports the subscribed editorId, not the active one", () => {
        const store = new EditorSessionStore(vi.fn());
        const subscribed = new FakeEditorHandle("/repo/1.bpmn");
        const laterActive = new FakeEditorHandle("/repo/2.bpmn");
        store.register(subscribed);
        const received = vi.fn();
        store.subscribeToMessageEvent(subscribed.id, received);
        // A second editor becomes active after the subscription is wired.
        laterActive.active = true;
        store.register(laterActive);

        subscribed.receive(aCommand);

        expect(received).toHaveBeenCalledWith(aCommand, subscribed.id);
    });

    it("ignores messages from an old handle after a same-id replacement", () => {
        const store = new EditorSessionStore(vi.fn());
        const original = new FakeEditorHandle(A_PATH);
        const replacement = new FakeEditorHandle(A_PATH);
        const originalMessageListener = vi.spyOn(original, "onDidReceiveMessage");
        const received = vi.fn();
        store.register(original);
        store.subscribeToMessageEvent(original.id, received);
        store.register(replacement);

        // Retiring detaches the listener, so play a message the host still delivers to it.
        originalMessageListener.mock.calls[0][0](aCommand);

        expect(received).not.toHaveBeenCalled();
    });

    it("ignores document changes from an old handle after a same-id replacement", () => {
        const store = new EditorSessionStore(vi.fn());
        const original = new FakeEditorHandle(A_PATH);
        const replacement = new FakeEditorHandle(A_PATH);
        const originalDocumentListener = vi.spyOn(original, "onDidChangeDocument");
        const received = vi.fn();
        store.register(original);
        store.subscribeToDocumentChangeEvent(original.id, received);
        store.register(replacement);

        // Retiring detaches the listener, so play a change the host still delivers to it.
        originalDocumentListener.mock.calls[0][0]({} as DocumentChangeEvent);

        expect(received).not.toHaveBeenCalled();
    });

    it("tracks whether the latest normal sync reached the session document", () => {
        const store = new EditorSessionStore(vi.fn());
        const handle = new FakeEditorHandle(A_PATH, { content: "first\r\nline" });
        store.register(handle);
        const session = store.captureEditorSession(handle.id)!;

        store.recordDocumentSync(handle.id, session, "first\nline");
        expect(store.isLatestDocumentSyncApplied(handle.id, session)).toBe(true);

        store.recordDocumentSync(handle.id, session, "different");
        expect(store.isLatestDocumentSyncApplied(handle.id, session)).toBe(false);
    });

    it("does not serialize unrelated webview messages", async () => {
        const store = new EditorSessionStore(vi.fn());
        const handle = new FakeEditorHandle(A_PATH);
        let finishFirst: () => void = () => {};
        const firstPending = new Promise<void>((resolve) => {
            finishFirst = resolve;
        });
        const processed: string[] = [];
        store.register(handle);
        store.subscribeToMessageEvent(handle.id, async (message) => {
            processed.push(`${message.type}:start`);
            if (message === aCommand) {
                await firstPending;
            }
            processed.push(`${message.type}:end`);
        });

        handle.receive(aCommand);
        handle.receive(anotherCommand);

        expect(processed).toEqual([
            "command:start",
            "another-command:start",
            "another-command:end",
        ]);
        finishFirst();
        await vi.waitFor(() => expect(processed).toContain("command:end"));

        expect(processed).toEqual([
            "command:start",
            "another-command:start",
            "another-command:end",
            "command:end",
        ]);
    });

    it("queues host work behind earlier ordering-sensitive work", async () => {
        const store = new EditorSessionStore(vi.fn());
        const handle = new FakeEditorHandle(A_PATH);
        let finishMessage: () => void = () => {};
        const messagePending = new Promise<void>((resolve) => {
            finishMessage = resolve;
        });
        const processed: string[] = [];
        store.register(handle);
        const messageWork = store.runInEditorQueue(handle.id, async () => {
            processed.push("message:start");
            await messagePending;
            processed.push("message:end");
        });

        const hostWork = store.runInEditorQueue(handle.id, () => {
            processed.push("host");
        });

        expect(processed).toEqual(["message:start"]);
        finishMessage();
        await messageWork;
        await hostWork;

        expect(processed).toEqual(["message:start", "message:end", "host"]);
    });

    it("drops queued work from a disposed session without blocking its replacement", async () => {
        const store = new EditorSessionStore(vi.fn());
        const original = new FakeEditorHandle(A_PATH);
        let finishOriginal: () => void = () => {};
        const originalPending = new Promise<void>((resolve) => {
            finishOriginal = resolve;
        });
        const staleWork = vi.fn();
        const replacementWork = vi.fn();
        store.register(original);
        store.subscribeToDisposeEvent(original.id);

        const running = store.runInEditorQueue(original.id, () => originalPending);
        const stale = store.runInEditorQueue(original.id, staleWork);
        original.dispose();
        store.register(new FakeEditorHandle(A_PATH));

        await store.runInEditorQueue(A_ID, replacementWork);
        expect(replacementWork).toHaveBeenCalledOnce();
        expect(staleWork).not.toHaveBeenCalled();

        finishOriginal();
        await running;
        await stale;
        expect(staleWork).not.toHaveBeenCalled();
    });

    // ─── reload ──────────────────────────────────────────────────────────────

    it("reload delegates to the addressed handle", () => {
        const store = new EditorSessionStore(vi.fn());
        const handle = new FakeEditorHandle(A_PATH);
        store.register(handle);

        store.reload(A_ID);

        expect(handle.reloadCount).toBe(1);
    });

    it("reload throws when the host's handle does not support it", () => {
        const store = new EditorSessionStore(vi.fn());
        const handle = new FakeEditorHandle(A_PATH);
        // A bridge/IntelliJ handle omits reload; the store must fail loudly
        // rather than silently no-op.
        (handle as { reload?: unknown }).reload = undefined;
        store.register(handle);

        expect(() => store.reload(A_ID)).toThrow("does not support reloading");
    });

    it("subscribeToSettingChangeEvent reports the subscribed editorId, not the active one", () => {
        const store = new EditorSessionStore(vi.fn());
        const subscribed = new FakeEditorHandle("/repo/1.bpmn");
        const laterActive = new FakeEditorHandle("/repo/2.bpmn");
        store.register(subscribed);
        const received = vi.fn<(event: SettingChange, editorId: string) => void>();
        store.subscribeToSettingChangeEvent(subscribed.id, received);
        laterActive.active = true;
        store.register(laterActive);

        subscribed.changeSetting("language");

        expect(received).toHaveBeenCalledOnce();
        const [[event, editorId]] = received.mock.calls;
        expect(editorId).toBe(subscribed.id);
        expect(event.affects("language")).toBe(true);
    });

    describe("resolving the command target against its page", () => {
        function open() {
            const store = new EditorSessionStore(vi.fn());
            const handle = new FakeEditorHandle(A_PATH);
            store.register(handle);
            return { store, handle };
        }

        it("acts on a shown target", () => {
            const { store } = open();

            expect(store.reachCommandTarget()).toEqual({ kind: "act", editorId: A_ID });
        });

        it("refuses a target whose page is kept hidden, and acts again once it is shown", () => {
            const { store, handle } = open();

            handle.hidePage({ keep: true });
            const hidden = store.reachCommandTarget();
            handle.showPage();

            expect(hidden).toEqual({ kind: "refuse" });
            expect(store.reachCommandTarget()).toEqual({ kind: "act", editorId: A_ID });
        });

        it("refuses a target whose page is unloaded", () => {
            const { store, handle } = open();
            handle.hidePage({ keep: false });

            expect(store.reachCommandTarget()).toEqual({ kind: "refuse" });
        });

        it("refuses with no editor open", () => {
            const store = new EditorSessionStore(vi.fn());

            expect(store.reachCommandTarget()).toEqual({ kind: "refuse" });
        });

        it("acts on a target whose host does not report its page's visibility", () => {
            const store = new EditorSessionStore(vi.fn());
            const handle = new FakeEditorHandle(A_PATH);
            Object.assign(handle, { pageVisibility: undefined });
            store.register(handle);

            expect(store.reachCommandTarget()).toEqual({ kind: "act", editorId: A_ID });
        });

        // Its page still shows the text from before the outside change.
        it("refuses a hidden target that is owed an outside change", async () => {
            const { store, handle } = open();
            store.subscribeToOwedPostEvent(A_ID, "document", () => undefined);
            handle.hidePage({ keep: true });
            await store.postDocumentRender(A_ID, aCommand);

            expect(store.reachCommandTarget()).toEqual({ kind: "refuse" });
        });

        it("hands a subscriber only the replies of the editor it subscribed to", () => {
            const { store, handle } = open();
            const other = new FakeEditorHandle("/repo/b.bpmn");
            store.register(other);
            store.setActiveEditor(other.id);
            const received: Command[] = [];

            store.subscribeToEditorMessage(A_ID, (message) => received.push(message));
            other.receive(anotherCommand);
            handle.receive(aCommand);

            expect(received).toEqual([aCommand]);
        });
    });

    // ─── postUnlessUnloaded ──────────────────────────────────────────────────

    describe("posting to an editor whose page may be unloaded", () => {
        function open() {
            const store = new EditorSessionStore(vi.fn());
            const handle = new FakeEditorHandle(A_PATH);
            store.register(handle);
            return { store, handle };
        }

        it("reports a delivered message as sent", async () => {
            const { store, handle } = open();

            await expect(store.postUnlessUnloaded(A_ID, aCommand)).resolves.toBe("sent");
            expect(handle.posted).toEqual([aCommand]);
        });

        it("keeps a message back from an unloaded page without failing", async () => {
            const { store, handle } = open();
            handle.page = "unloaded";

            await expect(store.postUnlessUnloaded(A_ID, aCommand)).resolves.toBe("unloaded");
        });

        it("tells a message the host dropped apart from an unloaded page", async () => {
            const { store, handle } = open();
            vi.spyOn(handle, "postMessage").mockResolvedValue(false);

            await expect(store.postUnlessUnloaded(A_ID, aCommand)).resolves.toBe("undelivered");
        });

        it("still fails on any other error", async () => {
            const { store, handle } = open();
            const failure = new Error("Webview disposed");
            vi.spyOn(handle, "postMessage").mockRejectedValue(failure);

            await expect(store.postUnlessUnloaded(A_ID, aCommand)).rejects.toBe(failure);
        });
    });

    describe("rendering the document of a page that may be hidden", () => {
        function open() {
            const store = new EditorSessionStore(vi.fn());
            const handle = new FakeEditorHandle(A_PATH);
            store.register(handle);
            const paid: string[] = [];
            store.subscribeToOwedPostEvent(A_ID, "document", () => paid.push("document"));
            return { store, handle, paid };
        }

        it("posts the render to a shown page", async () => {
            const { store, handle } = open();

            await expect(store.postDocumentRender(A_ID, aCommand, 0)).resolves.toBe("sent");
            expect(handle.posted).toEqual([aCommand]);
        });

        it("keeps the render from a page kept hidden and asks for it once when the page is shown", async () => {
            const { store, handle, paid } = open();
            handle.hidePage({ keep: true });

            await expect(store.postDocumentRender(A_ID, aCommand, 0)).resolves.toBe("owed");
            handle.showPage();
            handle.showPage();

            expect({ posted: handle.posted, paid }).toEqual({
                posted: [],
                paid: ["document"],
            });
        });

        it("asks for nothing when a page is shown that was owed nothing", () => {
            const { handle, paid } = open();
            handle.hidePage({ keep: true });

            handle.showPage();

            expect(paid).toEqual([]);
        });

        // The torn-down page asks for its document itself when it loads again.
        it("answers unloaded for a torn-down page and owes it nothing", async () => {
            const { store, handle, paid } = open();
            handle.hidePage({ keep: false });

            await expect(store.postDocumentRender(A_ID, aCommand, 0)).resolves.toBe("unloaded");
            handle.showPage();

            expect(paid).toEqual([]);
        });

        it("posts to a host that does not report its page's visibility", async () => {
            const store = new EditorSessionStore(vi.fn());
            const handle = new FakeEditorHandle(A_PATH);
            Object.assign(handle, { pageVisibility: undefined });
            store.register(handle);
            store.subscribeToOwedPostEvent(A_ID, "document", () => undefined);

            await expect(store.postDocumentRender(A_ID, aCommand, 0)).resolves.toBe("sent");
        });

        // Nothing would pay the debt, so the page would keep its old text.
        it("posts to a page kept hidden when nothing renders it once shown", async () => {
            const store = new EditorSessionStore(vi.fn());
            const handle = new FakeEditorHandle(A_PATH);
            store.register(handle);
            handle.hidePage({ keep: true });

            await expect(store.postDocumentRender(A_ID, aCommand, 0)).resolves.toBe("sent");
            expect(handle.posted).toEqual([aCommand]);
        });

        it("asks a replaced session for nothing", async () => {
            const { store, handle, paid } = open();
            handle.hidePage({ keep: true });
            await store.postDocumentRender(A_ID, aCommand, 0);

            store.register(new FakeEditorHandle(A_PATH));
            handle.showPage();

            expect(paid).toEqual([]);
        });

        describe("keeping the text of the revision the page was sent", () => {
            /** Sends the render at revision 1, then records twenty newer revisions. */
            async function renderThenMoveOn(page: "shown" | "keptHidden" | "unloaded") {
                const { store, handle } = open();
                store.recordRevisionText(A_ID, handle, 1, "sent to the page");
                if (page !== "shown") handle.hidePage({ keep: page === "keptHidden" });
                await store.postDocumentRender(A_ID, aCommand, 1);
                for (let revision = 2; revision <= 21; revision++) {
                    store.recordRevisionText(A_ID, handle, revision, `outside ${revision}`);
                }
                return store.textAtRevision(A_ID, handle, 1);
            }

            it.each([
                { page: "shown", kept: "sent to the page" },
                { page: "keptHidden", kept: undefined },
                { page: "unloaded", kept: undefined },
            ] as const)("on a $page page: $kept", async ({ page, kept }) => {
                await expect(renderThenMoveOn(page)).resolves.toBe(kept);
            });

            it.each([
                { page: "this session's", kept: "imported" },
                { page: "a replaced session's", kept: undefined },
            ] as const)("keeps the text $page page reported importing", ({ page, kept }) => {
                const { store, handle } = open();
                const current = page === "this session's" ? handle : new FakeEditorHandle(A_PATH);
                if (current !== handle) store.register(current);
                store.recordRevisionText(A_ID, current, 1, "imported");

                store.recordPageImport(A_ID, handle, 1);
                for (let revision = 2; revision <= 21; revision++) {
                    store.recordRevisionText(A_ID, current, revision, `outside ${revision}`);
                }

                expect(store.textAtRevision(A_ID, current, 1)).toBe(kept);
            });

            it("keeps nothing for a render the page did not take", async () => {
                const { store, handle } = open();
                store.recordRevisionText(A_ID, handle, 1, "sent to the page");
                vi.spyOn(handle, "postMessage").mockResolvedValue(false);

                await store.postDocumentRender(A_ID, aCommand, 1);
                for (let revision = 2; revision <= 21; revision++) {
                    store.recordRevisionText(A_ID, handle, revision, `outside ${revision}`);
                }

                expect(store.textAtRevision(A_ID, handle, 1)).toBeUndefined();
            });
        });

        it.each([
            { page: "shown", owesDocument: false },
            { page: "keptHidden", owesDocument: true },
            { page: "unloaded", owesDocument: false },
        ] as const)(
            "says whether a $page page owes its document",
            async ({ page, owesDocument }) => {
                const { store, handle } = open();
                if (page !== "shown") handle.hidePage({ keep: page === "keptHidden" });

                await store.postDocumentRender(A_ID, aCommand, 0);

                expect([
                    store.owesDocument(A_ID),
                    store.owesDocument("file:///elsewhere.bpmn"),
                ]).toEqual([owesDocument, false]);
            },
        );

        it("asks for the document before the language when both were kept from the page", async () => {
            const { store, handle, paid } = open();
            store.subscribeToOwedPostEvent(A_ID, "language", () => paid.push("language"));
            handle.hidePage({ keep: true });

            store.pushLanguage(A_ID, "de", { logError: vi.fn() } as unknown as LoggerPort);
            await store.postDocumentRender(A_ID, aCommand, 0);
            handle.showPage();

            expect({ posted: handle.posted, paid }).toEqual({
                posted: [],
                paid: ["document", "language"],
            });
        });
    });

    describe("pushing the language", () => {
        function open() {
            const store = new EditorSessionStore(vi.fn());
            const handle = new FakeEditorHandle(A_PATH);
            store.register(handle);
            const logger = { logError: vi.fn() } as unknown as LoggerPort;
            return { store, handle, logger };
        }

        it("tells the editor the language", () => {
            const { store, handle, logger } = open();

            store.pushLanguage(A_ID, "de", logger);

            expect(handle.posted).toEqual([new LanguageQuery("de")]);
        });

        it("passes an unloaded editor by quietly", async () => {
            const { store, handle, logger } = open();
            handle.page = "unloaded";

            store.pushLanguage(A_ID, "de", logger);
            await vi.waitFor(() => Promise.resolve());

            expect(logger.logError).not.toHaveBeenCalled();
        });

        // The page re-imports to draw the new language, so it waits like a document render.
        it("keeps the language from a page kept hidden and asks for it once when the page is shown", () => {
            const { store, handle, logger } = open();
            const paid: string[] = [];
            store.subscribeToOwedPostEvent(A_ID, "language", () => paid.push("language"));
            handle.hidePage({ keep: true });

            store.pushLanguage(A_ID, "de", logger);
            handle.showPage();

            expect({ posted: handle.posted, paid }).toEqual({
                posted: [],
                paid: ["language"],
            });
        });

        it("logs any other failure", async () => {
            const { store, handle, logger } = open();
            const failure = new Error("Webview disposed");
            vi.spyOn(handle, "postMessage").mockRejectedValue(failure);

            store.pushLanguage(A_ID, "de", logger);

            await vi.waitFor(() => expect(logger.logError).toHaveBeenCalledWith(failure));
        });
    });
});
