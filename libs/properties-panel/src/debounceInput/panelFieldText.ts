import { EditorView } from "@codemirror/view";
import type { InputFieldSelection } from "@miragon/bpmn-modeler-types";

export const PANEL_FIELD_CONTAINERS = ".bio-properties-panel, .bio-properties-panel-popup";

/** A field the panel or its pop-up draws: a text input, a text area or a CodeMirror editor's content. */
export type PanelEditable = HTMLInputElement | HTMLTextAreaElement | HTMLElement;

// A checkbox's or radio's value is fixed, not typed.
const TYPED_INPUT_TYPES = new Set(["text", "search", "url", "tel", "email", "password", "number"]);

function takesTypedText(editable: PanelEditable): boolean {
    return !(editable instanceof HTMLInputElement) || TYPED_INPUT_TYPES.has(editable.type);
}

/** The panel or pop-up field `node` is or sits in; none for a field that takes no typed text. */
export function panelEditableOf(node: EventTarget | null): PanelEditable | undefined {
    if (!(node instanceof HTMLElement) || !node.closest(PANEL_FIELD_CONTAINERS)) {
        return undefined;
    }
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
        return takesTypedText(node) ? node : undefined;
    }
    return node.closest<HTMLElement>(".cm-content") ?? undefined;
}

function isTextControl(
    editable: PanelEditable,
): editable is HTMLInputElement | HTMLTextAreaElement {
    return editable instanceof HTMLInputElement || editable instanceof HTMLTextAreaElement;
}

// CodeMirror builds its view in an effect after the panel drew the entry.
function codeMirrorOf(editable: PanelEditable): EditorView | null {
    return EditorView.findFromDOM(editable);
}

/** Whether the field is drawn far enough to read and write it. */
export function isFieldReady(editable: PanelEditable): boolean {
    return editable.isConnected && (isTextControl(editable) || codeMirrorOf(editable) !== null);
}

/** Whether the field takes input. */
export function isFieldWritable(editable: PanelEditable): boolean {
    if (isTextControl(editable)) {
        return takesTypedText(editable) && !editable.disabled && !editable.readOnly;
    }
    const view = codeMirrorOf(editable);
    return (
        view !== null && !view.state.readOnly && editable.getAttribute("contenteditable") === "true"
    );
}

/** The field's text as the editor shows it; a FEEL field's without its leading `=`. */
export function readFieldText(editable: PanelEditable): string | undefined {
    if (isTextControl(editable)) {
        return editable.value;
    }
    return codeMirrorOf(editable)?.state.doc.toString();
}

export function readFieldSelection(editable: PanelEditable): InputFieldSelection {
    if (isTextControl(editable)) {
        const end = editable.value.length;
        // Some input types (number) have no selection.
        return { start: editable.selectionStart ?? end, end: editable.selectionEnd ?? end };
    }
    const range = codeMirrorOf(editable)?.state.selection.main;
    return { start: range?.from ?? 0, end: range?.to ?? 0 };
}

/**
 * Focuses the field, then writes `text` as an input event would and sets the
 * selection. The panel hears the write as typed input and debounces it.
 */
export function writeFieldText(
    editable: PanelEditable,
    text: string | undefined,
    selection: InputFieldSelection,
): void {
    if (isTextControl(editable)) {
        editable.focus({ preventScroll: true });
        if (text !== undefined) {
            editable.value = text;
            editable.dispatchEvent(new Event("input", { bubbles: true }));
        }
        // A number or email input has no selection, and setting one throws.
        if (editable.selectionStart !== null) {
            editable.setSelectionRange(selection.start, selection.end);
        }
        return;
    }
    const view = codeMirrorOf(editable);
    if (!view) {
        return;
    }
    view.focus();
    view.dispatch({
        changes:
            text === undefined ? undefined : { from: 0, to: view.state.doc.length, insert: text },
        selection: { anchor: selection.start, head: selection.end },
    });
}
