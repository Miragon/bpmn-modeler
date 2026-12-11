import { isRedo, isUndo } from "diagram-js/lib/features/keyboard/KeyboardUtil";

/**
 * The history step a keydown asks for, read on every layout as diagram-js's keyboard reads it, but
 * only for the chords VS Code binds to undo and redo: the command modifier with Z for undo, with ⇧Z
 * or Y for redo. ⇧Y, which diagram-js also reads as redo, is VS Code's Debug Console. An IME
 * composition is no step.
 */
export function historyKeyAction(event: KeyboardEvent): "undo" | "redo" | undefined {
    if (event.isComposing) return undefined;
    if (isUndo(event)) return "undo";
    if (!isRedo(event)) return undefined;
    return event.shiftKey && isLogicalY(event) ? undefined : "redo";
}

// The logical key on a Latin layout, the physical one on any other, as the host's keybindings read it.
function isLogicalY(event: KeyboardEvent): boolean {
    if (/^[a-z]$/i.test(event.key)) return event.key.toLowerCase() === "y";
    return event.code === "KeyY";
}
