/**
 * The schemes whose closed editor keeps its undo history, as VS Code's
 * `ModelService` keeps a closed model's stack only for these: an untitled or
 * virtual document cannot come back with the same text.
 */
const RETAINED_SCHEMES: ReadonlySet<string> = new Set(["file", "vscode-remote", "vscode-userdata"]);

/** Whether a closed editor's own-edit history is kept for its document's next editor. */
export function retainsClosedHistory(editorId: string, restoreUndoStack: boolean): boolean {
    const scheme = editorId.slice(0, Math.max(0, editorId.indexOf(":"))).toLowerCase();
    return restoreUndoStack && RETAINED_SCHEMES.has(scheme);
}

export interface ParkedHistorySize {
    readonly editorId: string;
    /** Counts up with each close: the order replaces a clock. */
    readonly closeOrder: number;
    readonly size: number;
}

/** The parked histories to drop, the earliest closed first, until the rest fits `budget`. */
export function historiesToEvict(parked: readonly ParkedHistorySize[], budget: number): string[] {
    let total = parked.reduce((sum, history) => sum + history.size, 0);
    const evicted: string[] = [];
    for (const history of [...parked].sort((a, b) => a.closeOrder - b.closeOrder)) {
        if (total <= budget) break;
        evicted.push(history.editorId);
        total -= history.size;
    }
    return evicted;
}

/**
 * In characters, near VS Code's 20 MB for every closed file's stack: one
 * history's open budget, the closed histories' shared one, and the documents
 * whose lost history the next editor still tells.
 */
export const OWN_HISTORY_LIMITS = {
    perHistoryCharacters: 8 * 2 ** 20,
    parkedCharacters: 16 * 2 ** 20,
    tombstones: 256,
} as const;

export type OwnHistoryLimits = { readonly [Limit in keyof typeof OWN_HISTORY_LIMITS]: number };
