/** The steps of an editor's own undo history a host may ask the page to take. */
export const EDITOR_HISTORY_STEPS = ["undo", "redo"] as const;

export type EditorHistoryStep = (typeof EDITOR_HISTORY_STEPS)[number];

export function isEditorHistoryStep(value: string): value is EditorHistoryStep {
    return (EDITOR_HISTORY_STEPS as readonly string[]).includes(value);
}
