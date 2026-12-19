/** Where the page tells the user why an undo or redo found nothing to take back. */
export interface UndoHistoryHintView {
    /** Shows the English source text a while; the view translates it. */
    show(text: string): void;
}

/** Where the page keeps, across a rebuild by its host, whether it had an undo history. */
export interface UndoHistoryMemory {
    hadHistory(): boolean;
    remember(hasHistory: boolean): void;
}
