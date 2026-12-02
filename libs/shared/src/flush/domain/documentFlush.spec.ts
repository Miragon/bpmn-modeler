import { describe, expect, expectTypeOf, it } from "vitest";

import { FLUSH_QUERY_TYPES, type FlushQuery, isFlushQuery } from "./documentFlush";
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
