import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import {
    DocumentFlushedCommand,
    FlushDocumentQuery,
    LogErrorCommand,
    SyncDocumentCommand,
} from "@miragon/bpmn-modeler-shared";

import { emptyDocument, type ReadabilityChange } from "../domain/documentReadability";
import { HIDDEN_IMPORT_FLOOR_MS, IMPORT_THROTTLE_MIN_MS } from "../domain/importThrottle";
import type { DocumentSyncSurface } from "../port/documentSyncSurface";
import { WebviewDocumentSync } from "./webviewDocumentSync";

function createSync(
    surface: Partial<DocumentSyncSurface> = {},
    onReadabilityChanged?: (change: ReadabilityChange) => void,
    {
        sendsEditBase = false,
        onTextImported,
    }: {
        sendsEditBase?: boolean;
        onTextImported?: (documentRevision: number, importMs: number, patched: boolean) => void;
    } = {},
) {
    const posted: unknown[] = [];
    const flushLock = { acquire: vi.fn(), release: vi.fn() };
    let ready = true;
    const sync = new WebviewDocumentSync(
        { postMessage: (message) => posted.push(message) },
        {
            surface: {
                importDocument: vi.fn().mockResolvedValue(undefined),
                exportDocument: vi.fn().mockResolvedValue("<exported/>"),
                ...surface,
            },
            flushLock,
            isReady: () => ready,
            onReadabilityChanged,
            sendsEditBase,
            onTextImported,
        },
    );
    return {
        sync,
        posted,
        flushLock,
        setReady: (value: boolean) => (ready = value),
    };
}

function lastOf(posted: readonly unknown[]): unknown {
    return posted[posted.length - 1];
}

/** The posted messages without the ids of their syncs, which are random per page load. */
function withoutSyncIds(posted: readonly unknown[]): unknown[] {
    return posted.map((message) =>
        message instanceof SyncDocumentCommand
            ? new SyncDocumentCommand(
                  message.content,
                  message.documentRevision,
                  message.baseContent,
              )
            : message,
    );
}

function syncIdsOf(posted: readonly unknown[]): (string | undefined)[] {
    return posted.flatMap((message) =>
        message instanceof SyncDocumentCommand ? [message.syncId] : [],
    );
}

/** Lets every microtask run without advancing a timer, as a task does before the next one starts. */
async function endOfTask(): Promise<void> {
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>((settle) => {
        resolve = settle;
    });
    return { promise, resolve };
}

describe("WebviewDocumentSync", () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe("an edit", () => {
        it("posts one sync per task of changes at the imported revision, without a timer", async () => {
            const { sync, posted } = createSync();
            sync.receive(4);
            await sync.importNow("<host/>", 4);

            sync.scheduleSync();
            sync.scheduleSync();
            await endOfTask();

            expect(posted).toEqual([new SyncDocumentCommand("<exported/>", 4)]);
            expect(vi.getTimerCount()).toBe(0);
            expect(sync.hasPendingSync()).toBe(false);
        });

        it("posts a sync for every task that changed the document", async () => {
            const exportDocument = vi
                .fn()
                .mockResolvedValueOnce("<first/>")
                .mockResolvedValueOnce("<second/>");
            const { sync, posted } = createSync({ exportDocument });

            sync.scheduleSync();
            await endOfTask();
            sync.scheduleSync();
            await endOfTask();

            expect(posted).toEqual([
                new SyncDocumentCommand("<first/>", 0),
                new SyncDocumentCommand("<second/>", 0),
            ]);
        });

        it("sends an edit made during an export once that export was posted", async () => {
            const firstExport = deferred<string>();
            const exportDocument = vi
                .fn()
                .mockReturnValueOnce(firstExport.promise)
                .mockResolvedValueOnce("<second/>");
            const { sync, posted } = createSync({ exportDocument });

            sync.scheduleSync();
            await endOfTask();
            sync.scheduleSync();
            await endOfTask();
            expect(sync.hasPendingSync()).toBe(true);
            firstExport.resolve("<first/>");
            await endOfTask();

            expect(posted).toEqual([
                new SyncDocumentCommand("<first/>", 0),
                new SyncDocumentCommand("<second/>", 0),
            ]);
        });

        it("keeps a sync sent before the host pushed", async () => {
            const { sync, posted } = createSync();
            sync.receive(1);
            await sync.importNow("<host/>", 1);

            sync.scheduleSync();
            await endOfTask();
            expect(sync.receive(2)).toBe("update");

            expect(posted).toEqual([new SyncDocumentCommand("<exported/>", 1)]);
        });

        // A host push used to cancel the pending sync, which lost the edit without a trace.
        it("keeps an edit still scheduled when a host push is received", async () => {
            const { sync, posted } = createSync();
            sync.receive(1);
            await sync.importNow("<host/>", 1);

            sync.scheduleSync();
            expect(sync.receive(2)).toBe("update");
            await endOfTask();

            expect(posted).toEqual([new SyncDocumentCommand("<exported/>", 1)]);
        });

        it("posts an export a host push overtook at the revision it was made against", async () => {
            const pendingExport = deferred<string>();
            const afterSync = vi.fn();
            const { sync, posted } = createSync({
                exportDocument: () => pendingExport.promise,
                afterSync,
            });
            sync.receive(1);
            await sync.importNow("<host/>", 1);

            sync.scheduleSync();
            await endOfTask();
            sync.receive(2);
            await sync.importOnArrival("<pushed/>", 2);
            pendingExport.resolve("<made-at-1/>");
            await endOfTask();

            expect(posted).toEqual([new SyncDocumentCommand("<made-at-1/>", 1)]);
            expect(sync.lastDocument()).toEqual({ content: "<pushed/>" });
            expect(afterSync).not.toHaveBeenCalled();
        });

        it("sends an edit the import itself made after the import, at the imported revision", async () => {
            const { sync, posted } = createSync({
                importDocument: async () => {
                    // As dmn-js applies a cell's pending input when the import clears the table.
                    sync.scheduleSync();
                    await endOfTask();
                },
            });
            sync.receive(1);
            await sync.importNow("<host/>", 1);
            await endOfTask();
            posted.length = 0;

            sync.receive(2);
            await sync.importOnArrival("<pushed/>", 2);
            await endOfTask();

            expect(posted).toEqual([new SyncDocumentCommand("<exported/>", 2)]);
        });

        it("waits for the running import before it drains an edit the import held back", async () => {
            const importRunning = deferred<void>();
            let importCalls = 0;
            const { sync, posted } = createSync({
                importDocument: async () => {
                    importCalls++;
                    if (importCalls === 1) return;
                    sync.scheduleSync();
                    await importRunning.promise;
                },
            });
            sync.receive(1);
            await sync.importNow("<host/>", 1);
            sync.receive(2);
            void sync.importOnArrival("<pushed/>", 2);
            await endOfTask();
            expect(sync.hasPendingSync()).toBe(true);

            const drained = sync.flushScheduledSync();
            await endOfTask();
            expect(posted).toEqual([]);
            importRunning.resolve();
            await drained;

            expect(posted).toEqual([new SyncDocumentCommand("<exported/>", 2)]);
            expect(sync.hasPendingSync()).toBe(false);
        });

        it("sends an edit made while a throttled import waits, at the revision the page shows", async () => {
            const { sync, posted } = createSync();
            sync.receive(1);
            await sync.importOnArrival("<imported/>", 1);

            sync.receive(2);
            void sync.importOnArrival("<waiting/>", 2);
            sync.scheduleSync();
            await endOfTask();

            expect(sync.hasPendingHostUpdate()).toBe(true);
            expect(posted).toEqual([new SyncDocumentCommand("<exported/>", 1)]);
        });

        it("sends an edit made while a text waits at the revision imported, when a push came during that import", async () => {
            let importRunning:
                { promise: Promise<void>; resolve: (value: void) => void } | undefined;
            const imported: (string | undefined)[] = [];
            const { sync, posted } = createSync({
                importDocument: async (content) => {
                    await importRunning?.promise;
                    imported.push(content);
                },
            });
            sync.receive(1);
            await sync.importNow("<r1/>", 1);
            sync.receive(2);
            await sync.importOnArrival("<r2/>", 2);
            sync.receive(3);
            void sync.importOnArrival("<r3/>", 3);
            importRunning = deferred<void>();
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
            sync.receive(4);
            void sync.importOnArrival("<r4/>", 4);
            importRunning.resolve();
            importRunning = undefined;
            await endOfTask();
            expect(imported).toEqual(["<r1/>", "<r2/>", "<r3/>"]);
            expect(sync.hasPendingHostUpdate()).toBe(true);

            sync.scheduleSync();
            await endOfTask();

            expect(posted).toEqual([new SyncDocumentCommand("<exported/>", 3)]);
        });

        it("sends a scheduled edit once, whether a flush or its own microtask sends it", async () => {
            const { sync, posted } = createSync();

            sync.scheduleSync();
            await sync.flushSyncOnce();
            await endOfTask();

            expect(posted).toEqual([new SyncDocumentCommand("<exported/>", 0)]);
        });

        it("drops an edit not yet sent when the sync is cancelled", async () => {
            const { sync, posted } = createSync();

            sync.scheduleSync();
            sync.cancelPendingSync();
            await endOfTask();

            expect(posted).toEqual([]);
            expect(sync.hasPendingSync()).toBe(false);
        });
    });

    it("holds the document the surface last imported or sent, and nothing before the first", async () => {
        const { sync } = createSync();
        expect(sync.lastDocument()).toBeUndefined();

        sync.receive(1);
        await sync.importNow(undefined, 1);
        expect(sync.lastDocument()).toEqual({ content: undefined });

        await sync.importNow("<host/>", 1);
        expect(sync.lastDocument()).toEqual({ content: "<host/>" });

        sync.scheduleSync();
        await endOfTask();
        expect(sync.lastDocument()).toEqual({ content: "<exported/>" });
    });

    it("keeps the imported document when the surface fails to import another", async () => {
        const importDocument = vi
            .fn()
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(new Error("unparsable"));
        const { sync } = createSync({ importDocument });
        sync.receive(1);
        await sync.importNow("<good/>", 1);

        await expect(sync.importNow("<broken", 1)).rejects.toThrow("unparsable");

        expect(sync.lastDocument()).toEqual({ content: "<good/>" });
    });

    it("reports a failed export instead of rejecting into the modeler's event bus", async () => {
        const { sync, posted } = createSync({
            exportDocument: () => Promise.reject(new Error("export broke")),
        });

        sync.scheduleSync();
        await endOfTask();

        expect(posted).toHaveLength(1);
        expect((posted[0] as LogErrorCommand).message).toBe(
            "Failed to sync diagram changes: export broke",
        );
    });

    it("marks the failed sync for a host that flushes past the core", async () => {
        const { sync, posted } = createSync({
            exportDocument: () => Promise.reject(new Error("export broke")),
        });

        sync.scheduleSync();
        await endOfTask();

        expect(posted).toEqual([
            expect.objectContaining({ type: "LogErrorCommand", documentSyncFailed: true }),
        ]);
    });

    it("represents the revision an import showed, not a newer push that overtook it", async () => {
        const { sync } = createSync();
        sync.receive(1);
        sync.receive(2);

        await sync.importNow("<first/>", 1);

        expect(sync.documentRevision()).toBe(1);
    });

    describe("the base of an edit", () => {
        function createBaseSync(surface: Partial<DocumentSyncSurface> = {}) {
            return createSync(surface, undefined, { sendsEditBase: true });
        }

        async function importAt(
            sync: WebviewDocumentSync,
            content: string | undefined,
            revision: number,
        ): Promise<void> {
            sync.receive(revision);
            await sync.importNow(content, revision);
        }

        async function edit(sync: WebviewDocumentSync): Promise<void> {
            sync.scheduleSync();
            await endOfTask();
        }

        it("sends the imported text with the first sync after the import, and with none after it", async () => {
            const exportDocument = vi
                .fn()
                .mockResolvedValueOnce("<first/>")
                .mockResolvedValueOnce("<second/>")
                .mockResolvedValueOnce("<third/>");
            const { sync, posted } = createBaseSync({ exportDocument });
            await importAt(sync, "<host 1/>", 1);

            await edit(sync);
            await edit(sync);
            await importAt(sync, "<host 2/>", 2);
            await edit(sync);

            expect(withoutSyncIds(posted)).toEqual([
                new SyncDocumentCommand("<first/>", 1, "<host 1/>"),
                new SyncDocumentCommand("<second/>", 1),
                new SyncDocumentCommand("<third/>", 2, "<host 2/>"),
            ]);
        });

        it.each([
            {
                case: "the first after its import",
                editsBefore: 0,
                posted: [
                    new SyncDocumentCommand("<made at 1/>", 1, "<host 1/>"),
                    new SyncDocumentCommand("<made at 2/>", 2, "<host 2/>"),
                ],
            },
            {
                case: "made after a sync at its revision",
                editsBefore: 1,
                posted: [
                    new SyncDocumentCommand("<before/>", 1, "<host 1/>"),
                    new SyncDocumentCommand("<made at 1/>", 1),
                    new SyncDocumentCommand("<made at 2/>", 2, "<host 2/>"),
                ],
            },
        ])(
            "sends a sync exported before an import and posted after it with the base of its own revision, when $case",
            async ({ editsBefore, posted: expected }) => {
                const slowExport = deferred<string>();
                const exportDocument = vi.fn();
                if (editsBefore > 0) exportDocument.mockResolvedValueOnce("<before/>");
                exportDocument
                    .mockReturnValueOnce(slowExport.promise)
                    .mockResolvedValueOnce("<made at 2/>");
                const { sync, posted } = createBaseSync({ exportDocument });
                await importAt(sync, "<host 1/>", 1);
                for (let made = 0; made < editsBefore; made++) await edit(sync);

                await edit(sync);
                await importAt(sync, "<host 2/>", 2);
                slowExport.resolve("<made at 1/>");
                await endOfTask();
                await edit(sync);

                expect(withoutSyncIds(posted)).toEqual(expected);
            },
        );

        it.each([
            { case: "no sync carried it yet", editsBefore: 0, base: "<host 1/>" },
            { case: "a sync carried it", editsBefore: 1, base: undefined },
        ])(
            "keeps the base as it was when an import fails and $case",
            async ({ editsBefore, base }) => {
                const importDocument = vi
                    .fn()
                    .mockResolvedValueOnce(undefined)
                    .mockRejectedValueOnce(new Error("unparsable"));
                const { sync, posted } = createBaseSync({ importDocument });
                await importAt(sync, "<host 1/>", 1);
                for (let made = 0; made < editsBefore; made++) await edit(sync);

                await expect(importAt(sync, "<broken", 2)).rejects.toThrow("unparsable");
                await edit(sync);

                expect(lastOf(withoutSyncIds(posted))).toEqual(
                    new SyncDocumentCommand("<exported/>", 1, base),
                );
            },
        );

        it("sends the base with the next sync when the export of the first failed", async () => {
            const exportDocument = vi
                .fn()
                .mockRejectedValueOnce(new Error("export broke"))
                .mockResolvedValueOnce("<edit/>");
            const { sync, posted } = createBaseSync({ exportDocument });
            await importAt(sync, "<host/>", 1);

            await edit(sync);
            await edit(sync);

            expect(lastOf(withoutSyncIds(posted))).toEqual(
                new SyncDocumentCommand("<edit/>", 1, "<host/>"),
            );
        });

        // The page shows no text the host could merge its edit into.
        it("sends no base after an import of no text", async () => {
            const { sync, posted } = createBaseSync();
            await importAt(sync, undefined, 1);

            await edit(sync);

            expect(withoutSyncIds(posted)).toEqual([new SyncDocumentCommand("<exported/>", 1)]);
        });

        it("sends no base for a host that merges no edit", async () => {
            const { sync, posted } = createSync();
            await importAt(sync, "<host/>", 1);

            await edit(sync);

            expect(withoutSyncIds(posted)).toEqual([new SyncDocumentCommand("<exported/>", 1)]);
        });

        it("posts no sync once disposed, so the base goes with none", async () => {
            const slowExport = deferred<string>();
            const { sync, posted } = createBaseSync({
                exportDocument: vi.fn().mockReturnValueOnce(slowExport.promise),
            });
            await importAt(sync, "<host/>", 1);
            await edit(sync);

            sync.dispose();
            slowExport.resolve("<edit/>");
            await endOfTask();

            expect(withoutSyncIds(posted)).toEqual([]);
        });

        // The host may never write the flush's export, so the next sync names its import again.
        it("sends the base with a flush's export and again with the next sync", async () => {
            const { sync, posted } = createBaseSync({ hasPendingInput: () => true });
            await importAt(sync, "<host/>", 1);

            await sync.respondToFlush(new FlushDocumentQuery(9));
            await edit(sync);

            expect(withoutSyncIds(posted)).toEqual([
                new DocumentFlushedCommand(9, "<exported/>", "flushed", 1, "<host/>"),
                new SyncDocumentCommand("<exported/>", 1, "<host/>"),
            ]);
        });

        // The host merges each export on the one it took before, so it must take them in the order they were made.
        it("posts a flush's export after a sync whose export started before it", async () => {
            const slowExport = deferred<string>();
            const exportDocument = vi
                .fn()
                .mockReturnValueOnce(slowExport.promise)
                .mockResolvedValueOnce("<flushed/>");
            const { sync, posted } = createBaseSync({ exportDocument });
            await importAt(sync, "<host/>", 1);
            await edit(sync);

            const flushing = sync.respondToFlush(new FlushDocumentQuery(9));
            await endOfTask();
            slowExport.resolve("<synced/>");
            await flushing;

            expect(withoutSyncIds(posted)).toEqual([
                new SyncDocumentCommand("<synced/>", 1, "<host/>"),
                new DocumentFlushedCommand(9, "<flushed/>", "flushed", 1, "<host/>"),
            ]);
        });

        it("answers a flush during an import without an export, and sends the newly imported text with the next sync", async () => {
            const slowImport = deferred<void>();
            const importDocument = vi
                .fn()
                .mockResolvedValueOnce(undefined)
                .mockReturnValueOnce(slowImport.promise);
            const { sync, posted } = createBaseSync({
                importDocument,
                hasPendingInput: () => true,
            });
            await importAt(sync, "<host 1/>", 1);
            sync.receive(2);
            const importing = sync.importNow("<host 2/>", 2);
            await endOfTask();

            await sync.respondToFlush(new FlushDocumentQuery(9));
            slowImport.resolve();
            await importing;
            await edit(sync);

            expect(withoutSyncIds(posted)).toEqual([
                new DocumentFlushedCommand(9, undefined, "host-updated", 1),
                new SyncDocumentCommand("<exported/>", 2, "<host 2/>"),
            ]);
        });

        it("sends no base with a flush's export once a sync carried it", async () => {
            const { sync, posted } = createBaseSync({ hasPendingInput: () => true });
            await importAt(sync, "<host/>", 1);
            await edit(sync);

            await sync.respondToFlush(new FlushDocumentQuery(9));

            expect(lastOf(withoutSyncIds(posted))).toEqual(
                new DocumentFlushedCommand(9, "<exported/>", "flushed", 1),
            );
        });

        it("names each sync after its page load, in the order they are posted", async () => {
            const first = createBaseSync();
            const reloaded = createBaseSync();
            for (const { sync } of [first, reloaded]) {
                await importAt(sync, "<host/>", 1);
                await edit(sync);
                await edit(sync);
            }

            const pageOf = (id: string | undefined) => id?.replace(/:\d+$/, "");
            const [one, two] = syncIdsOf(first.posted);
            expect(pageOf(one)).toMatch(/^\w+$/);
            expect([one, two]).toEqual([`${pageOf(one)}:1`, `${pageOf(one)}:2`]);
            expect(pageOf(syncIdsOf(reloaded.posted)[0])).not.toBe(pageOf(one));
        });

        it("names no sync for a host that merges no edit", async () => {
            const { sync, posted } = createSync();
            await importAt(sync, "<host/>", 1);

            await edit(sync);

            expect(syncIdsOf(posted)).toEqual([undefined]);
        });
    });

    describe("a host push", () => {
        function createRecordingSync() {
            const imported: (string | undefined)[] = [];
            const context = createSync({
                importDocument: async (content) => {
                    imported.push(content);
                },
            });
            return { ...context, imported };
        }

        it("imports a host update in the task it arrives in", async () => {
            const { sync, imported } = createRecordingSync();
            sync.receive(1);

            void sync.importOnArrival("<a/>", 1);
            await endOfTask();

            expect(imported).toEqual(["<a/>"]);
            expect(sync.documentRevision()).toBe(1);
            expect(sync.hasPendingHostUpdate()).toBe(false);
            expect(vi.getTimerCount()).toBe(0);
        });

        it("throttles a stream: the first push at once, the newest of the rest after the window", async () => {
            const { sync, imported } = createRecordingSync();
            const settled: string[] = [];

            sync.receive(1);
            void sync.importOnArrival("<a/>", 1).then(() => settled.push("a"));
            await endOfTask();
            vi.advanceTimersByTime(100);
            sync.receive(2);
            void sync.importOnArrival("<b/>", 2).then(() => settled.push("b"));
            vi.advanceTimersByTime(100);
            sync.receive(3);
            void sync.importOnArrival("<c/>", 3).then(() => settled.push("c"));
            await endOfTask();
            expect(imported).toEqual(["<a/>"]);
            expect(sync.hasPendingHostUpdate()).toBe(true);

            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS - 200);

            expect(imported).toEqual(["<a/>", "<c/>"]);
            expect(settled).toEqual(["a", "b", "c"]);
            expect(sync.documentRevision()).toBe(3);
            expect(sync.hasPendingHostUpdate()).toBe(false);
        });

        it("imports a stream to a hidden page at the hidden window", async () => {
            const { sync, imported } = createRecordingSync();
            sync.receive(1);
            void sync.importOnArrival("<a/>", 1, "hidden");
            await endOfTask();
            sync.receive(2);
            void sync.importOnArrival("<b/>", 2, "hidden");

            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
            expect(imported).toEqual(["<a/>"]);
            await vi.advanceTimersByTimeAsync(HIDDEN_IMPORT_FLOOR_MS - IMPORT_THROTTLE_MIN_MS);

            expect(imported).toEqual(["<a/>", "<b/>"]);
            expect(sync.documentRevision()).toBe(2);
        });

        it("waits the shown window, not none, for a hidden push to a page edited since its last import", async () => {
            const { sync, imported } = createRecordingSync();
            sync.receive(1);
            void sync.importOnArrival("<a/>", 1, "hidden");
            await endOfTask();
            sync.scheduleSync();
            await endOfTask();

            await vi.advanceTimersByTimeAsync(100);
            sync.receive(2);
            void sync.importOnArrival("<merged/>", 2, "hidden");
            await endOfTask();
            expect(imported).toEqual(["<a/>"]);

            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS - 100);
            expect(imported).toEqual(["<a/>", "<merged/>"]);
        });

        it("imports on show at once a text that waits while the hidden page is edited", async () => {
            const { sync, imported } = createRecordingSync();
            sync.receive(1);
            void sync.importOnArrival("<a/>", 1, "hidden");
            await endOfTask();
            sync.scheduleSync();
            await endOfTask();
            await vi.advanceTimersByTimeAsync(100);
            sync.receive(2);
            void sync.importOnArrival("<b/>", 2, "hidden");
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS - 100);
            sync.scheduleSync();
            await endOfTask();
            sync.receive(3);
            void sync.importOnArrival("<c/>", 3, "hidden");
            await endOfTask();

            sync.receive(3);
            void sync.importOnArrival("<c/>", 3, "shown");
            await endOfTask();

            expect(imported).toEqual(["<a/>", "<b/>", "<c/>"]);
            expect(vi.getTimerCount()).toBe(0);
        });

        /** A model the page imports into and edits; its posts and imports share one log. */
        function createModelSync() {
            let model = "";
            let importGate: Promise<void> | undefined;
            const log: string[] = [];
            const sync = new WebviewDocumentSync(
                {
                    postMessage: (message) => {
                        if (message instanceof SyncDocumentCommand) {
                            log.push(`sync ${message.content}@${message.documentRevision}`);
                        }
                    },
                },
                {
                    surface: {
                        importDocument: async (content) => {
                            log.push(`import ${content}`);
                            model = content ?? "";
                            await importGate;
                        },
                        exportDocument: async () => model,
                    },
                    flushLock: { acquire: vi.fn(), release: vi.fn() },
                    isReady: () => true,
                },
            );
            const edit = (to: string): void => {
                model = to;
                sync.scheduleSync();
            };
            /** Holds every import from now on until the returned release. */
            const holdImports = (): (() => void) => {
                const gate = deferred<void>();
                importGate = gate.promise;
                return () => {
                    importGate = undefined;
                    gate.resolve();
                };
            };
            return { sync, log, edit, holdImports };
        }

        /** A hidden page that imported `<a/>` at 0 ms and holds `<b/>` for the hidden window. */
        async function withHiddenTextWaiting() {
            const context = createModelSync();
            context.sync.receive(1);
            void context.sync.importOnArrival("<a/>", 1, "hidden");
            await endOfTask();
            await vi.advanceTimersByTimeAsync(100);
            context.sync.receive(2);
            void context.sync.importOnArrival("<b/>", 2, "hidden");
            await endOfTask();
            await vi.advanceTimersByTimeAsync(400);
            return context;
        }

        it("posts an edit before the text it moves imports, a shown window after the edit", async () => {
            const { log, edit } = await withHiddenTextWaiting();

            edit("<a+K/>");
            await endOfTask();
            expect(log).toEqual(["import <a/>", "sync <a+K/>@1"]);

            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS - 1);
            expect(log).toEqual(["import <a/>", "sync <a+K/>@1"]);
            await vi.advanceTimersByTimeAsync(1);
            expect(log).toEqual(["import <a/>", "sync <a+K/>@1", "import <b/>"]);
            expect(vi.getTimerCount()).toBe(0);
        });

        it("imports the host's merge of an edit in place of the text the edit crossed", async () => {
            const { sync, log, edit } = await withHiddenTextWaiting();
            edit("<a+K/>");
            await endOfTask();

            await vi.advanceTimersByTimeAsync(10);
            sync.receive(3);
            void sync.importOnArrival("<b+K/>", 3, "hidden");
            await vi.runAllTimersAsync();

            expect(log).toEqual(["import <a/>", "sync <a+K/>@1", "import <b+K/>"]);
        });

        it("keeps the window the first edit opened while the page is edited on", async () => {
            const { log, edit } = await withHiddenTextWaiting();
            edit("<a+K/>");
            await endOfTask();
            await vi.advanceTimersByTimeAsync(100);
            edit("<a+KL/>");
            await endOfTask();

            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS - 100);

            expect(log).toEqual(["import <a/>", "sync <a+K/>@1", "sync <a+KL/>@1", "import <b/>"]);
        });

        it("posts an edit made during an import before the import a show queued behind it", async () => {
            const { sync, log, edit, holdImports } = createModelSync();
            const release = holdImports();
            sync.receive(1);
            void sync.importOnArrival("<a/>", 1, "hidden");
            await endOfTask();
            edit("<a+K/>");
            sync.receive(2);
            void sync.importOnArrival("<b/>", 2, "hidden");
            sync.receive(2);
            void sync.importOnArrival("<b/>", 2, "shown");
            await endOfTask();

            release();
            await endOfTask();

            expect(log).toEqual(["import <a/>", "sync <a+K/>@1", "import <b/>"]);
        });

        it("imports at the shown window the merge of an edit that the import before it crossed", async () => {
            const { sync, log, edit } = createModelSync();
            sync.receive(1);
            void sync.importOnArrival("<a/>", 1, "hidden");
            await endOfTask();
            edit("<a+E/>");
            await endOfTask();
            await vi.advanceTimersByTimeAsync(100);
            sync.receive(2);
            void sync.importOnArrival("<b/>", 2, "hidden");
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS - 100);
            expect(log).toEqual(["import <a/>", "sync <a+E/>@1", "import <b/>"]);

            await vi.advanceTimersByTimeAsync(10);
            sync.receive(3);
            void sync.importOnArrival("<b+E/>", 3, "hidden");
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);

            expect(log).toEqual(["import <a/>", "sync <a+E/>@1", "import <b/>", "import <b+E/>"]);
        });

        it("imports on show the text that waits for the hidden window at once, and keeps no timer", async () => {
            const { sync, imported } = createRecordingSync();
            sync.receive(1);
            void sync.importOnArrival("<a/>", 1, "hidden");
            await endOfTask();
            sync.receive(2);
            void sync.importOnArrival("<b/>", 2, "hidden");

            sync.receive(2);
            void sync.importOnArrival("<b/>", 2, "shown");
            await endOfTask();

            expect(imported).toEqual(["<a/>", "<b/>"]);
            expect(sync.hasPendingHostUpdate()).toBe(false);
            expect(vi.getTimerCount()).toBe(0);
        });

        it("imports nothing on show at the revision the page imported while hidden", async () => {
            const { sync, imported } = createRecordingSync();
            sync.receive(1);
            await sync.importOnArrival("<a/>", 1, "hidden");

            sync.receive(1);
            void sync.importOnArrival("<a/>", 1, "shown");
            await vi.runAllTimersAsync();

            expect(imported).toEqual(["<a/>"]);
            expect(sync.hasPendingHostUpdate()).toBe(false);
        });

        it("waits the shown window for the next push after a show that imported nothing", async () => {
            const { sync, imported } = createRecordingSync();
            sync.receive(1);
            await sync.importOnArrival("<a/>", 1, "hidden");
            sync.receive(1);
            await sync.importOnArrival("<a/>", 1, "shown");

            sync.receive(2);
            void sync.importOnArrival("<b/>", 2, "shown");
            await endOfTask();

            expect(imported).toEqual(["<a/>"]);
            await vi.runAllTimersAsync();
            expect(imported).toEqual(["<a/>", "<b/>"]);
        });

        it("imports a post at the revision it holds again when the page was not hidden", async () => {
            const { sync, imported } = createRecordingSync();
            sync.receive(1);
            await sync.importOnArrival("<a/>", 1);

            sync.receive(1);
            void sync.importOnArrival("<a/>", 1);
            await vi.runAllTimersAsync();

            expect(imported).toEqual(["<a/>", "<a/>"]);
        });

        describe("that names the sync the host settled, at the revision of the newest import", () => {
            it.each([{ settledSync: "page:1" }, { settledSync: null }])(
                "imports nothing once that import ended, and keeps an edit made since ($settledSync)",
                async ({ settledSync }) => {
                    const { sync, log, edit } = createModelSync();
                    sync.receive(1);
                    await sync.importOnArrival("<a/>", 1);
                    edit("<a+K/>");
                    await endOfTask();

                    sync.receive(1, settledSync);
                    await sync.importOnArrival("<a/>", 1, "shown", settledSync);
                    await vi.runAllTimersAsync();

                    expect(log).toEqual(["import <a/>", "sync <a+K/>@1"]);
                    expect(sync.hasPendingHostUpdate()).toBe(false);
                },
            );

            it("imports nothing while that import runs", async () => {
                const { sync, log, holdImports } = createModelSync();
                const release = holdImports();
                sync.receive(1);
                void sync.importOnArrival("<a/>", 1);
                await endOfTask();

                sync.receive(1, "page:1");
                void sync.importOnArrival("<a/>", 1, "shown", "page:1");
                release();
                await vi.runAllTimersAsync();

                expect(log).toEqual(["import <a/>"]);
            });

            it("tries a text the page could not read no second time", async () => {
                const importDocument = vi.fn().mockRejectedValue(new Error("unparsable"));
                const { sync } = createSync({ importDocument });
                sync.receive(1);
                await expect(sync.importOnArrival("<broken", 1)).rejects.toThrow("unparsable");

                sync.receive(1, "page:1");
                await sync.importOnArrival("<broken", 1, "shown", "page:1");
                await vi.runAllTimersAsync();

                expect(importDocument).toHaveBeenCalledOnce();
            });

            it("leaves a text that waits its place and its deadline", async () => {
                const { sync, imported } = createRecordingSync();
                sync.receive(1);
                await sync.importOnArrival("<a/>", 1);
                sync.receive(2);
                void sync.importOnArrival("<b/>", 2);
                await vi.advanceTimersByTimeAsync(100);

                sync.receive(2, "page:1");
                await sync.importOnArrival("<b/>", 2, "shown", "page:1");
                await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS - 101);
                expect(imported).toEqual(["<a/>"]);
                await vi.advanceTimersByTimeAsync(1);
                expect(imported).toEqual(["<a/>", "<b/>"]);
                await vi.runAllTimersAsync();

                expect(imported).toEqual(["<a/>", "<b/>"]);
            });

            it("lets the merge of a later edit still replace the text a hidden page waits with", async () => {
                const { sync, log, edit } = await withHiddenTextWaiting();
                await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
                edit("<a+K/>");
                edit("<a+K+L/>");
                await endOfTask();
                log.length = 0;

                sync.receive(2, "page:1");
                void sync.importOnArrival("<b/>", 2, "hidden", "page:1");
                await endOfTask();
                sync.receive(3, "page:2");
                void sync.importOnArrival("<b+L/>", 3, "hidden", "page:2");
                await vi.runAllTimersAsync();

                expect(log).toEqual(["import <b+L/>"]);
            });

            it("does not count as the post that hid the page", async () => {
                const { sync, imported } = createRecordingSync();
                sync.receive(1);
                await sync.importOnArrival("<a/>", 1);
                sync.receive(1, "page:1");
                await sync.importOnArrival("<a/>", 1, "hidden", "page:1");

                sync.receive(2, "page:1");
                void sync.importOnArrival("<b/>", 2, "shown", "page:1");
                await endOfTask();

                expect(imported).toEqual(["<a/>"]);
            });

            it("opens no window for the next push", async () => {
                const { sync, imported } = createRecordingSync();
                sync.receive(1);
                await sync.importOnArrival("<a/>", 1);
                await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
                sync.receive(1, "page:1");
                await sync.importOnArrival("<a/>", 1, "shown", "page:1");

                sync.receive(2, "page:1");
                void sync.importOnArrival("<b/>", 2, "shown", "page:1");
                await endOfTask();

                expect(imported).toEqual(["<a/>", "<b/>"]);
            });

            it("lets a flush that exports meanwhile answer with its export", async () => {
                const slowExport = deferred<string>();
                const { sync, posted } = createSync({
                    exportDocument: vi.fn().mockReturnValueOnce(slowExport.promise),
                    hasPendingInput: () => true,
                });
                sync.receive(1);
                await sync.importOnArrival("<a/>", 1);
                const flushing = sync.respondToFlush(new FlushDocumentQuery(9));
                await endOfTask();

                sync.receive(1, "page:1");
                await sync.importOnArrival("<a/>", 1, "shown", "page:1");
                slowExport.resolve("<typed/>");
                await flushing;

                expect(posted).toEqual([new DocumentFlushedCommand(9, "<typed/>", "flushed", 1)]);
            });
        });

        it("drains a throttled import on demand", async () => {
            const { sync, imported } = createRecordingSync();
            sync.receive(1);
            await sync.importOnArrival("<a/>", 1);
            sync.receive(2);
            void sync.importOnArrival("<b/>", 2);
            expect(vi.getTimerCount()).toBe(1);

            await sync.flushPendingImports(() => undefined);

            expect(imported).toEqual(["<a/>", "<b/>"]);
            expect(sync.documentRevision()).toBe(2);
            expect(vi.getTimerCount()).toBe(0);
        });

        it("ends a drain under a stream once the texts that waited when it began are imported", async () => {
            const IMPORT_MS = 150;
            const PUSH_INTERVAL_MS = 60;
            let imports = 0;
            const { sync } = createSync({
                importDocument: () => {
                    imports++;
                    return new Promise((resolve) => setTimeout(resolve, IMPORT_MS));
                },
            });
            let revision = 1;
            sync.receive(revision);
            void sync.importOnArrival("<r1/>", revision);
            let drained = false;
            void sync.flushPendingImports(() => undefined).then(() => (drained = true));

            for (let elapsed = 0; elapsed < 2000; elapsed += PUSH_INTERVAL_MS) {
                await vi.advanceTimersByTimeAsync(PUSH_INTERVAL_MS);
                revision++;
                sync.receive(revision);
                void sync.importOnArrival(`<r${revision}/>`, revision);
            }

            expect(drained).toBe(true);
            expect(imports).toBeLessThanOrEqual(Math.ceil(2000 / IMPORT_THROTTLE_MIN_MS) + 2);
            sync.cancelPendingImports();
        });

        it("waits for a running throttled import before a drain ends", async () => {
            const importRunning = deferred<void>();
            const { sync } = createSync({ importDocument: () => importRunning.promise });
            sync.receive(1);
            void sync.importOnArrival("<a/>", 1);
            await endOfTask();
            let drained = false;

            void sync.flushPendingImports(() => undefined).then(() => (drained = true));
            await endOfTask();
            expect(drained).toBe(false);
            importRunning.resolve();
            await endOfTask();

            expect(drained).toBe(true);
            expect(sync.documentRevision()).toBe(1);
        });

        it("waits for a running first import before it drains", async () => {
            const firstImport = deferred<void>();
            const { sync } = createSync({ importDocument: () => firstImport.promise });
            sync.receive(1);
            void sync.importNow("<a/>", 1);
            await endOfTask();
            expect(sync.hasPendingHostUpdate()).toBe(true);

            const drained = sync.flushPendingImports(() => undefined);
            firstImport.resolve();
            await drained;

            expect(sync.hasPendingHostUpdate()).toBe(false);
            expect(sync.documentRevision()).toBe(1);
        });

        it("reports a failed throttled import and keeps draining", async () => {
            const importDocument = vi
                .fn()
                .mockResolvedValueOnce(undefined)
                .mockRejectedValueOnce(new Error("bad xml"))
                .mockResolvedValueOnce(undefined);
            const { sync } = createSync({ importDocument });
            const errors: unknown[] = [];
            sync.receive(1);
            await sync.importOnArrival("<a/>", 1);
            sync.receive(2);
            sync.importOnArrival("<broken/>", 2).catch(() => undefined);

            await sync.flushPendingImports((error) => errors.push(error));

            expect(errors).toEqual([new Error("bad xml")]);
            expect(sync.hasPendingHostUpdate()).toBe(false);
        });

        it("rejects the callers of a failed import", async () => {
            const { sync } = createSync({
                importDocument: () => Promise.reject(new Error("bad xml")),
            });
            sync.receive(1);

            await expect(sync.importOnArrival("<broken/>", 1)).rejects.toThrow("bad xml");
        });

        it("waits behind an operation that holds the queue and then imports the newest text", async () => {
            const { sync, imported } = createRecordingSync();
            const operation = deferred<void>();
            void sync.runExclusive(() => operation.promise);
            sync.receive(1);
            void sync.importOnArrival("<a/>", 1);
            sync.receive(2);
            const newest = sync.importOnArrival("<b/>", 2);

            operation.resolve();
            await newest;

            expect(imported).toEqual(["<b/>"]);
            expect(sync.documentRevision()).toBe(2);
        });

        it("drops a waiting import and settles its callers when cancelled", async () => {
            const { sync, imported } = createRecordingSync();
            sync.receive(1);
            await sync.importOnArrival("<a/>", 1);
            sync.receive(2);
            const waiting = sync.importOnArrival("<b/>", 2);

            sync.cancelPendingImports();

            await expect(waiting).resolves.toBeUndefined();
            expect(sync.hasPendingHostUpdate()).toBe(false);
            expect(vi.getTimerCount()).toBe(0);
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
            expect(imported).toEqual(["<a/>"]);
        });

        it("cancels a waiting import and its timer on dispose", async () => {
            const { sync, imported } = createRecordingSync();
            sync.receive(1);
            await sync.importOnArrival("<a/>", 1);
            sync.receive(2);
            void sync.importOnArrival("<b/>", 2);

            sync.dispose();

            expect(vi.getTimerCount()).toBe(0);
            await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
            expect(imported).toEqual(["<a/>"]);
        });
    });

    it("drains the pending sync under the flush lock before answering a destructive flush", async () => {
        const { sync, posted, flushLock } = createSync();
        sync.scheduleSync();

        await sync.respondToFlush(new FlushDocumentQuery(7, true));

        expect(flushLock.acquire).toHaveBeenCalled();
        expect(posted).toEqual([
            new SyncDocumentCommand("<exported/>", 0),
            new DocumentFlushedCommand(7, "<exported/>", "flushed", 0),
        ]);
    });

    it("exports an already-synced edit to a recovery flush until a host import replaces it", async () => {
        const { sync, posted } = createSync();
        sync.receive(1);
        await sync.importNow("<host/>", 1);
        sync.scheduleSync();
        await endOfTask();

        await sync.respondToFlush(new FlushDocumentQuery(9, true, true));
        sync.receive(2);
        await sync.importNow("<rendered/>", 2);
        await sync.respondToFlush(new FlushDocumentQuery(10, true, true));

        expect(posted).toEqual([
            new SyncDocumentCommand("<exported/>", 1),
            new DocumentFlushedCommand(9, "<exported/>", "flushed", 1),
            new DocumentFlushedCommand(10, undefined, "clean", 2),
        ]);
    });

    describe("input the surface has not applied yet", () => {
        // Applying the input edits the document, as a properties-panel value does through a modeling command.
        function createSyncWithPendingInput() {
            let documentContent = "<before/>";
            let pendingInput: string | undefined = "<typed/>";
            const context = createSync({
                exportDocument: async () => documentContent,
                hasPendingInput: () => pendingInput !== undefined,
                flushPendingInput: () => {
                    if (pendingInput === undefined) return;
                    documentContent = pendingInput;
                    pendingInput = undefined;
                    context.sync.scheduleSync();
                },
            });
            return context;
        }

        it("counts as a pending sync", () => {
            const { sync } = createSyncWithPendingInput();

            expect(sync.hasPendingSync()).toBe(true);
        });

        it("reaches the export of a save and goes out in its own sync too", async () => {
            const { sync, posted } = createSyncWithPendingInput();

            await sync.respondToFlush(new FlushDocumentQuery(3));

            expect(posted).toEqual([
                new SyncDocumentCommand("<typed/>", 0),
                new DocumentFlushedCommand(3, "<typed/>", "flushed", 0),
            ]);
            expect(sync.hasPendingSync()).toBe(false);
        });

        it("is synced before a destructive flush exports", async () => {
            const { sync, posted } = createSyncWithPendingInput();

            await sync.respondToFlush(new FlushDocumentQuery(4, true));

            expect(posted).toEqual([
                new SyncDocumentCommand("<typed/>", 0),
                new DocumentFlushedCommand(4, "<typed/>", "flushed", 0),
            ]);
        });

        it("is synced when the pending sync is drained", async () => {
            const { sync, posted } = createSyncWithPendingInput();

            await sync.flushPendingSync();

            expect(posted).toEqual([new SyncDocumentCommand("<typed/>", 0)]);
            expect(sync.hasPendingSync()).toBe(false);
        });
    });

    it("reports itself unavailable to a flush before the modeler is ready", async () => {
        const { sync, posted, setReady } = createSync();
        setReady(false);

        await sync.respondToFlush(new FlushDocumentQuery(8));

        expect(posted).toEqual([new DocumentFlushedCommand(8, undefined, "unavailable")]);
    });

    it("stops posting and releases the flush lock once disposed", async () => {
        const { sync, posted, flushLock } = createSync();
        sync.scheduleSync();

        sync.dispose();
        await endOfTask();

        expect(posted).toEqual([]);
        expect(flushLock.release).toHaveBeenCalled();
    });
});

// Type-level spec: the `typecheck` script fails when an expectation breaks.
describe("WebviewDocumentSync's readability", () => {
    const rejected = Object.assign(new Error("unclosed tag"), { code: "unreadableText" });

    function importing(texts: Record<string, Error | undefined>) {
        return vi.fn(async (content: string | undefined) => {
            const failure = texts[content ?? ""];
            if (failure) throw failure;
        });
    }

    it("says once that the document became unreadable, and again when a text imports", async () => {
        const changes: ReadabilityChange[] = [];
        const { sync } = createSync(
            { importDocument: importing({ "<broken/>": rejected }) },
            (change) => changes.push(change),
        );
        await sync.importNow("<valid/>", 1);

        for (const revision of [2, 3, 4]) {
            await sync.importNow("<broken/>", revision).catch(() => undefined);
        }
        await sync.importNow("<valid/>", 5);

        expect(changes).toEqual([
            { kind: "becameUnreadable", cause: "unreadableText" },
            { kind: "becameReadable" },
        ]);
        expect(sync.documentRevision()).toBe(5);
    });

    it("rethrows the rejection, so the boot and the router still report it", async () => {
        const { sync } = createSync(
            { importDocument: importing({ "<broken/>": rejected }) },
            () => {},
        );

        await expect(sync.importNow("<broken/>", 1)).rejects.toBe(rejected);
    });

    it("tells the listener before the import's caller hears of the rejection", async () => {
        const order: string[] = [];
        const { sync } = createSync({ importDocument: importing({ "<broken/>": rejected }) }, () =>
            order.push("listener"),
        );

        await sync.importNow("<broken/>", 1).catch(() => order.push("caller"));

        expect(order).toEqual(["listener", "caller"]);
    });

    it("counts a failure of the editor itself as no unreadable text", async () => {
        const changes: ReadabilityChange[] = [];
        const { sync } = createSync(
            { importDocument: importing({ "<host/>": new Error("Modeler is not initialized!") }) },
            (change) => changes.push(change),
        );

        await sync.importNow("<host/>", 1).catch(() => undefined);

        expect(changes).toEqual([]);
        expect(sync.hasPendingHostUpdate()).toBe(false);
    });

    it("keeps the host's text in a flush while the document cannot be read", async () => {
        const { sync } = createSync(
            { importDocument: importing({ "<broken/>": rejected }) },
            () => {},
        );
        await sync.importNow("<valid/>", 1);
        await sync.importNow("<broken/>", 2).catch(() => undefined);

        expect(sync.hasPendingHostUpdate()).toBe(true);
        await sync.importNow("<valid/>", 3);
        expect(sync.hasPendingHostUpdate()).toBe(false);
    });

    it("keeps the last import's revision and the host's text while the document is empty, and follows the cause", async () => {
        const changes: ReadabilityChange[] = [];
        const { sync } = createSync(
            { importDocument: importing({ "": emptyDocument(), "<broken/>": rejected }) },
            (change) => changes.push(change),
        );
        await sync.importNow("<valid/>", 1);

        await sync.importNow("", 2).catch(() => undefined);
        expect(sync.documentRevision()).toBe(1);
        expect(sync.hasPendingHostUpdate()).toBe(true);
        await sync.importNow("<broken/>", 3).catch(() => undefined);
        await sync.importNow("<valid/>", 4);

        expect(changes).toEqual([
            { kind: "becameUnreadable", cause: "emptyDocument" },
            { kind: "causeChanged", cause: "unreadableText" },
            { kind: "becameReadable" },
        ]);
        expect(sync.documentRevision()).toBe(4);
        expect(sync.hasPendingHostUpdate()).toBe(false);
    });

    it("tracks nothing for a page that asked for no readability", async () => {
        const { sync } = createSync({ importDocument: importing({ "<broken/>": rejected }) });

        await sync.importNow("<broken/>", 1).catch(() => undefined);

        expect(sync.hasPendingHostUpdate()).toBe(false);
    });
});

describe("WebviewDocumentSync's import reports", () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    /** A surface whose imports take the given lengths in turn; one given as `"fails"` rejects. */
    function importsTaking(...lengths: (number | "fails")[]) {
        const reports: [number, number][] = [];
        const context = createSync(
            {
                importDocument: () =>
                    new Promise<void>((resolve, reject) => {
                        const length = lengths.shift() ?? 0;
                        if (length === "fails") reject(new Error("unreadable"));
                        else setTimeout(resolve, length);
                    }),
            },
            undefined,
            { onTextImported: (revision, importMs) => reports.push([revision, importMs]) },
        );
        return { ...context, reports };
    }

    it("reports each import's revision and length, the first document's too", async () => {
        const { sync, reports } = importsTaking(1200, 250, 400);
        sync.receive(1);
        const first = sync.importNow("<a/>", 1);
        await vi.advanceTimersByTimeAsync(1200);
        await first;

        sync.receive(2);
        void sync.importOnArrival("<b/>", 2, "hidden");
        await vi.advanceTimersByTimeAsync(250);
        sync.receive(3);
        void sync.importOnArrival("<c/>", 3, "hidden");
        await vi.advanceTimersByTimeAsync(HIDDEN_IMPORT_FLOOR_MS + 400);

        expect(reports).toEqual([
            [1, 1200],
            [2, 250],
            [3, 400],
        ]);
    });

    it("reports whether the surface patched its canvas instead of importing", async () => {
        const reports: [number, boolean][] = [];
        const drawn = [{ patched: false }, { patched: true }, undefined];
        const { sync } = createSync(
            { importDocument: () => Promise.resolve(drawn.shift()) },
            undefined,
            { onTextImported: (revision, _importMs, patched) => reports.push([revision, patched]) },
        );

        for (const revision of [1, 2, 3]) {
            sync.receive(revision);
            await sync.importNow(`<r${revision}/>`, revision);
        }

        expect(reports).toEqual([
            [1, false],
            [2, true],
            [3, false],
        ]);
    });

    // The host then never takes the page for caught up, and never parks it.
    it("reports no import that failed", async () => {
        const { sync, reports } = importsTaking("fails", "fails");
        sync.receive(1);
        await expect(sync.importNow("<a/>", 1)).rejects.toThrow("unreadable");
        sync.receive(2);
        await expect(sync.importOnArrival("<b/>", 2)).rejects.toThrow("unreadable");

        expect(reports).toEqual([]);
    });

    it("reports nothing once disposed", async () => {
        const { sync, reports } = importsTaking(100);
        sync.receive(1);
        const first = sync.importNow("<a/>", 1);
        sync.dispose();
        await vi.advanceTimersByTimeAsync(100);
        await first;

        expect(reports).toEqual([]);
    });
});

describe("WebviewDocumentSync's model revision", () => {
    // A modeler reports what an import changed from inside the import, before it ends.
    it("stands on the revision an import brings from inside the import, and keeps it for an edit made after it", async () => {
        const seenDuringImport: number[] = [];
        const { sync } = createSync({
            importDocument: async () => {
                seenDuringImport.push(sync.modelRevision());
            },
        });
        sync.receive(1);
        await sync.importNow("<a/>", 1);
        sync.receive(2);
        await sync.importOnArrival("<b/>", 2);
        sync.scheduleSync();

        expect({ seenDuringImport, afterEdit: sync.modelRevision() }).toEqual({
            seenDuringImport: [1, 2],
            afterEdit: 2,
        });
    });

    it("stands on the revision it held before an import that failed", async () => {
        const { sync } = createSync({
            importDocument: async (content) => {
                if (content === "<broken/>") throw new Error("unreadable");
            },
        });
        sync.receive(1);
        await sync.importNow("<a/>", 1);
        sync.receive(2);

        await expect(sync.importOnArrival("<broken/>", 2)).rejects.toThrow("unreadable");

        expect(sync.modelRevision()).toBe(1);
    });
});

describe("WebviewDocumentSync's host channel", () => {
    type DocumentSyncChannel = ConstructorParameters<typeof WebviewDocumentSync>[0];

    it("takes a channel that accepts every message the sync posts", () => {
        expectTypeOf<{
            postMessage: (
                message: SyncDocumentCommand | DocumentFlushedCommand | LogErrorCommand,
            ) => void;
        }>().toExtend<DocumentSyncChannel>();
    });

    it("refuses a channel that cannot take the error it reports", () => {
        expectTypeOf<{
            postMessage: (message: SyncDocumentCommand | DocumentFlushedCommand) => void;
        }>().not.toExtend<DocumentSyncChannel>();
    });
});
