import { historyKeyAction, isTextEditingSurface } from "@miragon/bpmn-modeler-browser";

export interface TextUndoKeyGuardOptions {
    /** A text surface with its own undo key handler, as the properties panel and a code editor have. */
    readonly undoesForItself?: (surface: Element) => boolean;
}

/**
 * Gives a text field its own undo and redo and keeps the chord from the host:
 * VS Code's and Theia's webview prevents the default of the undo keys and
 * forwards a keydown that reaches the frame's window to the workbench, which
 * sees the frame, not the field, and undoes the active editor. The text undo
 * runs through `execCommand` with the default prevented, so on macOS the Edit
 * menu's native ⌘Z never runs a second time. Taken in the capture phase,
 * before a label editor that keeps its keys from the document hides them.
 */
export function installTextUndoKeyGuard({
    undoesForItself = () => false,
}: TextUndoKeyGuardOptions = {}): () => void {
    const runTextUndo = (event: KeyboardEvent) => {
        const step = historyKeyAction(event);
        const surface = event.target;
        if (!step || !(surface instanceof Element)) return;
        if (!isTextEditingSurface(surface) || undoesForItself(surface)) return;
        event.preventDefault();
        event.stopPropagation();
        document.execCommand?.(step);
    };
    document.addEventListener("keydown", runTextUndo, true);
    return () => document.removeEventListener("keydown", runTextUndo, true);
}
