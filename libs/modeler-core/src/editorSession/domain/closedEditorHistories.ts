interface OpenEditor {
    readonly reopened: boolean;
    edited: boolean;
}

/**
 * The documents whose editor closed holding page edits in this window
 * session. A page's undo history ends with its editor, so the editor that
 * reopens such a document starts without it. A reopened editor closed
 * unedited passes the mark on, as its page never had the history back.
 * Forgets the document closed longest ago past its capacity.
 */
export class ClosedEditorHistories {
    // A Set iterates in insertion order: the first entry closed longest ago.
    private readonly closedWithHistory = new Set<string>();
    private readonly open = new Map<string, OpenEditor>();

    constructor(private readonly capacity = 512) {}

    opened(editorId: string): void {
        this.open.set(editorId, {
            reopened: this.closedWithHistory.delete(editorId),
            edited: false,
        });
    }

    edited(editorId: string): void {
        const editor = this.open.get(editorId);
        if (editor) editor.edited = true;
    }

    closed(editorId: string): void {
        const editor = this.open.get(editorId);
        this.open.delete(editorId);
        if (!editor || !(editor.edited || editor.reopened)) return;
        this.closedWithHistory.add(editorId);
        if (this.closedWithHistory.size > this.capacity) {
            const [closedLongestAgo] = this.closedWithHistory;
            this.closedWithHistory.delete(closedLongestAgo);
        }
    }

    /** Whether the open editor started after one of its document closed holding page edits. */
    reopenedWithoutHistory(editorId: string): boolean {
        return this.open.get(editorId)?.reopened ?? false;
    }
}
