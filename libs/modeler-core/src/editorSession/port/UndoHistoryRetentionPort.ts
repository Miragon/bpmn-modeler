/**
 * Whether the host keeps a closed editor's undo history for a document of this
 * scheme, as VS Code keeps a closed model's stack only for some schemes and
 * while `files.restoreUndoStack` is on.
 */
export interface UndoHistoryRetentionPort {
    keepsClosedHistory(documentScheme: string): boolean;
}
