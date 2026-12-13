/** The steps of an editor's own undo history a host may ask the page to take. */
export const EDITOR_HISTORY_STEPS = ["undo", "redo"] as const;

export type EditorHistoryStep = (typeof EDITOR_HISTORY_STEPS)[number];

export function isEditorHistoryStep(value: unknown): value is EditorHistoryStep {
    return EDITOR_HISTORY_STEPS.some((step) => step === value);
}

/**
 * How one change of the page's command stack moved its position: a sync
 * reports the moves made since the one before, with the text they made.
 */
export const HISTORY_MOVES = ["execute", "undo", "redo"] as const;

export type HistoryMove = (typeof HISTORY_MOVES)[number];

export function isHistoryMove(value: unknown): value is HistoryMove {
    return HISTORY_MOVES.some((move) => move === value);
}

/**
 * The moves a page reported with a text: none when it sent none, `unreadable`
 * when one of them is unknown, since moves read without it would place the
 * text at the wrong step.
 */
export type ReportedHistoryMoves = readonly HistoryMove[] | "unreadable";

/** Reads moves the host has not validated. */
export function readHistoryMoves(value: unknown): ReportedHistoryMoves {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value) || !value.every(isHistoryMove)) return "unreadable";
    return [...value];
}

/** Whether a page reported anything with its text: a reader leaves an empty list out. */
export function reportsHistoryMoves(moves: ReportedHistoryMoves): boolean {
    return moves === "unreadable" || moves.length > 0;
}

/** What emptied an editor's own undo history without the user asking. */
export const UNDO_HISTORY_RESET_CAUSES = ["outsideChange", "pageReloaded", "editorClosed"] as const;

export type UndoHistoryResetCause = (typeof UNDO_HISTORY_RESET_CAUSES)[number];

/** The causes the host tells: a rebuilt page is the page's own to tell. */
export type HostUndoHistoryResetCause = Exclude<UndoHistoryResetCause, "pageReloaded">;
