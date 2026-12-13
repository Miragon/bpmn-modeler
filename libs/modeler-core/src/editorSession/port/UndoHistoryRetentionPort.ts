/** Whether the host keeps a closed editor's undo history, as VS Code's `files.restoreUndoStack` does. */
export interface UndoHistoryRetentionPort {
    restoresClosedUndoHistory(): boolean;
}
