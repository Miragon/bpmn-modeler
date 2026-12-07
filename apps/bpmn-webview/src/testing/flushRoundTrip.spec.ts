import { DocumentFlushedCommand, type FlushDocumentQuery } from "@miragon/bpmn-modeler-shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FLUSH_TIMEOUT_MS, FlushRoundTrip } from "./flushRoundTrip";

describe("the emulated host's flush round trip", () => {
    let posted: FlushDocumentQuery[];
    let roundTrip: FlushRoundTrip;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        posted = [];
        roundTrip = new FlushRoundTrip((query) => posted.push(query));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("posts a non-destructive flush and resolves with the reply carrying its token", async () => {
        const request = roundTrip.request();

        expect(posted).toEqual([expect.objectContaining({ token: 1, destructive: false })]);
        roundTrip.handleReply(new DocumentFlushedCommand(1, "<xml />", "flushed", 3));

        await expect(request).resolves.toEqual({
            reply: { status: "flushed", content: "<xml />", documentRevision: 3 },
            replied: true,
        });
    });

    it("drops a reply with another token and answers unavailable after the timeout", async () => {
        const request = roundTrip.request();

        roundTrip.handleReply(new DocumentFlushedCommand(7, undefined, "clean", 0));
        vi.advanceTimersByTime(FLUSH_TIMEOUT_MS);

        await expect(request).resolves.toEqual({
            reply: { status: "unavailable" },
            replied: false,
        });
        roundTrip.handleReply(new DocumentFlushedCommand(1, undefined, "clean", 0));
    });

    it("gives every request a fresh token and refuses a second while one waits", async () => {
        const first = roundTrip.request();

        expect(() => roundTrip.request()).toThrow("still waiting");
        roundTrip.handleReply(new DocumentFlushedCommand(1, undefined, "clean", 0));
        await first;
        const second = roundTrip.request();
        roundTrip.handleReply(new DocumentFlushedCommand(2, undefined, "host-updated", 1));

        await expect(second).resolves.toMatchObject({ reply: { status: "host-updated" } });
        expect(posted.map((query) => query.token)).toEqual([1, 2]);
    });

    it("answers a waiting request as unanswered once cancelled", async () => {
        const request = roundTrip.request();

        roundTrip.cancel();

        await expect(request).resolves.toMatchObject({ replied: false });
    });
});
