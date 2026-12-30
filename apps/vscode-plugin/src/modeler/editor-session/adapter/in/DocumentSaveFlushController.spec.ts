import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentFlushService, PendingEditsFlush } from "@miragon/bpmn-modeler-core";
import { createTestHost, TestHost } from "@miragon/bpmn-modeler-core/testing";
import { DocumentFlushedCommand, FlushDocumentQuery } from "@miragon/bpmn-modeler-shared";

// Only `workspace.onWillSaveTextDocument` is touched at runtime; the hoisted spy
// lets the (hoisted) `vi.mock` factory close over it while keeping it assertable.
const onWillSaveTextDocumentMock = vi.fn();

vi.mock("vscode", () => ({
    workspace: {
        onWillSaveTextDocument: (...args: unknown[]) => onWillSaveTextDocumentMock(...args),
    },
}));

import { DocumentSaveFlushController, SAVE_FLUSH_LIMIT_MS } from "./DocumentSaveFlushController";

/**
 * Verifies the save hook's routing without a real VS Code host: the captured
 * `onWillSaveTextDocument` listener is fired with a stub event whose `waitUntil`
 * records the promise the controller hands back. The flush itself is covered by
 * the core's `PendingEditsFlush.spec.ts`.
 */
describe("DocumentSaveFlushController", () => {
    let host: TestHost;
    let flushes: DocumentFlushService;
    let listener: (event: unknown) => void;

    beforeEach(() => {
        onWillSaveTextDocumentMock.mockReset();
        host = createTestHost();
        flushes = new DocumentFlushService(host.store, host.notifier);
        const pendingEdits = new PendingEditsFlush(
            host.store,
            flushes,
            host.notifier,
            host.droppedEdits,
        );
        pendingEdits.serve(".bpmn", {
            sync: (editorId, content) => host.documents.write(editorId, content),
        });

        new DocumentSaveFlushController(host.store, pendingEdits, host.notifier).register({
            subscriptions: [],
        } as never);
        listener = onWillSaveTextDocumentMock.mock.calls[0][0] as (event: unknown) => void;
    });

    /** Fires the save listener and returns the promise handed to `waitUntil`, if any. */
    function fireSave(uri: string): Promise<unknown> | undefined {
        let captured: Promise<unknown> | undefined;
        listener({
            document: { uri: { toString: () => uri } },
            waitUntil: (promise: Promise<unknown>) => {
                captured = promise;
            },
        });
        return captured;
    }

    it("does not call waitUntil for an untracked document", () => {
        expect(fireSave("file:///x.bpmn")).toBeUndefined();
    });

    it("holds the save until the webview's pending edits are in the document", async () => {
        const editor = host.openEditor("/a.bpmn", "<v1/>");

        const saving = fireSave(editor.id);
        const [query] = editor.postedOfType<FlushDocumentQuery>("FlushDocumentQuery");
        flushes.handleReply(new DocumentFlushedCommand(query.token, "<v2/>"), editor.id);

        await saving;
        expect(editor.content).toBe("<v2/>");
        expect(host.notifier.logged("warning")).toEqual([]);
    });

    describe("while a merge outlasts the time VS Code gives a save listener", () => {
        beforeEach(() => {
            vi.useFakeTimers();
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it("lets the save go on, says so in the log and keeps the edit for the next save", async () => {
            const editor = host.openEditor("/a.bpmn", "<peer/>");
            void host.store.runInEditorQueue(editor.id, async () => {
                await new Promise((resolve) => setTimeout(resolve, SAVE_FLUSH_LIMIT_MS + 500));
                await host.documents.write(editor.id, "<merged/>");
            });
            let contentWhenSaved: string | undefined;

            void fireSave(editor.id)?.then(() => {
                contentWhenSaved = editor.content;
            });
            const [query] = editor.postedOfType<FlushDocumentQuery>("FlushDocumentQuery");
            flushes.handleReply(
                new DocumentFlushedCommand(query.token, undefined, "host-updated", 0),
                editor.id,
            );
            await vi.advanceTimersByTimeAsync(SAVE_FLUSH_LIMIT_MS - 1);
            const savedBeforeLimit = contentWhenSaved;
            await vi.advanceTimersByTimeAsync(1);

            expect(savedBeforeLimit).toBeUndefined();
            expect(contentWhenSaved).toBe("<peer/>");
            expect(host.notifier.logged("warning")).toEqual([
                "a.bpmn: saved without waiting any longer for the editor's last edits; an edit still on its way is in the next save.",
            ]);
            await vi.advanceTimersByTimeAsync(500);
            expect(editor.content).toBe("<merged/>");
        });
    });
});
