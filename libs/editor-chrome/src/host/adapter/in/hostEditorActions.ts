import { isTextEditingSurface } from "@miragon/bpmn-modeler-browser";
import type { EditorHistoryStep } from "@miragon/bpmn-modeler-shared";

/** Editor actions a host may drive programmatically. */
export type HostEditorAction = EditorHistoryStep;

declare global {
    interface Window {
        /**
         * Lets a host run undo/redo when it can't deliver the keystroke to the
         * page's modeler itself. The IntelliJ JCEF host swallows Ctrl+Z / Ctrl+Y
         * at the IDE level before the canvas ever sees them, so it calls this
         * instead.
         */
        __modelerTriggerEditorAction?: (action: HostEditorAction) => void;
    }
}

export interface HostEditorActionOptions {
    /**
     * A text surface whose real Ctrl+Z the modeler undoes for itself, as dmn-js
     * does in a table cell: the action goes to the modeler, not to the browser.
     */
    readonly modelerUndoesIn?: (surface: Element) => boolean;
}

/**
 * Installs {@link Window.__modelerTriggerEditorAction}.
 *
 * Other text-editing surfaces never reach the command stack: while the caret
 * sits in a property field, a host-issued undo runs the browser's native text
 * undo instead, as a real Ctrl+Z would be owned by the focused input rather
 * than the canvas. Since the host swallowed the real keystroke, skipping
 * outright would leave the chord doing nothing at all until the field is
 * blurred. The action names double as `execCommand` ids.
 *
 * @param trigger Runs the editor action on the page's modeler.
 * @returns Removes the hook again, unless a later install has replaced it.
 */
export function installHostEditorActions(
    trigger: (action: HostEditorAction) => void,
    { modelerUndoesIn = () => false }: HostEditorActionOptions = {},
): () => void {
    const hook: NonNullable<Window["__modelerTriggerEditorAction"]> = (action) => {
        const surface = document.activeElement;
        if (surface !== null && isTextEditingSurface(surface) && !modelerUndoesIn(surface)) {
            document.execCommand?.(action);
            return;
        }
        trigger(action);
    };
    window.__modelerTriggerEditorAction = hook;
    return () => {
        if (window.__modelerTriggerEditorAction === hook) {
            delete window.__modelerTriggerEditorAction;
        }
    };
}
