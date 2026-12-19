/** What emptied the editor's own undo history without the user asking. */
export type UndoHistoryResetCause = "outsideChange" | "pageRebuilt";

/** What the page saw around one import of a host text. */
export interface HostImportFacts {
    readonly hadHistoryBefore: boolean;
    readonly importCompleted: boolean;
    readonly hasHistoryAfter: boolean;
    /** The text was patched in, and the patch dropped no undo or redo step. */
    readonly historyKept: boolean;
}

/**
 * Whether the first undo or redo that finds nothing owes the user a word on
 * why: an import of a host text, or a page its host rebuilt or reopened, emptied the
 * history the user may expect to step back through. Told once per reset.
 */
export class UndoHistoryReset {
    static readonly nothingToTell = new UndoHistoryReset(undefined);

    private constructor(private readonly owed: UndoHistoryResetCause | undefined) {}

    /** A reloaded page starts with no history. */
    static afterPageReload(pageBeforeHadHistory: boolean): UndoHistoryReset {
        return pageBeforeHadHistory
            ? new UndoHistoryReset("pageRebuilt")
            : UndoHistoryReset.nothingToTell;
    }

    /** A reopened editor's page starts without the history its closed editor held. */
    afterEditorOpened(reopenedWithoutHistory: boolean): UndoHistoryReset {
        return reopenedWithoutHistory ? new UndoHistoryReset("pageRebuilt") : this;
    }

    /**
     * A drop carried across the import can leave a step behind, so a completed
     * import counts as a reset whatever the stack holds after it. A patch that
     * dropped no step reset nothing.
     */
    afterHostImport({
        hadHistoryBefore,
        importCompleted,
        hasHistoryAfter,
        historyKept,
    }: HostImportFacts): UndoHistoryReset {
        const discarded = hadHistoryBefore && !historyKept && (importCompleted || !hasHistoryAfter);
        return discarded ? new UndoHistoryReset("outsideChange") : this;
    }

    stepRequested(canTakeStep: boolean): {
        readonly tells: UndoHistoryResetCause | undefined;
        readonly next: UndoHistoryReset;
    } {
        if (canTakeStep || this.owed === undefined) return { tells: undefined, next: this };
        return { tells: this.owed, next: UndoHistoryReset.nothingToTell };
    }
}

const RESET_TEXTS: Record<UndoHistoryResetCause, string> = {
    outsideChange: "Undo history was reset by a change made outside this editor.",
    pageRebuilt: "Undo history was reset when this editor was closed or reloaded.",
};

/** The English source text; the page translates it. */
export function undoHistoryResetText(cause: UndoHistoryResetCause): string {
    return RESET_TEXTS[cause];
}

/** Every text the hint passes to translate, for the i18n harvest. */
export const UNDO_HISTORY_RESET_KEYS: readonly string[] = Object.values(RESET_TEXTS);
