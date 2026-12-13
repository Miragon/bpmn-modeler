import type {
    HostUndoHistoryResetCause,
    UndoHistoryResetCause,
} from "@miragon/bpmn-modeler-shared";

export type { UndoHistoryResetCause };

/** What the page saw around one import of a host text. */
export interface HostImportFacts {
    readonly hadHistoryBefore: boolean;
    readonly importCompleted: boolean;
    readonly hasHistoryAfter: boolean;
}

/**
 * Whether the first undo or redo that finds nothing owes the user a word on
 * why: an import of a host text, or a page its host rebuilt, emptied the
 * history the user may expect to step back through. Told once per reset.
 */
export class UndoHistoryReset {
    static readonly nothingToTell = new UndoHistoryReset(undefined, false);

    private constructor(
        private readonly owed: UndoHistoryResetCause | undefined,
        /** The next import shows a step the host's own-edit history took, not an outside change. */
        private readonly ownStepImportExpected: boolean,
    ) {}

    /** A reloaded page starts with no history. */
    static afterPageReload(pageBeforeHadHistory: boolean): UndoHistoryReset {
        return pageBeforeHadHistory
            ? new UndoHistoryReset("pageReloaded", false)
            : UndoHistoryReset.nothingToTell;
    }

    /**
     * A host text arrived. One that is a step the host took means the history
     * the page lost is not lost, so nothing is owed, and its import owes
     * nothing either; folded behind a later ordinary text, the import owes again.
     */
    hostFileArrived(ownHistoryStep: boolean): UndoHistoryReset {
        return ownHistoryStep
            ? new UndoHistoryReset(undefined, true)
            : new UndoHistoryReset(this.owed, false);
    }

    /**
     * A drop carried across the import can leave a step behind, so a completed
     * import counts as a reset whatever the stack holds after it.
     */
    afterHostImport({
        hadHistoryBefore,
        importCompleted,
        hasHistoryAfter,
    }: HostImportFacts): UndoHistoryReset {
        if (this.ownStepImportExpected) return new UndoHistoryReset(this.owed, false);
        const discarded = hadHistoryBefore && (importCompleted || !hasHistoryAfter);
        return discarded ? new UndoHistoryReset("outsideChange", false) : this;
    }

    stepRequested(canTakeStep: boolean): ResetToTell {
        if (canTakeStep || this.owed === undefined) return { tells: undefined, next: this };
        return { tells: this.owed, next: this.told() };
    }

    /** The host found no step: its own cause first, else the page's, once. */
    hostAnswered(tells: HostUndoHistoryResetCause | undefined): ResetToTell {
        return { tells: tells ?? this.owed, next: this.told() };
    }

    private told(): UndoHistoryReset {
        return this.ownStepImportExpected
            ? new UndoHistoryReset(undefined, true)
            : UndoHistoryReset.nothingToTell;
    }
}

export interface ResetToTell {
    readonly tells: UndoHistoryResetCause | undefined;
    readonly next: UndoHistoryReset;
}

const RESET_TEXTS: Record<UndoHistoryResetCause, string> = {
    outsideChange: "Undo history was reset by a change made outside this editor.",
    pageReloaded: "Undo history was reset when this editor was reloaded.",
    editorClosed: "Undo history was reset when this editor was closed.",
};

/** The English source text; the page translates it. */
export function undoHistoryResetText(cause: UndoHistoryResetCause): string {
    return RESET_TEXTS[cause];
}

/** Every text the hint passes to translate, for the i18n harvest. */
export const UNDO_HISTORY_RESET_KEYS: readonly string[] = Object.values(RESET_TEXTS);
