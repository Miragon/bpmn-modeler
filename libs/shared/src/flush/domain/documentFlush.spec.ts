import { describe, expect, expectTypeOf, it } from "vitest";

import {
    drainedEveryEdit,
    FLUSH_QUERY_TYPES,
    type FlushQuery,
    type FlushReply,
    isFlushQuery,
} from "./documentFlush";
import {
    DocumentFlushedCommand,
    FlushDocumentQuery,
    ReleaseDocumentFlushQuery,
    SyncDocumentCommand,
    TakeFocusQuery,
} from "../../protocol/domain/messages";

describe("isFlushQuery", () => {
    it.each([new FlushDocumentQuery(1, true), new ReleaseDocumentFlushQuery(1)])(
        "admits a $type",
        (message) => {
            expect(isFlushQuery(message)).toBe(true);
        },
    );

    it.each<{ type: unknown }>([
        new DocumentFlushedCommand(1, undefined, "clean"),
        new SyncDocumentCommand("<xml/>"),
        new TakeFocusQuery(),
        { type: "flushDocumentQuery" },
        { type: "FlushDocumentQuery " },
        { type: undefined },
        { type: 1 },
    ])("turns away a message of type $type", (message) => {
        expect(isFlushQuery(message)).toBe(false);
    });

    it("lists every query the flush responder answers", () => {
        expectTypeOf<(typeof FLUSH_QUERY_TYPES)[number]>().toEqualTypeOf<FlushQuery["type"]>();
    });
});

describe("drainedEveryEdit", () => {
    // A page whose host text waits or imports keeps the host's text, and an edit it holds back with it.
    it.each<{ reply: FlushReply; drained: boolean }>([
        { reply: { status: "flushed", content: "<x/>", documentRevision: 2 }, drained: true },
        { reply: { status: "clean", documentRevision: 2 }, drained: true },
        { reply: { status: "host-updated", documentRevision: 2 }, drained: false },
        { reply: { status: "unavailable" }, drained: false },
    ])(
        "says a $reply.status reply drained every edit of the page: $drained",
        ({ reply, drained }) => {
            expect(drainedEveryEdit(reply)).toBe(drained);
        },
    );
});
