import { isRedo, isUndo } from "diagram-js/lib/features/keyboard/KeyboardUtil";

/**
 * The history step a keydown asks for, read as diagram-js's keyboard reads it, so the page guard
 * and the canvas agree on every layout: the command modifier with Z for undo, with ⇧Z or Y for
 * redo. An IME composition is no step.
 */
export function historyKeyAction(event: KeyboardEvent): "undo" | "redo" | undefined {
    if (event.isComposing) return undefined;
    if (isUndo(event)) return "undo";
    return isRedo(event) ? "redo" : undefined;
}
