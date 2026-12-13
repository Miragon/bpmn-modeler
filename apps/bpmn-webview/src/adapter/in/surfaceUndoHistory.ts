import { historyStepRoute, type UndoHistoryNotice } from "@miragon/bpmn-modeler-editor-chrome";
import {
    EDITOR_HISTORY_STEPS,
    type EditorHistoryStep,
    type HistoryMove,
    isHistoryMove,
} from "@miragon/bpmn-modeler-shared";
import { isEditableSurface } from "@miragon/bpmn-modeler/mode";

import type { SurfaceHandle } from "../../port/surface";

type HistoryStack = Record<EditorHistoryStep, () => void> & {
    canUndo(): boolean;
    canRedo(): boolean;
};

interface CommandStackEvents {
    on(event: "commandStack.changed", listener: (event: { trigger?: unknown }) => void): void;
}

/** The host's own-edit history, which takes a step the page's own stack cannot. */
export interface HostOwnHistory {
    offered(): boolean;
    ask(step: EditorHistoryStep): void;
    noteMove(move: HistoryMove): void;
}

interface EditorActionsLike {
    trigger(action: string): void;
}

const CAN_TAKE: Record<EditorHistoryStep, (stack: HistoryStack) => boolean> = {
    undo: (stack) => stack.canUndo(),
    redo: (stack) => stack.canRedo(),
};

/**
 * Whether a text surface's own key handler undoes: the properties panel runs
 * the diagram's, a code editor its own. Only the page's key guard asks; the
 * IntelliJ hook keeps the browser's text undo in a panel field.
 */
export function undoesForItself(surface: Element): boolean {
    return surface.closest(".bio-properties-panel-container, .cm-editor") !== null;
}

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
 * Hears every undo and redo of the surface's command stack and every change
 * of its history. The stack itself is wrapped, since the C7 and C8 properties
 * panels undo on it directly, past the editor actions. A step the stack cannot
 * take goes to the host's own-edit history when the host keeps one, which
 * then answers for the hint too.
 */
export function watchUndoHistory(
    surface: SurfaceHandle,
    notice: UndoHistoryNotice,
    ownHistory: HostOwnHistory,
): void {
    if (!isEditableSurface(surface)) return;
    const stack = surface.getService<HistoryStack>("commandStack");
    for (const step of EDITOR_HISTORY_STEPS) {
        const take = stack[step].bind(stack);
        stack[step] = () => {
            const canTakeStep = CAN_TAKE[step](stack);
            if (historyStepRoute(canTakeStep, ownHistory.offered()) === "host") {
                ownHistory.ask(step);
                return;
            }
            notice.historyStepRequested(canTakeStep);
            take();
        };
    }
    // One event per outermost command-stack call, with the call that made it; a clear moves nothing.
    surface.getService<CommandStackEvents>("eventBus").on("commandStack.changed", ({ trigger }) => {
        if (isHistoryMove(trigger)) ownHistory.noteMove(trigger);
    });
    // A surface a mode switch built starts without the history of the one before.
    notice.historyChanged(hasUndoHistory(surface));
    surface.onCommandStackChanged(() => notice.historyChanged(hasUndoHistory(surface)));
}
