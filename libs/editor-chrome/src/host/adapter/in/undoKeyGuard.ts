import { historyKeyAction, isTextEditingSurface } from "@miragon/bpmn-modeler-browser";
import type { EditorHistoryStep } from "@miragon/bpmn-modeler-shared";

const MODAL = '[aria-modal="true"], dialog[open]';

export interface UndoKeyGuardOptions {
    /** Takes the step on the diagram's own history. */
    readonly takeStep: (step: EditorHistoryStep) => void;
    /** A text surface with its own undo key handler, as the properties panel and a code editor have. */
    readonly undoesForItself?: (surface: Element) => boolean;
}

/**
 * Keeps the undo and redo chords from the host: VS Code and Theia forward a
 * keydown that reaches the frame's window to the workbench, which undoes the
 * shared document, a co-writer's change included. Every chord the page sees
 * runs one history on the page and never reaches the window: the canvas's
 * own, a surface's own, the browser's text undo in other text surfaces, and
 * otherwise the diagram's. The text undo runs through `execCommand` with the
 * default prevented, so on macOS the Edit menu's native ⌘Z never runs a
 * second time. Text surfaces are taken in the capture phase, before a label
 * editor that keeps its keys from the document hides them.
 */
export function installUndoKeyGuard({
    takeStep,
    undoesForItself = () => false,
}: UndoKeyGuardOptions): () => void {
    const runTextUndo = (event: KeyboardEvent) => {
        const step = historyKeyAction(event);
        const surface = event.target;
        if (!step || !(surface instanceof Element)) return;
        if (!isTextEditingSurface(surface) || undoesForItself(surface)) return;
        event.preventDefault();
        event.stopPropagation();
        document.execCommand?.(step);
    };
    const keepFromHost = (event: KeyboardEvent) => {
        const step = historyKeyAction(event);
        if (!step) return;
        event.stopPropagation();
        if (event.defaultPrevented || document.querySelector(MODAL)) return;
        if (event.target instanceof Element && isTextEditingSurface(event.target)) return;
        event.preventDefault();
        takeStep(step);
    };
    document.addEventListener("keydown", runTextUndo, true);
    document.addEventListener("keydown", keepFromHost);
    return () => {
        document.removeEventListener("keydown", runTextUndo, true);
        document.removeEventListener("keydown", keepFromHost);
    };
}
