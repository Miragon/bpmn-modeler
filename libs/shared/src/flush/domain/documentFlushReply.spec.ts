import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
    decideFlushWrite,
    type FlushReply,
    type FlushWriteDecision,
    type ObservedPageSync,
    parseFlushReply,
} from "./documentFlush";
import { DOCUMENT_FLUSH_STATUSES, DocumentFlushedCommand } from "../../protocol/domain/messages";

// The Theia frontend's copy and the IntelliJ host run the same rows.
const CASES = JSON.parse(
    readFileSync(resolve(__dirname, "documentFlushReply.cases.json"), "utf8"),
) as {
    parse: { case: string; message: Record<string, unknown>; reply: FlushReply | null }[];
    decide: {
        case: string;
        reply: FlushReply;
        observedSync: ObservedPageSync | null;
        destructive: boolean;
        decision: FlushWriteDecision;
    }[];
};

describe("parseFlushReply", () => {
    it.each(CASES.parse)("reads $case", ({ message, reply }) => {
        expect(parseFlushReply(message) ?? null).toEqual(reply);
    });

    it("has a row for every status a page sends", () => {
        const statuses = CASES.parse.map((row) => row.message.status);

        expect(DOCUMENT_FLUSH_STATUSES.filter((status) => !statuses.includes(status))).toEqual([]);
    });

    it("reads the reply the page posts", () => {
        expect(parseFlushReply(new DocumentFlushedCommand(4, "<x/>", "flushed", 2))).toEqual({
            status: "flushed",
            content: "<x/>",
            documentRevision: 2,
        });
    });

    // TypeScript-only rows: the IntelliJ host never offers an own-edit history.
    it.each<[string, unknown, FlushReply]>([
        [
            "the moves of an export",
            ["undo", "execute"],
            {
                status: "flushed",
                content: "<x/>",
                documentRevision: 2,
                historyMoves: ["undo", "execute"],
            },
        ],
        [
            "a list with an unknown move as no moves",
            ["execute", "clear"],
            { status: "flushed", content: "<x/>", documentRevision: 2 },
        ],
        [
            "moves that are no list as none",
            "execute",
            { status: "flushed", content: "<x/>", documentRevision: 2 },
        ],
    ])("reads %s", (_case, historyMoves, reply) => {
        expect(
            parseFlushReply({
                content: "<x/>",
                status: "flushed",
                documentRevision: 2,
                historyMoves,
            }),
        ).toEqual(reply);
    });

    it("reads the moves of the reply the page posts", () => {
        expect(
            parseFlushReply(new DocumentFlushedCommand(4, "<x/>", "flushed", 2, ["execute"])),
        ).toEqual({
            status: "flushed",
            content: "<x/>",
            documentRevision: 2,
            historyMoves: ["execute"],
        });
    });

    it("reads no moves with a reply that has no export", () => {
        expect(
            parseFlushReply({ status: "clean", documentRevision: 2, historyMoves: ["execute"] }),
        ).toEqual({
            status: "clean",
            documentRevision: 2,
        });
    });
});

describe("decideFlushWrite", () => {
    it.each(CASES.decide)("$case", ({ reply, observedSync, destructive, decision }) => {
        expect(decideFlushWrite(reply, observedSync ?? undefined, destructive)).toEqual(decision);
    });

    it.each<[string, number | undefined, FlushWriteDecision]>([
        [
            "at its revision",
            2,
            {
                kind: "writeExport",
                content: "<x/>",
                documentRevision: 2,
                historyMoves: ["execute"],
            },
        ],
        [
            "without a revision",
            undefined,
            { kind: "writeExport", content: "<x/>", historyMoves: ["execute"] },
        ],
    ])("writes an export with the moves that made it, %s", (_case, documentRevision, decision) => {
        const reply: FlushReply = {
            status: "flushed",
            content: "<x/>",
            historyMoves: ["execute"],
            ...(documentRevision === undefined ? {} : { documentRevision }),
        };

        expect(decideFlushWrite(reply, undefined, false)).toEqual(decision);
    });

    it("has a row for every status a page sends", () => {
        const statuses = new Set(CASES.decide.map((row) => row.reply.status));

        expect(DOCUMENT_FLUSH_STATUSES.filter((status) => !statuses.has(status))).toEqual([]);
    });
});
