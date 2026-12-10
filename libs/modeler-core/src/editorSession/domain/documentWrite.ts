import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

/**
 * What became of one core write: `stale` when it was made against a replaced
 * revision, whether the core caught that or the host did.
 */
export type DocumentWriteOutcome = "applied" | "unchanged" | "refused" | "stale";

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

/** The revision a write was made against: one without a revision counts as made against the first. */
export function writeBaseRevision(documentRevision: number | undefined): number {
    return documentRevision ?? 0;
}
