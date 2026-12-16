import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    DocumentFlushedCommand,
    DocumentFlushStatus,
    FlushDocumentQuery,
    LanguageQuery,
    UpdateOpenScriptEditorsQuery,
    UpdateScriptContentQuery,
} from "@miragon/bpmn-modeler-shared";

import { createTestHost, FakeEditorHandle, TestHost } from "../../testing";
import { DocumentSyncOutcome } from "../domain/documentWrite";
import { DocumentFlushService } from "./DocumentFlushService";
import { HiddenPageParking, PARK_FLUSH_TIMEOUT_MS } from "./HiddenPageParking";
import { PendingEditsFlush } from "./PendingEditsFlush";

const PATH = "/work/order.bpmn";

/** Writes each sync into the host document, as the modeler services do. */
class WritingModeler {
    constructor(private readonly host: TestHost) {}

    sync(editorId: string, content: string): Promise<DocumentSyncOutcome> {
        return this.host.documents.write(editorId, content);
    }
}

describe("HiddenPageParking", () => {
    let host: TestHost;
    let flushes: DocumentFlushService;
    let pendingEdits: PendingEditsFlush;
    let rendered: string[];
    let renderHolds: Promise<void> | undefined;
    let parking: HiddenPageParking;
    let editor: FakeEditorHandle;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        host = createTestHost();
        flushes = new DocumentFlushService(host.store, host.notifier);
        pendingEdits = new PendingEditsFlush(host.store, flushes, host.notifier, host.droppedEdits);
        pendingEdits.serve(".bpmn", new WritingModeler(host));
        rendered = [];
        renderHolds = undefined;
        parking = new HiddenPageParking(
            host.store,
            pendingEdits,
            flushes,
            async (editorId) => {
                rendered.push(editorId);
                await renderHolds;
            },
            host.notifier,
        );
        editor = host.openEditor(PATH, "<page/>");
        editor.hidePage({ keep: true });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    async function settled(): Promise<void> {
        await vi.advanceTimersByTimeAsync(0);
    }

    function flushQueries(): FlushDocumentQuery[] {
        return editor.postedOfType<FlushDocumentQuery>("FlushDocumentQuery");
    }

    function pageAnswers(status: DocumentFlushStatus, content?: string): void {
        const query = flushQueries().at(-1);
        if (query) {
            flushes.handleReply(
                new DocumentFlushedCommand(query.token, content, status, 0),
                editor.id,
            );
        }
    }

    it("flushes the page's edits into the document before it blanks the page", async () => {
        const parked = parking.park(editor.id);
        await settled();
        const flush = flushQueries().at(0);
        const parkedDuringFlush = editor.parkCount;

        pageAnswers("flushed", "<page edited/>");
        await parked;

        expect(flush?.destructive).toBe(true);
        expect(parkedDuringFlush).toBe(0);
        expect(editor.content).toBe("<page edited/>");
        expect(editor.parkCount).toBe(1);
        expect(editor.page).toBe("unloaded");
        expect(rendered).toEqual([]);
    });

    it("keeps script-tab edits back from the page while it flushes", async () => {
        const parked = parking.park(editor.id);
        await settled();

        const whileFlushing = await host.store.postUnlessUnloaded(
            editor.id,
            new UpdateScriptContentQuery("Task_Ship", "script-task", undefined, "edit"),
        );
        pageAnswers("clean");
        await parked;

        expect(whileFlushing).toBe("unloaded");
        expect(editor.postedOfType("UpdateScriptContentQuery")).toEqual([]);
    });

    it("parks nothing and renders the newest text when the tab is shown during the flush", async () => {
        const parked = parking.park(editor.id);
        await settled();
        editor.showPage();

        pageAnswers("clean");
        await parked;

        expect(editor.parkCount).toBe(0);
        expect(rendered).toEqual([editor.id]);
        expect(editor.postedOfType("ReleaseDocumentFlushQuery")).toHaveLength(1);
        await expect(
            host.store.postUnlessUnloaded(
                editor.id,
                new UpdateScriptContentQuery("Task_Ship", "script-task", undefined, "edit"),
            ),
        ).resolves.toBe("sent");
    });

    // The page lives until the host blanks it, and nothing posts again to a page a park kept.
    it.each<{ case: string; giveUp: () => void }>([
        {
            case: "its tab was shown",
            giveUp: () => {
                editor.showPage();
                pageAnswers("clean");
            },
        },
        { case: "it could not flush", giveUp: () => pageAnswers("unavailable") },
    ])(
        "posts to the page while it flushes, and the page keeps what a park kept since $case",
        async ({ giveUp }) => {
            const parked = parking.park(editor.id);
            await settled();

            const whileFlushing = await host.store.postUnlessUnloaded(
                editor.id,
                new UpdateOpenScriptEditorsQuery([]),
            );
            giveUp();
            await parked;

            expect(whileFlushing).toBe("sent");
            expect(editor.parkCount).toBe(0);
            expect(editor.postedOfType("UpdateOpenScriptEditorsQuery")).toHaveLength(1);
        },
    );

    it("pays a language owed while hidden to the page a park kept since its tab was shown", async () => {
        let locale = "en";
        host.store.subscribeToOwedPostEvent(editor.id, "language", () =>
            host.store.pushLanguage(editor.id, locale, host.notifier),
        );
        locale = "de";
        host.store.pushLanguage(editor.id, locale, host.notifier);
        const parked = parking.park(editor.id);
        await settled();

        editor.showPage();
        await settled();
        pageAnswers("clean");
        await parked;

        expect(editor.parkCount).toBe(0);
        expect(
            editor.postedOfType<LanguageQuery>("LanguageQuery").map((query) => query.locale),
        ).toEqual(["de"]);
    });

    it.each<{ case: string; answer: () => void }>([
        { case: "is unavailable", answer: () => pageAnswers("unavailable") },
        { case: "answers that a host text waits", answer: () => pageAnswers("host-updated") },
        {
            case: "does not answer in time",
            answer: () => void vi.advanceTimersByTime(PARK_FLUSH_TIMEOUT_MS),
        },
    ])(
        "parks nothing and renders the newest text marked hidden when the page $case",
        async ({ answer }) => {
            const parked = parking.park(editor.id);
            await settled();

            answer();
            await parked;

            expect(editor.parkCount).toBe(0);
            expect(rendered).toEqual([editor.id]);
            await expect(
                host.store.postUnlessUnloaded(
                    editor.id,
                    new UpdateScriptContentQuery("Task_Ship", "script-task", undefined, "edit"),
                ),
            ).resolves.toBe("sent");
        },
    );

    it("waits as long as a page busy importing a shown tab may take to answer", async () => {
        const parked = parking.park(editor.id);
        await settled();

        await vi.advanceTimersByTimeAsync(PARK_FLUSH_TIMEOUT_MS - 1);
        pageAnswers("clean");
        await parked;

        expect(PARK_FLUSH_TIMEOUT_MS).toBeGreaterThan(500);
        expect(editor.parkCount).toBe(1);
    });

    // A destructive flush would cancel the save's as unavailable, and the save would miss the edit.
    it("waits for a save's flush before its own", async () => {
        const saved = pendingEdits.flushIntoDocument(editor.id);
        await settled();
        const parked = parking.park(editor.id);
        await settled();
        const queriesBeforeSaveAnswered = flushQueries().map((query) => query.destructive);

        pageAnswers("flushed", "<saved edit/>");
        const save = await saved;
        await settled();
        pageAnswers("clean");
        await parked;

        expect(queriesBeforeSaveAnswered).toEqual([false]);
        expect(save.status).toBe("safe");
        expect(flushQueries().map((query) => query.destructive)).toEqual([false, true]);
        expect(editor.content).toBe("<saved edit/>");
        expect(editor.parkCount).toBe(1);
    });

    it("starts one park for a second render during the flush", async () => {
        const first = parking.park(editor.id);
        await settled();
        const second = parking.park(editor.id);
        await settled();

        pageAnswers("clean");
        await Promise.all([first, second]);

        expect(flushQueries()).toHaveLength(1);
        expect(editor.parkCount).toBe(1);
    });

    // The render that asks for it already dropped the owed document: nothing else would post it.
    it.each<{ case: string; giveUp: () => void }>([
        { case: "the page could not flush", giveUp: () => pageAnswers("unavailable") },
        {
            case: "the tab was shown",
            giveUp: () => {
                editor.showPage();
                pageAnswers("clean");
            },
        },
    ])(
        "starts a park asked for while a park given up since $case still renders",
        async ({ giveUp }) => {
            let releaseRender = (): void => undefined;
            renderHolds = new Promise((resolve) => (releaseRender = resolve));
            const givenUp = parking.park(editor.id);
            await settled();
            giveUp();
            await settled();
            editor.hidePage({ keep: true });

            const asked = parking.park(editor.id);
            await settled();
            releaseRender();
            pageAnswers("clean");
            await Promise.all([givenUp, asked]);

            expect(rendered).toEqual([editor.id]);
            expect(flushQueries()).toHaveLength(2);
            expect(editor.parkCount).toBe(1);
        },
    );

    it("parks again on a later render once a park is done", async () => {
        await parkAfterAnswer("unavailable");
        editor.hidePage({ keep: true });

        await parkAfterAnswer("clean");

        expect(flushQueries()).toHaveLength(2);
        expect(editor.parkCount).toBe(1);
    });

    it("parks and renders nothing when the editor closed during the flush", async () => {
        const parked = parking.park(editor.id);
        await settled();
        editor.dispose();
        host.store.unregister(editor.id, editor);

        pageAnswers("clean");
        await parked;

        expect(editor.parkCount).toBe(0);
        expect(rendered).toEqual([]);
    });

    async function parkAfterAnswer(status: DocumentFlushStatus): Promise<void> {
        const parked = parking.park(editor.id);
        await settled();
        pageAnswers(status);
        await parked;
    }
});
