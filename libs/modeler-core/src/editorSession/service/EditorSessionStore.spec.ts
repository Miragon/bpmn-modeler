import { describe, expect, it, vi } from "vitest";

import { type Command, LanguageQuery } from "@miragon/bpmn-modeler-shared";

import type { LoggerPort } from "../../kernel/port/hostPorts";
import { FakeEditorHandle } from "../../testing";
import type { DocumentChangeEvent, SettingChange } from "../domain/EditorSession";
import { EditorSessionStore, type PostOutcome } from "./EditorSessionStore";

const A_PATH = "/repo/a.bpmn";
const A_ID = "file:///repo/a.bpmn";

const aCommand = { type: "command" } as unknown as Command;
const anotherCommand = { type: "another-command" } as unknown as Command;
const aHiddenRender = { type: "command", hidden: true } as unknown as Command;
const aRender = ({ hidden }: { hidden: boolean }): Command => (hidden ? aHiddenRender : aCommand);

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

    describe("the base of the page's next sync", () => {
        function open() {
            const store = new EditorSessionStore(vi.fn());
            const handle = new FakeEditorHandle(A_PATH);
            store.register(handle);
            const session = store.captureEditorSession(A_ID)!;
            return { store, handle, session };
        }

        const synced = (revision: number, content: string) => ({ revision, content });

        it("keeps the page's last edit for the exact session only", () => {
            const { store, session } = open();
            const otherSession = new FakeEditorHandle(A_PATH);

            store.recordPageEdit(A_ID, session, synced(0, "synced"), "applied");
            store.recordPageEdit(A_ID, otherSession, synced(0, "not this session's"), "applied");

            expect([
                store.pageEditBase(A_ID, session, { revision: 0 }),
                store.pageEditBase(A_ID, otherSession, { revision: 0 }),
                store.pageEditBase("file:///repo/unknown.bpmn", session, { revision: 0 }),
            ]).toEqual(["synced", undefined, undefined]);
        });

        it("keeps a session's base when the same session registers again", () => {
            const { store, handle, session } = open();
            store.recordPageEdit(A_ID, session, synced(0, "synced"), "applied");

            store.register(handle);

            expect(store.pageEditBase(A_ID, session, { revision: 0 })).toBe("synced");
        });

        it("starts a same-id replacement with no base and ignores a record from the replaced session", () => {
            const { store, session: replaced } = open();
            store.recordPageEdit(A_ID, replaced, synced(0, "replaced session's sync"), "applied");
            const replacement = new FakeEditorHandle(A_PATH);
            store.register(replacement);

            store.recordPageEdit(
                A_ID,
                replaced,
                synced(1, "late sync of the replaced session"),
                "applied",
            );

            expect([
                store.pageEditBase(A_ID, replacement, { revision: 0 }),
                store.pageEditBase(A_ID, replacement, { revision: 1 }),
            ]).toEqual([undefined, undefined]);
        });

        it("forgets a session's base when it is unregistered", () => {
            const { store, handle, session } = open();
            store.recordPageEdit(A_ID, session, synced(0, "synced"), "applied");

            store.unregister(A_ID, session);
            store.register(handle);

            expect(store.pageEditBase(A_ID, session, { revision: 0 })).toBeUndefined();
        });

        it("forgets every session's base when the store is disposed, and keeps none recorded after", () => {
            const { store, session } = open();
            store.recordPageEdit(A_ID, session, synced(0, "synced"), "applied");

            store.dispose();
            expect(store.pageEditBase(A_ID, session, { revision: 0 })).toBeUndefined();

            store.recordPageEdit(
                A_ID,
                session,
                synced(1, "after the store was disposed"),
                "applied",
            );
            expect(store.pageEditBase(A_ID, session, { revision: 1 })).toBeUndefined();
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

        // Its page may still show the text from before the outside change.
        it("refuses a hidden target that is owed an outside change", async () => {
            const { store, handle } = open();
            store.subscribeToOwedPostEvent(A_ID, "document", () => undefined);
            handle.hidePage({ keep: true });
            await store.postDocumentRender(A_ID, aRender);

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

        it("keeps a message back from a page that reloads until the new page asks for its document", async () => {
            const { store, handle } = open();

            store.reload(A_ID);
            const whileReloading = await store.postUnlessUnloaded(A_ID, aCommand);
            const render = await store.postDocumentRender(A_ID, () => aCommand);
            store.pageAskedForDocument(A_ID);
            const afterwards = await store.postUnlessUnloaded(A_ID, aCommand);

            expect([whileReloading, render, afterwards]).toEqual(["unloaded", "unloaded", "sent"]);
            expect(handle.posted).toEqual([aCommand]);
        });

        it("keeps posting to a page its host flushes before it reloads it", async () => {
            const { store, handle } = open();
            handle.reloadsAfterFlush = true;

            store.reload(A_ID);

            await expect(store.postUnlessUnloaded(A_ID, aCommand)).resolves.toBe("sent");
            expect(handle.posted).toEqual([aCommand]);
        });

        it("reloads one editor's page only", async () => {
            const { store } = open();
            const other = new FakeEditorHandle("/repo/b.bpmn");
            store.register(other);

            store.reload(A_ID);

            await expect(store.postUnlessUnloaded(other.id, aCommand)).resolves.toBe("sent");
        });

        it("starts a session that replaced a reloading one with its page loaded", async () => {
            const { store } = open();
            store.reload(A_ID);

            const reopened = new FakeEditorHandle(A_PATH);
            store.register(reopened);

            await expect(store.postUnlessUnloaded(A_ID, aCommand)).resolves.toBe("sent");
            expect(reopened.posted).toEqual([aCommand]);
        });

        it("keeps a page loaded that asks for its document without a reload", async () => {
            const { store } = open();

            store.pageAskedForDocument(A_ID);

            await expect(store.postUnlessUnloaded(A_ID, aCommand)).resolves.toBe("sent");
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

            await expect(store.postDocumentRender(A_ID, aRender)).resolves.toBe("sent");
            expect(handle.posted).toEqual([aCommand]);
        });

        it("posts the render to a page kept hidden marked hidden, and asks once on show for it unmarked", async () => {
            const { store, handle, paid } = open();
            handle.hidePage({ keep: true });

            await expect(store.postDocumentRender(A_ID, aRender)).resolves.toBe("sent");
            handle.showPage();
            handle.showPage();

            expect({ posted: handle.posted, paid }).toEqual({
                posted: [aHiddenRender],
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

            await expect(store.postDocumentRender(A_ID, aRender)).resolves.toBe("unloaded");
            handle.showPage();

            expect(paid).toEqual([]);
        });

        it("posts to a host that does not report its page's visibility", async () => {
            const store = new EditorSessionStore(vi.fn());
            const handle = new FakeEditorHandle(A_PATH);
            Object.assign(handle, { pageVisibility: undefined });
            store.register(handle);
            store.subscribeToOwedPostEvent(A_ID, "document", () => undefined);

            await expect(store.postDocumentRender(A_ID, aRender)).resolves.toBe("sent");
        });

        // Nothing would post it unmarked on show, so the page would keep the hidden cadence.
        it("posts unmarked to a page kept hidden when nothing renders it once shown", async () => {
            const store = new EditorSessionStore(vi.fn());
            const handle = new FakeEditorHandle(A_PATH);
            store.register(handle);
            handle.hidePage({ keep: true });

            await expect(store.postDocumentRender(A_ID, aRender)).resolves.toBe("sent");
            expect(handle.posted).toEqual([aCommand]);
        });

        it("asks a replaced session for nothing", async () => {
            const { store, handle, paid } = open();
            handle.hidePage({ keep: true });
            await store.postDocumentRender(A_ID, aRender);

            store.register(new FakeEditorHandle(A_PATH));
            handle.showPage();

            expect(paid).toEqual([]);
        });

        it.each([
            { page: "shown", hidden: undefined, owesDocument: false },
            { page: "keptHidden", hidden: { keep: true }, owesDocument: true },
            { page: "unloaded", hidden: { keep: false }, owesDocument: false },
        ])("says whether a $page page owes its document", async ({ hidden, owesDocument }) => {
            const { store, handle } = open();
            if (hidden) handle.hidePage(hidden);

            await store.postDocumentRender(A_ID, aRender);

            expect([
                store.owesDocument(A_ID),
                store.owesDocument("file:///elsewhere.bpmn"),
            ]).toEqual([owesDocument, false]);
        });

        it("asks for the document before the language when both were kept from the page", async () => {
            const { store, handle, paid } = open();
            store.subscribeToOwedPostEvent(A_ID, "language", () => paid.push("language"));
            handle.hidePage({ keep: true });

            store.pushLanguage(A_ID, "de", { logError: vi.fn() } as unknown as LoggerPort);
            await store.postDocumentRender(A_ID, aRender);
            handle.showPage();

            expect({ posted: handle.posted, paid }).toEqual({
                posted: [aHiddenRender],
                paid: ["document", "language"],
            });
        });
    });

    describe("parking a heavy page kept hidden", () => {
        const PARKS = { parks: true };

        /** A page sent revision 1, which it reported importing in `importMs`. */
        async function openImported({ importMs = 1200 }: { importMs?: number } = {}) {
            const store = new EditorSessionStore(vi.fn());
            const handle = new FakeEditorHandle(A_PATH);
            store.register(handle);
            store.subscribeToOwedPostEvent(A_ID, "document", () => undefined);
            await store.postDocumentRender(A_ID, aRender, { revision: 1, ...PARKS });
            store.pageImported(A_ID, 1, importMs);
            return { store, handle, session: store.captureEditorSession(A_ID)! };
        }

        it("parks a heavy caught-up page kept hidden instead of posting its render", async () => {
            const { store, handle } = await openImported();
            handle.hidePage({ keep: true });

            await expect(
                store.postDocumentRender(A_ID, aRender, { revision: 2, ...PARKS }),
            ).resolves.toBe("parked");
            expect(handle.posted).toEqual([aCommand]);
        });

        it("posts the render marked hidden to a light page", async () => {
            const { store, handle } = await openImported({ importMs: 200 });
            handle.hidePage({ keep: true });

            await expect(
                store.postDocumentRender(A_ID, aRender, { revision: 2, ...PARKS }),
            ).resolves.toBe("sent");
            expect(handle.posted).toEqual([aCommand, aHiddenRender]);
        });

        // It may still import that render, or hold an edit made during its import.
        it("posts the render marked hidden while the page has not imported the last one it was sent", async () => {
            const { store, handle } = await openImported();
            await store.postDocumentRender(A_ID, aRender, { revision: 2, ...PARKS });
            handle.hidePage({ keep: true });

            await expect(
                store.postDocumentRender(A_ID, aRender, { revision: 3, ...PARKS }),
            ).resolves.toBe("sent");
            expect(handle.posted).toEqual([aCommand, aCommand, aHiddenRender]);
        });

        it("posts to a page that cannot be parked as before", async () => {
            const { store, handle } = await openImported();
            handle.parksNoPage = true;
            handle.hidePage({ keep: true });

            await expect(
                store.postDocumentRender(A_ID, aRender, { revision: 2, ...PARKS }),
            ).resolves.toBe("sent");
            expect(handle.posted).toEqual([aCommand, aHiddenRender]);
        });

        it("posts a render that may not park the page marked hidden", async () => {
            const { store, handle } = await openImported();
            handle.hidePage({ keep: true });

            await expect(store.postDocumentRender(A_ID, aRender, { revision: 2 })).resolves.toBe(
                "sent",
            );
            expect(handle.posted).toEqual([aCommand, aHiddenRender]);
        });

        it("answers parked to every render while a park runs, shown or not", async () => {
            const { store, handle, session } = await openImported();
            store.beginPark(A_ID, session);

            await expect(
                store.postDocumentRender(A_ID, aRender, { revision: 2, ...PARKS }),
            ).resolves.toBe("parked");
            await expect(store.postDocumentRender(A_ID, aRender, { revision: 2 })).resolves.toBe(
                "parked",
            );
            expect(handle.posted).toEqual([aCommand]);
        });

        // It lives until the host blanks it; one the park keeps would miss what was held back.
        it("posts to a page while its park flushes", async () => {
            const { store, handle, session } = await openImported();
            handle.hidePage({ keep: true });
            store.beginPark(A_ID, session);

            await expect(store.postUnlessUnloaded(A_ID, anotherCommand)).resolves.toBe("sent");
            expect(handle.posted).toEqual([aCommand, anotherCommand]);
        });

        // A script tab's edit goes to the core's writer then, not into a page about to go blank.
        it("answers unloaded to an edit while a park runs, and says the page owes its document", async () => {
            const { store, handle, session } = await openImported();
            handle.hidePage({ keep: true });
            store.beginPark(A_ID, session);

            await expect(store.postEdit(A_ID, anotherCommand)).resolves.toBe("unloaded");
            expect(store.owesDocument(A_ID)).toBe(true);
            expect(handle.posted).toEqual([aCommand]);
        });

        it.each<{
            case: string;
            ends: (store: EditorSessionStore, session: object) => void;
            outcome: PostOutcome;
            posted: number;
        }>([
            {
                case: "kept the page",
                ends: (store, session) => store.abortPark(A_ID, session),
                outcome: "sent",
                posted: 1,
            },
            {
                case: "blanked the page",
                ends: (store, session) => store.completePark(A_ID, session),
                outcome: "unloaded",
                posted: 0,
            },
            {
                case: "ended with its editor",
                ends: (store, session) => store.unregister(A_ID, session),
                outcome: "unloaded",
                posted: 0,
            },
        ])(
            "posts an edit that waits for the park once the park $case",
            async ({ ends, outcome, posted }) => {
                const { store, handle, session } = await openImported();
                handle.hidePage({ keep: true });
                store.beginPark(A_ID, session);

                const edit = store.postEdit(A_ID, anotherCommand, { waitsForPage: true });
                await Promise.resolve();
                const postedDuringPark = handle.posted.length;
                ends(store, session);

                await expect(edit).resolves.toBe(outcome);
                expect(postedDuringPark).toBe(1);
                expect(handle.posted).toHaveLength(1 + posted);
            },
        );

        it("posts an edit that waits for the park to a page no park flushes at once", async () => {
            const { store, handle } = await openImported();
            handle.hidePage({ keep: true });

            await expect(
                store.postEdit(A_ID, anotherCommand, { waitsForPage: true }),
            ).resolves.toBe("sent");
            expect(handle.posted).toEqual([aCommand, anotherCommand]);
        });

        it("keeps every post back from a parked page until the booted page asks for its document", async () => {
            const { store, handle, session } = await openImported();
            handle.hidePage({ keep: true });
            store.beginPark(A_ID, session);

            expect(store.completePark(A_ID, session)).toBe(true);
            const whileParked = await store.postUnlessUnloaded(A_ID, anotherCommand);
            handle.showPage();
            const whileBooting = await store.postUnlessUnloaded(A_ID, anotherCommand);
            const owedWhileBooting = store.owesDocument(A_ID);
            store.pageAskedForDocument(A_ID);
            const booted = await store.postUnlessUnloaded(A_ID, anotherCommand);

            expect(handle.parkCount).toBe(1);
            expect([whileParked, whileBooting, owedWhileBooting, booted]).toEqual([
                "unloaded",
                "unloaded",
                true,
                "sent",
            ]);
        });

        it("parks nothing and takes posts again when the page was shown before the park completed", async () => {
            const { store, handle, session } = await openImported();
            handle.hidePage({ keep: true });
            store.beginPark(A_ID, session);
            handle.showPage();

            expect(store.completePark(A_ID, session)).toBe(false);
            await expect(store.postDocumentRender(A_ID, aRender, { revision: 2 })).resolves.toBe(
                "sent",
            );
            expect(handle.parkCount).toBe(0);
            expect(store.owesDocument(A_ID)).toBe(false);
        });

        // The flush answered before the show, and a command acts on a shown page.
        it("parks nothing when the page was shown and hidden again while its park flushed", async () => {
            const { store, handle, session } = await openImported();
            handle.hidePage({ keep: true });
            store.beginPark(A_ID, session);
            handle.showPage();
            handle.hidePage({ keep: true });

            expect(store.completePark(A_ID, session)).toBe(false);
            expect(handle.parkCount).toBe(0);
            await expect(store.postEdit(A_ID, anotherCommand)).resolves.toBe("sent");
        });

        it("parks a page shown and hidden before its park began", async () => {
            const { store, handle, session } = await openImported();
            handle.hidePage({ keep: true });
            handle.showPage();
            handle.hidePage({ keep: true });
            store.beginPark(A_ID, session);

            expect(store.completePark(A_ID, session)).toBe(true);
        });

        it("begins one park of a session at a time, and none of a replaced session", async () => {
            const { store, handle, session } = await openImported();
            handle.hidePage({ keep: true });

            const first = store.beginPark(A_ID, session);
            const whileRunning = store.beginPark(A_ID, session);
            store.abortPark(A_ID, session);
            const afterAbort = store.beginPark(A_ID, session);
            store.abortPark(A_ID, session);
            store.register(new FakeEditorHandle(A_PATH));
            const replaced = store.beginPark(A_ID, session);

            expect([first, whileRunning, afterAbort, replaced]).toEqual([true, false, true, false]);
        });

        it("takes edits again once a park is abandoned", async () => {
            const { store, handle, session } = await openImported();
            handle.hidePage({ keep: true });
            store.beginPark(A_ID, session);

            store.abortPark(A_ID, session);

            await expect(store.postEdit(A_ID, anotherCommand)).resolves.toBe("sent");
            expect(handle.parkCount).toBe(0);
        });

        it("leaves a session that replaced the one parking alone", async () => {
            const { store, handle, session } = await openImported();
            handle.hidePage({ keep: true });
            const replacement = new FakeEditorHandle(A_PATH);
            store.register(replacement);
            replacement.hidePage({ keep: true });

            store.beginPark(A_ID, session);
            const completed = store.completePark(A_ID, session);

            expect(completed).toBe(false);
            expect(replacement.parkCount).toBe(0);
            await expect(store.postEdit(A_ID, anotherCommand)).resolves.toBe("sent");
        });

        it("keeps a reload's gate when a park is abandoned", async () => {
            const { store, handle, session } = await openImported();
            handle.hidePage({ keep: true });
            store.beginPark(A_ID, session);
            store.reload(A_ID);

            store.abortPark(A_ID, session);

            await expect(store.postUnlessUnloaded(A_ID, anotherCommand)).resolves.toBe("unloaded");
        });

        describe("after the core handled an edit the page did not take", () => {
            /** The core wrote an edit at revision 2 while a park flushed the page, and the park gave up. */
            async function behindTheCore() {
                const opened = await openImported();
                const { store, handle, session } = opened;
                handle.hidePage({ keep: true });
                store.beginPark(A_ID, session);
                store.markHostDocumentUpdated(A_ID);
                store.markHostDocumentUpdated(A_ID);
                store.coreHandledEdit(A_ID, session);
                store.abortPark(A_ID, session);
                return opened;
            }

            // It would apply the edit to its older text and sync it over the core's write.
            it("answers unloaded to an edit until the page reported importing the core's write", async () => {
                const { store, handle } = await behindTheCore();
                await store.postDocumentRender(A_ID, aRender, { revision: 2 });

                const sentBehind = await store.postEdit(A_ID, anotherCommand);
                store.pageImported(A_ID, 1, 1200);
                const afterAnOlderImport = await store.postEdit(A_ID, anotherCommand);
                store.pageImported(A_ID, 2, 1200);
                const afterItsImport = await store.postEdit(A_ID, anotherCommand);

                expect([sentBehind, afterAnOlderImport, afterItsImport]).toEqual([
                    "unloaded",
                    "unloaded",
                    "sent",
                ]);
                expect(handle.posted).toEqual([aCommand, aHiddenRender, anotherCommand]);
            });

            it("posts an edit that waits for the page once the kept page imported the core's write", async () => {
                const { store, handle } = await behindTheCore();

                const edit = store.postEdit(A_ID, anotherCommand, { waitsForPage: true });
                store.pageImported(A_ID, 1, 1200);
                await Promise.resolve();
                const postedAfterAnOlderImport = [...handle.posted];
                store.pageImported(A_ID, 2, 1200);

                await expect(edit).resolves.toBe("sent");
                expect(postedAfterAnOlderImport).toEqual([aCommand]);
                expect(handle.posted).toEqual([aCommand, anotherCommand]);
            });

            it.each<[string, (opened: Awaited<ReturnType<typeof behindTheCore>>) => void]>([
                ["booted", ({ store }) => store.pageAskedForDocument(A_ID)],
                ["is reloading", ({ store }) => store.reload(A_ID)],
                ["closed", ({ store, session }) => store.unregister(A_ID, session)],
            ])(
                "answers unloaded to an edit that waits for a page behind the core that %s meanwhile",
                async (_case, meanwhile) => {
                    const opened = await behindTheCore();

                    const edit = opened.store.postEdit(A_ID, anotherCommand, {
                        waitsForPage: true,
                    });
                    meanwhile(opened);

                    await expect(edit).resolves.toBe("unloaded");
                    expect(opened.handle.posted).toEqual([aCommand]);
                },
            );

            it("posts anything but an edit to the page behind the core", async () => {
                const { store, handle } = await behindTheCore();

                await expect(store.postUnlessUnloaded(A_ID, anotherCommand)).resolves.toBe("sent");
                expect(handle.posted).toEqual([aCommand, anotherCommand]);
            });

            // It is rendered the current text, the core's writes included.
            it("posts an edit to a page that booted since", async () => {
                const { store } = await behindTheCore();

                store.pageAskedForDocument(A_ID);

                await expect(store.postEdit(A_ID, anotherCommand)).resolves.toBe("sent");
            });

            it("holds an edit back from a page that booted before the core's next write", async () => {
                const { store, session } = await behindTheCore();
                store.pageAskedForDocument(A_ID);
                store.markHostDocumentUpdated(A_ID);

                store.coreHandledEdit(A_ID, session);

                await expect(store.postEdit(A_ID, anotherCommand)).resolves.toBe("unloaded");
            });

            it("leaves the edits of a session that replaced the writing one alone", async () => {
                const { store, session } = await openImported();
                const replacement = new FakeEditorHandle(A_PATH);
                store.register(replacement);

                store.coreHandledEdit(A_ID, session);

                await expect(store.postEdit(A_ID, anotherCommand)).resolves.toBe("sent");
            });
        });

        // The booted page imports as slowly, but it has imported nothing it was sent yet.
        it("parks a booted page again only once it imported the text it was sent", async () => {
            const { store, handle, session } = await openImported();
            handle.hidePage({ keep: true });
            store.beginPark(A_ID, session);
            store.completePark(A_ID, session);
            handle.showPage();
            store.pageAskedForDocument(A_ID);
            await store.postDocumentRender(A_ID, aRender, { revision: 2, ...PARKS });
            handle.hidePage({ keep: true });

            const beforeReport = await store.postDocumentRender(A_ID, aRender, {
                revision: 3,
                ...PARKS,
            });
            store.pageImported(A_ID, 3, 1100);
            const afterReport = await store.postDocumentRender(A_ID, aRender, {
                revision: 4,
                ...PARKS,
            });

            expect([beforeReport, afterReport]).toEqual(["sent", "parked"]);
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
