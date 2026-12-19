import {
    type HostImportFacts,
    UndoHistoryReset,
    undoHistoryResetText,
} from "../domain/undoHistoryReset";
import type { UndoHistoryHintView, UndoHistoryMemory } from "../port/undoHistoryHint";

/** Tells the user once why an undo or redo finds nothing after its history was reset. */
export class UndoHistoryNotice {
    private reset: UndoHistoryReset;
    private hasHistory = false;

    /** Built with the page, whose history starts empty. */
    constructor(
        private readonly view: UndoHistoryHintView,
        private readonly memory: UndoHistoryMemory,
    ) {
        const pageBeforeHadHistory = memory.hadHistory();
        this.reset = UndoHistoryReset.afterPageReload(pageBeforeHadHistory);
        if (pageBeforeHadHistory) memory.remember(false);
    }

    editorOpened(reopenedWithoutHistory: boolean): void {
        this.reset = this.reset.afterEditorOpened(reopenedWithoutHistory);
    }

    hostTextImported(facts: HostImportFacts): void {
        this.reset = this.reset.afterHostImport(facts);
        this.historyChanged(facts.hasHistoryAfter);
    }

    historyChanged(hasHistory: boolean): void {
        if (hasHistory === this.hasHistory) return;
        this.hasHistory = hasHistory;
        this.memory.remember(hasHistory);
    }

    historyStepRequested(canTakeStep: boolean): void {
        const { tells, next } = this.reset.stepRequested(canTakeStep);
        this.reset = next;
        if (tells) this.view.show(undoHistoryResetText(tells));
    }
}
