import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, expectTypeOf, it } from "vitest";

import type {
    DocumentFlushStatus,
    FlushReply as SharedFlushReply,
    FlushWriteDecision as SharedFlushWriteDecision,
    ObservedPageSync as SharedObservedPageSync,
    ReportedHistoryMoves as SharedReportedHistoryMoves,
} from "@miragon/bpmn-modeler-shared";

import {
    decideFlushWrite,
    type FlushReply,
    type FlushReplyStatus,
    type FlushWriteDecision,
    type ObservedPageSync,
    parseFlushReply,
    type ReportedHistoryMoves,
} from "./modeler-flush-reply";

interface ParseRow {
    case: string;
    message: Record<string, unknown>;
    reply: FlushReply | null;
}

interface DecideRow {
    case: string;
    reply: FlushReply;
    observedSync: ObservedPageSync | null;
    destructive: boolean;
    decision: FlushWriteDecision;
}

const CASES = JSON.parse(
    readFileSync(
        resolve(__dirname, "../../../shared/src/flush/domain/documentFlushReply.cases.json"),
        "utf8",
    ),
) as {
    parse: ParseRow[];
    decide: DecideRow[];
    parseWithMoves: ParseRow[];
    decideWithMoves: DecideRow[];
};

describe("the copy of the shared flush reply table", () => {
    it("keeps the shared types", () => {
        expectTypeOf<FlushReplyStatus>().toEqualTypeOf<DocumentFlushStatus>();
        expectTypeOf<FlushReply>().toEqualTypeOf<SharedFlushReply>();
        expectTypeOf<ObservedPageSync>().toEqualTypeOf<SharedObservedPageSync>();
        expectTypeOf<FlushWriteDecision>().toEqualTypeOf<SharedFlushWriteDecision>();
        expectTypeOf<ReportedHistoryMoves>().toEqualTypeOf<SharedReportedHistoryMoves>();
    });

    it.each([...CASES.parse, ...CASES.parseWithMoves])("reads $case", ({ message, reply }) => {
        expect(parseFlushReply(message) ?? null).toEqual(reply);
    });

    it.each([...CASES.decide, ...CASES.decideWithMoves])(
        "$case",
        ({ reply, observedSync, destructive, decision }) => {
            expect(decideFlushWrite(reply, observedSync ?? undefined, destructive)).toEqual(
                decision,
            );
        },
    );
});
