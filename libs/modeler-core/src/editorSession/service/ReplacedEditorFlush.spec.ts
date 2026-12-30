import { beforeEach, describe, expect, it } from "vitest";

import { DocumentFlushedCommand, FlushDocumentQuery } from "@miragon/bpmn-modeler-shared";

import { createTestHost, FakeEditorHandle, TestHost } from "../../testing";
import { DocumentFlushService } from "./DocumentFlushService";
import { PendingEditsFlush } from "./PendingEditsFlush";
import { ReplacedEditorFlush } from "./ReplacedEditorFlush";

describe("ReplacedEditorFlush", () => {
    let host: TestHost;
    let flushes: DocumentFlushService;
    let replacedEditors: ReplacedEditorFlush;

    beforeEach(() => {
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
        replacedEditors = new ReplacedEditorFlush(host.store, pendingEdits, host.notifier);
    });

    function pageAnswersFlush(editor: FakeEditorHandle, content: string): void {
        const query = editor.postedOfType<FlushDocumentQuery>("FlushDocumentQuery").at(-1)!;
        flushes.handleReply(
            new DocumentFlushedCommand(query.token, content, "flushed", 0),
            editor.id,
        );
    }

    it("writes the first editor's waiting input into the document before a second editor replaces it", async () => {
        const first = host.openEditor("/work/diagram.bpmn", "<v1/>");

        const replacing = replacedEditors.flushBeforeReplacing(first.id);
        pageAnswersFlush(first, "<panel-input/>");
        await replacing;

        expect(first.content).toBe("<panel-input/>");
        expect(first.postedOfType<FlushDocumentQuery>("FlushDocumentQuery")[0].destructive).toBe(
            true,
        );
        expect(host.notifier.infos).toEqual([
            "diagram.bpmn opens in one modeler editor at a time, so its earlier editor was closed.",
        ]);
    });

    it("keeps the first editor until its sync that crossed an outside change is written", async () => {
        const first = host.openEditor("/work/diagram.bpmn", "<peer/>");
        let finishMerge: () => void = () => {};
        const merging = new Promise<void>((resolve) => (finishMerge = resolve));
        void host.store.runInEditorQueue(first.id, async () => {
            await merging;
            await host.documents.write(first.id, "<merged/>");
        });

        let contentWhenReplaced: string | undefined;
        const replacing = replacedEditors.flushBeforeReplacing(first.id).then(() => {
            contentWhenReplaced = first.content;
        });
        const query = first.postedOfType<FlushDocumentQuery>("FlushDocumentQuery").at(-1)!;
        flushes.handleReply(
            new DocumentFlushedCommand(query.token, undefined, "host-updated", 0),
            first.id,
        );
        await new Promise((resolve) => setTimeout(resolve, 0));
        finishMerge();
        await replacing;

        expect(contentWhenReplaced).toBe("<merged/>");
    });

    it("leaves a document no editor has open alone", async () => {
        await replacedEditors.flushBeforeReplacing("file:///work/diagram.bpmn");

        expect(host.notifier.infos).toEqual([]);
    });

    it("tells nothing when the first editor closed while it flushed", async () => {
        const first = host.openEditor("/work/diagram.bpmn", "<v1/>");

        const replacing = replacedEditors.flushBeforeReplacing(first.id);
        host.store.unregister(first.id, first);
        pageAnswersFlush(first, "<panel-input/>");
        await replacing;

        expect(host.notifier.infos).toEqual([]);
    });
});
