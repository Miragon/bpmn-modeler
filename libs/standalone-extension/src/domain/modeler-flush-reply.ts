// A copy of the flush reply table in libs/shared/src/flush/domain/documentFlush.ts, which this
// package's build cannot import; the spec runs the shared rows and pins the types to it.

const FLUSH_REPLY_STATUSES = ["clean", "flushed", "host-updated", "unavailable"] as const;

export type FlushReplyStatus = (typeof FLUSH_REPLY_STATUSES)[number];

const HISTORY_MOVES = ["execute", "undo", "redo"] as const;

export type ReportedHistoryMoves = readonly (typeof HISTORY_MOVES)[number][] | "unreadable";

export type FlushReply =
    | {
          readonly status: "flushed";
          readonly content: string;
          readonly documentRevision?: number;
          readonly historyMoves?: ReportedHistoryMoves;
      }
    | {
          readonly status: Exclude<FlushReplyStatus, "flushed">;
          readonly documentRevision?: number;
      };

export type ObservedPageSync =
    | { readonly status: "failed" }
    | { readonly status: "synced"; readonly content: string; readonly documentRevision: number };

export type FlushWriteDecision =
    | {
          readonly kind: "writeExport";
          readonly content: string;
          readonly documentRevision?: number;
          readonly historyMoves?: ReportedHistoryMoves;
      }
    | {
          readonly kind: "writeObservedSync";
          readonly content: string;
          readonly documentRevision: number;
      }
    | { readonly kind: "awaitSentSyncs" }
    | { readonly kind: "keepHostDocument" }
    | { readonly kind: "syncFailed" }
    | { readonly kind: "unavailable" };

function readHistoryMoves(value: unknown): ReportedHistoryMoves {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) return "unreadable";
    const moves = value.filter((move) => HISTORY_MOVES.some((known) => known === move));
    return moves.length === value.length ? moves : "unreadable";
}

export function parseFlushReply(message: {
    readonly content?: unknown;
    readonly status?: unknown;
    readonly documentRevision?: unknown;
    readonly historyMoves?: unknown;
}): FlushReply | undefined {
    const content = message.content ?? undefined;
    if (content !== undefined && typeof content !== "string") {
        return undefined;
    }
    const rawStatus = message.status ?? (content === undefined ? "clean" : "flushed");
    const status = FLUSH_REPLY_STATUSES.find((known) => known === rawStatus) ?? "unavailable";
    const revision =
        typeof message.documentRevision === "number"
            ? { documentRevision: message.documentRevision }
            : {};

    if (status !== "flushed") {
        return { status, ...revision };
    }
    if (content === undefined) return { status: "unavailable", ...revision };
    const historyMoves = readHistoryMoves(message.historyMoves);
    return historyMoves === "unreadable" || historyMoves.length > 0
        ? { status, content, ...revision, historyMoves }
        : { status, content, ...revision };
}

export function decideFlushWrite(
    reply: FlushReply,
    observedSync: ObservedPageSync | undefined,
    destructive: boolean,
): FlushWriteDecision {
    if (reply.status === "flushed") {
        const { content, documentRevision, historyMoves } = reply;
        return {
            kind: "writeExport",
            content,
            ...(documentRevision === undefined ? {} : { documentRevision }),
            ...(historyMoves === undefined ? {} : { historyMoves }),
        };
    }
    if (observedSync?.status === "failed") {
        return { kind: "syncFailed" };
    }
    if (reply.status === "host-updated") {
        return { kind: "keepHostDocument" };
    }
    if (observedSync === undefined) {
        return reply.status === "clean" ? { kind: "awaitSentSyncs" } : { kind: "unavailable" };
    }
    if (reply.status === "clean" && destructive) {
        return { kind: "keepHostDocument" };
    }
    const pageImportedNewerHostDocument =
        reply.documentRevision !== undefined &&
        reply.documentRevision > observedSync.documentRevision;
    return pageImportedNewerHostDocument
        ? { kind: "keepHostDocument" }
        : {
              kind: "writeObservedSync",
              content: observedSync.content,
              documentRevision: observedSync.documentRevision,
          };
}
