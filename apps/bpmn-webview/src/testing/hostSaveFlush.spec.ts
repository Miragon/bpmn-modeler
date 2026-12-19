import {
    DocumentFlushedCommand,
    type DocumentFlushStatus,
    type FlushDocumentQuery,
} from "@miragon/bpmn-modeler-shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FLUSH_TIMEOUT_MS, FlushRoundTrip } from "./flushRoundTrip";
import { HostDocument } from "./hostDocument";
import { HostSaveFlush } from "./hostSaveFlush";

type PageReply = { status: DocumentFlushStatus; content?: string; documentRevision?: number };

const PAGE_REPLY_MS = 10;

describe("the emulated host's save flush", () => {
    let document: HostDocument;
    let posted: FlushDocumentQuery[];
    let pageReply: PageReply | undefined;
    let saves: HostSaveFlush;

    beforeEach(() => {
        document = new HostDocument("opened");
        posted = [];
        pageReply = undefined;
        const roundTrip: FlushRoundTrip = new FlushRoundTrip((query) => {
            posted.push(query);
            const reply = pageReply;
            if (!reply) return;
            setTimeout(
                () =>
                    roundTrip.handleReply(
                        new DocumentFlushedCommand(
                            query.token,
                            reply.content,
                            reply.status,
                            reply.documentRevision,
                        ),
                    ),
                PAGE_REPLY_MS,
            );
        });
        saves = new HostSaveFlush(
            document,
            (content, documentRevision) => document.applyWebviewSync(content, documentRevision),
            roundTrip,
        );
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("writes the page's export through the revision check and saves", async () => {
        pageReply = { status: "flushed", content: "edited", documentRevision: 0 };

        const record = await saves.save("explicit");

        expect(record).toMatchObject({
            trigger: "explicit",
            status: "flushed",
            replied: true,
            decision: "writeExport",
            outcome: "accepted",
            documentRevision: 0,
            hostRevision: 0,
            content: "edited",
        });
        expect(document.text).toBe("edited");
        expect(document.isDirty).toBe(false);
        expect(saves.records).toEqual([record]);
    });

    it("merges an export made against an older revision with the change that crossed it", async () => {
        const opened = "<a>\n  <b/>\n  <c/>\n  <d/>\n</a>\n";
        const merging = new HostDocument(opened, { admitMerged: () => "admitted" });
        const roundTrip: FlushRoundTrip = new FlushRoundTrip((query) => {
            const ours = opened.replace("<d/>", "<d ours/>");
            setTimeout(
                () =>
                    roundTrip.handleReply(
                        new DocumentFlushedCommand(query.token, ours, "flushed", 0, opened),
                    ),
                PAGE_REPLY_MS,
            );
        });
        saves = new HostSaveFlush(
            merging,
            (content, documentRevision, baseContent) =>
                merging.applyWebviewSync(content, documentRevision, { via: "flush", baseContent }),
            roundTrip,
        );
        merging.applyOutsideChange(merging.text.replace("<b/>", "<b peer/>"));

        const record = await saves.save("explicit");

        expect(record).toMatchObject({ outcome: "merged", hostRevision: 1 });
        expect(merging.text).toBe("<a>\n  <b peer/>\n  <c/>\n  <d ours/>\n</a>\n");
        expect(merging.revision).toBe(2);
    });

    it("drops an export made against an older revision and still saves", async () => {
        document.applyOutsideChange("peer");
        pageReply = { status: "flushed", content: "edited", documentRevision: 0 };

        const record = await saves.save("explicit");

        expect(record).toMatchObject({ outcome: "dropped", hostRevision: 1 });
        expect(document.text).toBe("peer");
        expect(document.isDirty).toBe(false);
    });

    it.each([
        ["host-updated", "keepHostDocument"],
        ["clean", "awaitSentSyncs"],
    ] as const)("writes nothing for a %s reply (%s)", async (status, decision) => {
        pageReply = { status, documentRevision: 0 };

        const record = await saves.save("explicit");

        expect(record).toMatchObject({ status, decision, outcome: "none", content: undefined });
        expect(document.text).toBe("opened");
    });

    it("decides unavailable when the page does not answer in time", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        const saved = saves.save("explicit");
        await vi.advanceTimersByTimeAsync(FLUSH_TIMEOUT_MS);

        await expect(saved).resolves.toMatchObject({
            status: "unavailable",
            replied: false,
            decision: "unavailable",
            outcome: "none",
        });
    });

    it("runs saves one after another", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        pageReply = { status: "clean", documentRevision: 0 };

        const first = saves.save("explicit");
        const second = saves.save("explicit");
        await vi.advanceTimersByTimeAsync(PAGE_REPLY_MS - 1);

        expect(posted.map((query) => query.token)).toEqual([1]);
        await vi.advanceTimersByTimeAsync(1);
        await first;
        expect(posted.map((query) => query.token)).toEqual([1, 2]);
        await vi.advanceTimersByTimeAsync(PAGE_REPLY_MS);
        await expect(second).resolves.toMatchObject({ status: "clean" });
    });

    it("runs a designIQ save only while the document is dirty", async () => {
        pageReply = { status: "clean", documentRevision: 1 };

        await expect(saves.save("designIq")).resolves.toBeUndefined();
        expect(posted).toEqual([]);
        document.applyOutsideChange("peer");

        await expect(saves.save("designIq")).resolves.toMatchObject({ trigger: "designIq" });
        expect(saves.records).toHaveLength(1);
    });

    it("records nothing for a save the host closed under", async () => {
        const saved = saves.save("explicit");
        await Promise.resolve();

        saves.close();

        await expect(saved).resolves.toBeUndefined();
        await expect(saves.save("explicit")).resolves.toBeUndefined();
        expect(saves.records).toEqual([]);
    });
});
