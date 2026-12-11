import type { UndoHistoryNotice } from "@miragon/bpmn-modeler-editor-chrome";
import { type EditorHistoryStep, isEditorHistoryStep } from "@miragon/bpmn-modeler-shared";
import { isEditableSurface } from "@miragon/bpmn-modeler/mode";

import type { SurfaceHandle } from "../../port/surface";

interface HistoryStack {
    canUndo(): boolean;
    canRedo(): boolean;
}

interface EditorActionsLike {
    trigger(action: string): void;
}

interface EventBusLike {
    on(event: string, priority: number, listener: (event: { action: string }) => void): void;
}

// Below the editing lock's veto at 10000, so a step the lock refuses tells nothing.
const HINT_PRIORITY = 500;

const CAN_TAKE: Record<EditorHistoryStep, (stack: HistoryStack) => boolean> = {
    undo: (stack) => stack.canUndo(),
    redo: (stack) => stack.canRedo(),
};

/** Whether the live surface has any step to undo or redo; a viewer, or no surface yet, has none. */
export function hasUndoHistory(surface: SurfaceHandle | undefined): boolean {
    if (surface === undefined || !isEditableSurface(surface)) return false;
    const stack = surface.getService<HistoryStack>("commandStack");
    return stack.canUndo() || stack.canRedo();
}

/** Takes one step of the live surface's own history, as its keyboard does; a viewer has none. */
export function takeHistoryStep(surface: SurfaceHandle | undefined, step: EditorHistoryStep): void {
    if (surface === undefined || !isEditableSurface(surface)) return;
    surface.getService<EditorActionsLike>("editorActions").trigger(step);
}

/**
 * Hears every undo and redo the surface's editor actions run, from the canvas
 * keyboard, the page guard, the properties panel or a host, and every change
 * of its history.
 */
export function watchUndoHistory(surface: SurfaceHandle, notice: UndoHistoryNotice): void {
    if (!isEditableSurface(surface)) return;
    const stack = surface.getService<HistoryStack>("commandStack");
    surface
        .getService<EventBusLike>("eventBus")
        .on("editorActions.allowed", HINT_PRIORITY, ({ action }) => {
            if (isEditorHistoryStep(action)) {
                notice.historyStepRequested(CAN_TAKE[action](stack));
            }
        });
    // A surface a mode switch built starts without the history of the one before.
    notice.historyChanged(hasUndoHistory(surface));
    surface.onCommandStackChanged(() => notice.historyChanged(hasUndoHistory(surface)));
}
