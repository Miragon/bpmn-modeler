import type { HostUndoHistoryResetCause } from "@miragon/bpmn-modeler-shared";

import {
    type HostImportFacts,
    type ResetToTell,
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

    /** Before its import: a step the host's own-edit history took is no outside change. */
    hostFileArrived(ownHistoryStep: boolean): void {
        this.reset = this.reset.hostFileArrived(ownHistoryStep);
    }

    /** The host's own-edit history held no step the page asked for. */
    ownHistoryStepAnswered(tells: HostUndoHistoryResetCause | undefined): void {
        this.tell(this.reset.hostAnswered(tells));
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
        this.tell(this.reset.stepRequested(canTakeStep));
    }

    private tell({ tells, next }: ResetToTell): void {
        this.reset = next;
        if (tells) this.view.show(undoHistoryResetText(tells));
    }
}
