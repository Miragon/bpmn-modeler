import { historyKeyAction, isTextEditingSurface } from "@miragon/bpmn-modeler-browser";
import type { EditorHistoryStep } from "@miragon/bpmn-modeler-shared";

import { installTextUndoKeyGuard, type TextUndoKeyGuardOptions } from "./textUndoKeyGuard";

const MODAL = '[aria-modal="true"], dialog[open]';

export interface UndoKeyGuardOptions extends TextUndoKeyGuardOptions {
    /** Takes the step on the diagram's own history. */
    readonly takeStep: (step: EditorHistoryStep) => void;
}

/**
 * Keeps the undo and redo chords from the host: VS Code and Theia forward a
 * keydown that reaches the frame's window to the workbench, which undoes the
 * shared document, a co-writer's change included. Every chord the page sees
 * runs one history on the page and never reaches the window: the canvas's
 * own, a surface's own, the browser's text undo in other text surfaces, and
 * otherwise the diagram's ({@link installTextUndoKeyGuard} takes the text
 * surfaces).
 */
export function installUndoKeyGuard({
    takeStep,
    undoesForItself,
}: UndoKeyGuardOptions): () => void {
    const stopTextUndo = installTextUndoKeyGuard({ undoesForItself });
    const keepFromHost = (event: KeyboardEvent) => {
        const step = historyKeyAction(event);
        if (!step) return;
        event.stopPropagation();
        if (event.defaultPrevented || document.querySelector(MODAL)) return;
        if (event.target instanceof Element && isTextEditingSurface(event.target)) return;
        event.preventDefault();
        takeStep(step);
    };
    document.addEventListener("keydown", keepFromHost);
    return () => {
        stopTextUndo();
        document.removeEventListener("keydown", keepFromHost);
    };
}
