import type { InputOrigin } from "@miragon/bpmn-modeler-types";

import { panelEditableOf, type PanelEditable, readFieldText } from "./panelFieldText";

// Every way a user changes a field starts with one of these; CodeMirror handles
// Backspace, Enter and paste itself, so `beforeinput` alone misses them.
const BEFORE_INPUT_EVENTS = [
    "focusin",
    "keydown",
    "beforeinput",
    "paste",
    "cut",
    "drop",
    "compositionstart",
] as const;

function hasLocalError(editable: PanelEditable): boolean {
    return editable.closest("[data-entry-id]")?.classList.contains("has-error") ?? false;
}

/**
 * Remembers each panel field's text before the user's latest key, so input can name
 * the text it started from: with nothing waiting a field shows the document's value.
 */
export class PanelFieldStartTexts {
    private readonly textBefore = new WeakMap<PanelEditable, string>();

    private readonly runStart = new WeakMap<PanelEditable, string>();

    private readonly record = (event: Event): void => {
        const editable = panelEditableOf(event.target);
        const text = editable && readFieldText(editable);
        if (editable && text !== undefined) {
            this.textBefore.set(editable, text);
        }
    };

    constructor() {
        for (const type of BEFORE_INPUT_EVENTS) {
            document.addEventListener(type, this.record, true);
        }
    }

    /**
     * The text `editable` showed before the first of its entry's waiting calls, which
     * `waiting` describes. A field with a validation error shows a value the panel never
     * applied, so the start of its earlier run stands.
     */
    startOfRun(
        editable: PanelEditable | undefined,
        waiting: InputOrigin | undefined,
    ): string | undefined {
        if (waiting || !editable) {
            return waiting?.startText;
        }
        const start = hasLocalError(editable)
            ? (this.runStart.get(editable) ?? this.textBefore.get(editable))
            : this.textBefore.get(editable);
        if (start !== undefined) {
            this.runStart.set(editable, start);
        }
        return start;
    }

    dispose(): void {
        for (const type of BEFORE_INPUT_EVENTS) {
            document.removeEventListener(type, this.record, true);
        }
    }
}
