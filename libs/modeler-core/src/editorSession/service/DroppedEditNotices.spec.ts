import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PageEditLoss } from "@miragon/bpmn-modeler-types/domain";

import {
    DocumentFlushedCommand,
    FlushDocumentQuery,
    LogErrorCommand,
    SyncDocumentCommand,
} from "@miragon/bpmn-modeler-shared";

import { DmnEditorFeature } from "../../modeler/dmn/composition/DmnEditorFeature";
import { createTestHost, FakeEditorHandle, NoticeAnswers, TestHost } from "../../testing";
import { NOTICE_DELAY_MS, NOTICE_REOPEN_AFTER_MS } from "../domain/droppedEditFold";
import { DROPPED_EDIT_NOTICE_ID, SHOW_LOG_LABEL } from "../domain/droppedEditNotice";
import { DocumentFlushService } from "./DocumentFlushService";
import { DroppedEditNotices } from "./DroppedEditNotices";
import { PendingEditsFlush } from "./PendingEditsFlush";

const DECISION = "/work/decision.dmn";
const OTHER_DECISION = "/work/other.dmn";
const OPENED = '<definitions id="opened"/>';
const MINE = '<definitions id="mine"/>';
const OUTSIDE = '<definitions id="outside"/>';

const STALE_NOTICE =
    "Your last edit in decision.dmn was discarded: the file changed at the same time, and the editor now shows the file's content.";

/**
 * The DMN editor as a host composes it, so each drop runs the real route:
 * the session lifecycle, the router, the document handlers, the modeler
 * service, the write port and the save flush.
 */
function createEditorHost(noticeAnswers: NoticeAnswers = {}) {
    const host = createTestHost({ noticeAnswers });
    const flushes = new DocumentFlushService(host.store, host.notifier);
    const droppedEdits = new DroppedEditNotices(host.store, host.notifier, host.actionNotifier);
    const pendingEdits = new PendingEditsFlush(host.store, flushes, host.notifier, droppedEdits);
    const feature = new DmnEditorFeature(
        {
            store: host.store,
            documents: host.documents,
            settings: host.settings,
            notifier: host.notifier,
        },
        {
            rendering: "on-host-document-change",
            documentSync: { flushes, pendingEdits, droppedEdits },
        },
    );
    const open = (path = DECISION) =>
        host.openSession(path, [...feature.participants], {
            content: OPENED,
            router: feature.router,
        });
    return { host, flushes, pendingEdits, droppedEdits, open };
}

/** The page posts a message, and the host's editor queue finishes it. */
async function pagePosts(
    host: TestHost,
    editor: FakeEditorHandle,
    message: SyncDocumentCommand | LogErrorCommand,
) {
    editor.receive(message);
    await vi.advanceTimersByTimeAsync(0);
    await host.store.waitForEditorQueue(editor.id);
}

function noticeMessages(host: TestHost): string[] {
    return host.actionNotifier.notices.map((notice) => notice.message);
}

describe("DroppedEditNotices", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("shows one notice for a sync made before an outside change that reached the host after it", async () => {
        const { host, open } = createEditorHost();
        const editor = await open();
        editor.changeDocument(OUTSIDE);

        await pagePosts(host, editor, new SyncDocumentCommand(MINE, 0));
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(editor.content).toBe(OUTSIDE);
        expect(host.actionNotifier.notices).toEqual([
            {
                id: DROPPED_EDIT_NOTICE_ID,
                tone: "warning",
                message: STALE_NOTICE,
                actions: [{ label: SHOW_LOG_LABEL, value: "showLog" }],
            },
        ]);
    });

    it("shows one notice for a sync that went stale while it waited in the editor queue", async () => {
        const { host, open } = createEditorHost();
        const editor = await open();
        let finishEarlierWork: () => void = () => undefined;
        void host.store.runInEditorQueue(
            editor.id,
            () => new Promise<void>((resolve) => (finishEarlierWork = resolve)),
        );

        editor.receive(new SyncDocumentCommand(MINE, 0));
        await vi.advanceTimersByTimeAsync(0);
        editor.changeDocument(OUTSIDE);
        finishEarlierWork();
        await host.store.waitForEditorQueue(editor.id);
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(editor.content).toBe(OUTSIDE);
        expect(noticeMessages(host)).toEqual([STALE_NOTICE]);
    });

    it("shows one notice for a save-flush write made at a stale revision", async () => {
        const { host, open, flushes, pendingEdits } = createEditorHost();
        const editor = await open();
        editor.changeDocument(OUTSIDE);

        const flushing = pendingEdits.flushIntoDocument(editor.id);
        const query = editor.postedOfType<FlushDocumentQuery>("FlushDocumentQuery").at(-1)!;
        flushes.handleReply(new DocumentFlushedCommand(query.token, MINE, "flushed", 0), editor.id);
        await expect(flushing).resolves.toEqual({ status: "unavailable" });
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(noticeMessages(host)).toEqual([STALE_NOTICE]);
        expect(host.notifier.logged("warning")).toEqual([
            "decision.dmn: an edit from the save flush was not written: it was made against revision 0, and the document is at revision 1.",
        ]);
    });

    it("shows one notice for a write the editor refuses", async () => {
        const { host, open } = createEditorHost();
        const editor = await open();
        editor.refusesWrites = true;

        await pagePosts(host, editor, new SyncDocumentCommand(MINE, 0));
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(noticeMessages(host)).toEqual([
            "Your last edit in decision.dmn could not be written to the file.",
        ]);
    });

    it("shows one notice for an export the page marks documentSyncFailed", async () => {
        const { host, open } = createEditorHost();
        const editor = await open();

        await pagePosts(
            host,
            editor,
            new LogErrorCommand("Failed to sync diagram changes: boom", undefined, {
                documentSyncFailed: true,
            }),
        );
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(noticeMessages(host)).toEqual([
            "Your last edit in decision.dmn could not be written to the file: the editor could not export it.",
        ]);
    });

    it("shows no notice for an error the page logs without the documentSyncFailed flag", async () => {
        const { host, open } = createEditorHost();
        const editor = await open();

        await pagePosts(host, editor, new LogErrorCommand("Something else failed"));
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(host.actionNotifier.notices).toEqual([]);
    });

    it("shows no notice for a byte-identical write", async () => {
        const { host, open } = createEditorHost();
        const editor = await open();

        await pagePosts(host, editor, new SyncDocumentCommand(OPENED, 0));
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(host.actionNotifier.notices).toEqual([]);
        expect(host.notifier.logged("warning")).toEqual([]);
    });

    // The text guard cannot cover this one: the document holds other text.
    it("reports nothing for an unchanged write, whatever the document holds", async () => {
        const { host, droppedEdits } = createEditorHost();
        const editor = host.openEditor(DECISION, OPENED);

        droppedEdits.watchWrite(editor.id, { content: MINE, via: "sync" })("unchanged");
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(host.actionNotifier.notices).toEqual([]);
        expect(host.notifier.logged("warning")).toEqual([]);
    });

    it("shows no notice for a stale sync whose text the document already holds, line endings aside", async () => {
        const { host, open } = createEditorHost();
        const editor = await open();
        editor.changeDocument('<definitions id="mine">\r\n</definitions>');

        await pagePosts(
            host,
            editor,
            new SyncDocumentCommand('<definitions id="mine">\n</definitions>', 0),
        );
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(host.actionNotifier.notices).toEqual([]);
    });

    it.each<[string, number[]]>([
        ["249 ms apart", [0, 249, 249, 249, 249]],
        ["unevenly", [0, 10, 10, 10, 870]],
    ])("folds a burst of 5 drops %s within a second into one notice", async (_case, gaps) => {
        const { host, open } = createEditorHost();
        const editor = await open();
        editor.refusesWrites = true;

        for (const [index, gap] of gaps.entries()) {
            await vi.advanceTimersByTimeAsync(gap);
            await pagePosts(
                host,
                editor,
                new SyncDocumentCommand(`<definitions id="edit-${index}"/>`, 0),
            );
        }
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(noticeMessages(host)).toEqual([
            "Some of your recent edits in decision.dmn could not be written to the file.",
        ]);
        expect(host.notifier.logged("warning")).toHaveLength(5);
    });

    it("shows the notice within 1 s of the first drop", async () => {
        const { host, open } = createEditorHost();
        const editor = await open();
        editor.refusesWrites = true;

        await pagePosts(host, editor, new SyncDocumentCommand(MINE, 0));
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS - 1);
        expect(host.actionNotifier.notices).toEqual([]);

        await vi.advanceTimersByTimeAsync(1);
        expect(host.actionNotifier.notices).toHaveLength(1);
        expect(NOTICE_DELAY_MS).toBeLessThanOrEqual(1_000);
    });

    it("keeps each editor's drops in its own notice", async () => {
        const { host, open } = createEditorHost();
        const first = await open(DECISION);
        const second = await open(OTHER_DECISION);
        first.refusesWrites = true;
        second.refusesWrites = true;

        await pagePosts(host, first, new SyncDocumentCommand(MINE, 0));
        await pagePosts(host, second, new SyncDocumentCommand(MINE, 0));
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(noticeMessages(host)).toEqual([
            "Your last edit in decision.dmn could not be written to the file.",
            "Your last edit in other.dmn could not be written to the file.",
        ]);
    });

    it("opens the output channel when the user picks Show Log", async () => {
        const { host, open } = createEditorHost({ [DROPPED_EDIT_NOTICE_ID]: "showLog" });
        const editor = await open();
        editor.refusesWrites = true;

        await pagePosts(host, editor, new SyncDocumentCommand(MINE, 0));
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(host.notifier.loggingConsoleOpened).toBe(true);
    });

    it("leaves the output channel closed when the user closes the notice", async () => {
        const { host, open } = createEditorHost();
        const editor = await open();
        editor.refusesWrites = true;

        await pagePosts(host, editor, new SyncDocumentCommand(MINE, 0));
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(host.actionNotifier.notices).toHaveLength(1);
        expect(host.notifier.loggingConsoleOpened).toBe(false);
    });

    it("logs each drop the host detected, with its revisions", async () => {
        const { host, open } = createEditorHost();
        const editor = await open();
        editor.changeDocument(OUTSIDE);

        await pagePosts(host, editor, new SyncDocumentCommand(MINE, 0));

        expect(host.notifier.logged("warning")).toEqual([
            "decision.dmn: an edit from the editor's sync was not written: it was made against revision 0, and the document is at revision 1.",
        ]);
    });

    it("opens no second notice while one is open, and does again 30 s after it opened", async () => {
        const { host, open } = createEditorHost();
        const editor = await open();
        editor.refusesWrites = true;
        host.actionNotifier.holdNextNotice();

        await pagePosts(host, editor, new SyncDocumentCommand(MINE, 0));
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);
        await pagePosts(host, editor, new SyncDocumentCommand('<definitions id="later"/>', 0));
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);
        expect(host.actionNotifier.notices).toHaveLength(1);

        await vi.advanceTimersByTimeAsync(NOTICE_REOPEN_AFTER_MS);
        await pagePosts(host, editor, new SyncDocumentCommand('<definitions id="much-later"/>', 0));
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);
        expect(host.actionNotifier.notices).toHaveLength(2);
    });

    it("keeps applying later syncs while a notice waits for the user", async () => {
        const { host, open } = createEditorHost();
        const editor = await open();
        editor.refusesWrites = true;
        host.actionNotifier.holdNextNotice();
        await pagePosts(host, editor, new SyncDocumentCommand(MINE, 0));
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        editor.refusesWrites = false;
        await pagePosts(host, editor, new SyncDocumentCommand('<definitions id="next"/>', 0));

        expect(editor.content).toBe('<definitions id="next"/>');
    });

    it("logs a notice the host fails to show instead of throwing", async () => {
        const { host, open } = createEditorHost();
        const editor = await open();
        editor.refusesWrites = true;
        vi.spyOn(host.actionNotifier, "offer").mockRejectedValueOnce(new Error("no window"));

        await pagePosts(host, editor, new SyncDocumentCommand(MINE, 0));
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(host.notifier.loggedErrors.map((error) => error.message)).toEqual(["no window"]);
    });

    it("reports nothing for a write that settles after its editor closed", async () => {
        const { host, droppedEdits } = createEditorHost();
        const editor = host.openEditor(DECISION, OPENED);
        const settle = droppedEdits.watchWrite(editor.id, { content: MINE, via: "sync" });

        editor.dispose();
        host.store.unregister(editor.id, editor);
        settle("stale");
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(host.actionNotifier.notices).toEqual([]);
        expect(host.notifier.logged("warning")).toEqual([]);
        expect(host.notifier.loggedErrors).toEqual([]);
    });

    it("reports nothing for a write that settles after its editor was replaced", async () => {
        const { host, droppedEdits } = createEditorHost();
        const editor = host.openEditor(DECISION, OPENED);
        const settle = droppedEdits.watchWrite(editor.id, { content: MINE, via: "sync" });

        host.openEditor(DECISION, OUTSIDE);
        settle("refused");
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(host.actionNotifier.notices).toEqual([]);
        expect(host.notifier.logged("warning")).toEqual([]);
    });

    it("shows nothing once disposed", async () => {
        const { host, open, droppedEdits } = createEditorHost();
        const editor = await open();
        editor.refusesWrites = true;

        await pagePosts(host, editor, new SyncDocumentCommand(MINE, 0));
        droppedEdits.dispose();
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(host.actionNotifier.notices).toEqual([]);
    });
});

describe("DroppedEditNotices for an edit the page lost", () => {
    const RENAMED_LABEL: PageEditLoss = {
        edit: "labelEdit",
        reason: "outsideChange",
        elementId: "Decision_1",
        elementName: "Check order",
        text: "Ship it",
    };

    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("shows one notice within 1 s that names the element and the text, and logs nothing itself", async () => {
        const { host, droppedEdits } = createEditorHost();

        droppedEdits.reportPageLoss(DECISION, RENAMED_LABEL);
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS - 1);
        expect(host.actionNotifier.notices).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);

        expect(noticeMessages(host)).toEqual([
            `Your label "Ship it" for "Check order" in decision.dmn was discarded: the file changed at the same time, and the editor now shows the file's content.`,
        ]);
        expect(host.notifier.logged("warning")).toEqual([]);
    });

    it("shows one notice for a stream of 20 losses 200 ms apart, and no second one within 30 s", async () => {
        const { host, droppedEdits } = createEditorHost();
        host.actionNotifier.holdNextNotice();

        for (let loss = 0; loss < 20; loss++) {
            droppedEdits.reportPageLoss(DECISION, RENAMED_LABEL);
            await vi.advanceTimersByTimeAsync(200);
        }
        await vi.advanceTimersByTimeAsync(NOTICE_REOPEN_AFTER_MS - 20 * 200 - 1);

        expect(host.actionNotifier.notices).toHaveLength(1);
    });

    it("folds 5 losses within a second into one notice that names their elements", async () => {
        const { host, droppedEdits } = createEditorHost();

        for (const elementName of ["A", "B", "C", "D", "E"]) {
            droppedEdits.reportPageLoss(DECISION, { ...RENAMED_LABEL, elementName });
            await vi.advanceTimersByTimeAsync(150);
        }
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(noticeMessages(host)).toEqual([
            `Some of your recent edits in decision.dmn (on "A", "B", "C" and 2 more) were discarded: the file changed at the same time, and the editor now shows the file's content.`,
        ]);
    });

    it("adds a loss while a notice is open to that notice's cover", async () => {
        const { host, droppedEdits } = createEditorHost();
        host.actionNotifier.holdNextNotice();
        droppedEdits.reportPageLoss(DECISION, RENAMED_LABEL);
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        droppedEdits.reportPageLoss(DECISION, { edit: "command", reason: "commandFailed" });
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

        expect(host.actionNotifier.notices).toHaveLength(1);
    });
});
