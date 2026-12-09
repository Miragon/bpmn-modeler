import { normalizeLineEndings } from "../../kernel/domain/lineEndings";

/** What a host's document did with one core write. */
export type DocumentWriteResult = "applied" | "unchanged" | "refused";

/** {@link DocumentWriteResult}, or `stale`: the core did not pass on a write made against a replaced revision. */
export type DocumentWriteOutcome = DocumentWriteResult | "stale";

/** {@link DocumentWriteOutcome}, or `failed`: the write threw, and the modeler service already showed its error. */
export type DocumentSyncOutcome = DocumentWriteOutcome | "failed";

const HOLDS_WRITE: Record<DocumentSyncOutcome, boolean> = {
    applied: true,
    unchanged: true,
    refused: false,
    stale: false,
    failed: false,
};

/** Whether the document holds the written content afterwards. */
export function documentHoldsWrite(outcome: DocumentSyncOutcome): boolean {
    return HOLDS_WRITE[outcome];
}

/** Whether the write changed the document, so the core reads its own content back. */
export function writeChangedDocument(outcome: DocumentSyncOutcome): boolean {
    return outcome === "applied";
}

/** Whether two document texts are the same once line endings are normalized. */
export function sameDocumentText(actual: string, expected: string): boolean {
    return normalizeLineEndings(actual) === normalizeLineEndings(expected);
}
