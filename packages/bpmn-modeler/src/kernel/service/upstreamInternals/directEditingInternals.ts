/**
 * Typed adapter around diagram-js-direct-editing 3.6 internals: the open editor's
 * element and start text live at `directEditing._active`, its contenteditable at
 * `_textbox.content`, and neither has a public accessor. A shape change throws a
 * located error here, and the upstream-shape test pins the installed shape.
 */

interface EditedElement {
    readonly id: string;
    readonly businessObject?: { readonly id?: unknown };
}

/** The editor diagram-js-direct-editing has open. */
export interface OpenLabelEditor {
    readonly element: EditedElement;
    /** The label the editor opened with. */
    readonly startText: string;
    readonly content: HTMLElement;
}

interface DirectEditingShape {
    readonly _active?: {
        readonly element?: { readonly id?: unknown };
        readonly context?: { readonly text?: unknown };
    } | null;
    readonly _textbox?: { readonly content?: unknown };
}

function shapeChanged(expected: string): Error {
    return new Error(
        `diagram-js-direct-editing internal shape changed: expected ${expected}. ` +
            "Update the kernel's directEditingInternals.ts and its shape test.",
    );
}

/** @throws {Error} When no editor is open or the installed shape differs. */
export function readOpenLabelEditor(directEditing: unknown): OpenLabelEditor {
    const { _active: active, _textbox: textbox } = (directEditing ?? {}) as DirectEditingShape;
    const element = active?.element;
    if (typeof element?.id !== "string") {
        throw shapeChanged("`directEditing._active.element.id` to be a string");
    }
    const startText = active?.context?.text;
    if (typeof startText !== "string") {
        throw shapeChanged("`directEditing._active.context.text` to be a string");
    }
    const content = textbox?.content;
    if (!(content instanceof HTMLElement)) {
        throw shapeChanged("`directEditing._textbox.content` to be an HTMLElement");
    }
    return { element: element as EditedElement, startText, content };
}
