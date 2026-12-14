import type {
    FocusedInputField,
    InputFieldReading,
    InputFieldRestore,
    InputFieldTarget,
    InputFieldWrite,
} from "@miragon/bpmn-modeler-types";

import { singleElementId } from "../viewState/panelShownElement";
import { openListItemsAround } from "../viewState/panelViewState";
import type { PanelFocusHold } from "./panelFocusHold";
import {
    isFieldReady,
    isFieldWritable,
    panelEditableOf,
    type PanelEditable,
    readFieldSelection,
    readFieldText,
    writeFieldText,
} from "./panelFieldText";
import type { PanelEventBus, PanelInputOrigins } from "./panelInputDescription";

/** How often a pop-up is looked for after its button was pressed. */
export const POPUP_POLL_MS = 16;
/** About a second in a visible page; a hidden page's throttled timers stretch it, not cut it short. */
export const POPUP_POLL_TICKS = 60;

const NOT_DRAWN: InputFieldReading = { kind: "waiting" };

function entryOf(fieldId: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(
        `.bio-properties-panel [data-entry-id="${CSS.escape(fieldId)}"]`,
    );
}

// The pop-up editor carries the entry id as its name: a text area, or a CodeMirror container.
function popupEditableOf(fieldId: string): PanelEditable | undefined {
    const named = document.querySelector(
        `.bio-properties-panel-popup [name="${CSS.escape(fieldId)}"]`,
    );
    if (named instanceof HTMLTextAreaElement || named instanceof HTMLInputElement) {
        return named;
    }
    const content = named?.querySelector<HTMLElement>(".cm-content");
    return content && isFieldReady(content) ? content : undefined;
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Reads and writes the field a re-import drew again. Right after an import the
 * panel still shows the fields of the element it drew before, with the same entry
 * ids, and it redraws only after its update event; so a field counts as drawn once
 * the panel announced the element after the last cancel and a task has passed since.
 */
export class PanelFieldRestore implements InputFieldRestore {
    private announcedSinceCancel = new Set<string>();

    private unsettledUpdates = 0;

    private cancelledEditable: PanelEditable | undefined;

    constructor(
        eventBus: PanelEventBus,
        private readonly origins: PanelInputOrigins,
        private readonly hold: PanelFocusHold,
    ) {
        eventBus.on("propertiesPanel.updated", ({ element }) => {
            const id = singleElementId(element);
            if (id !== undefined) {
                this.announcedSinceCancel.add(id);
            }
            // The panel renders the update after the event, in a microtask.
            this.unsettledUpdates++;
            setTimeout(() => this.unsettledUpdates--, 0);
        });
    }

    focusedField(): FocusedInputField | undefined {
        const focused = document.activeElement;
        const editable = panelEditableOf(focused);
        const fieldId = this.origins.entryOf(focused);
        const text = editable && readFieldText(editable);
        if (!editable || fieldId === undefined || text === undefined) {
            return undefined;
        }
        return {
            elementId: this.origins.panelElementId,
            fieldId,
            text,
            selection: readFieldSelection(editable),
            inPopup: !!editable.closest(".bio-properties-panel-popup"),
        };
    }

    /** Called by the cancel, before it takes the focus out of the field. */
    cancelled(): void {
        this.announcedSinceCancel = new Set();
        this.cancelledEditable = panelEditableOf(document.activeElement) ?? this.cancelledEditable;
    }

    readField(target: InputFieldTarget): InputFieldReading {
        if (this.hold.userHasMoved) {
            return { kind: "moved" };
        }
        const shown =
            this.announcedSinceCancel.has(target.elementId) &&
            this.origins.panelElementId === target.elementId &&
            this.unsettledUpdates === 0;
        const entry = shown ? entryOf(target.fieldId) : undefined;
        if (!shown) {
            return NOT_DRAWN;
        }
        if (!entry) {
            return { kind: "absent" };
        }
        const editable = this.inlineEditable(entry, target.fieldId);
        // A hidden field cannot take the focus back; the panel shows it a microtask after the open.
        if (!editable || openListItemsAround(editable)) {
            return NOT_DRAWN;
        }
        const text = readFieldText(editable);
        return isFieldWritable(editable) && text !== undefined
            ? { kind: "found", text }
            : { kind: "absent" };
    }

    async openPopup(
        target: InputFieldTarget,
        signal: { readonly aborted: boolean },
    ): Promise<boolean> {
        const button = entryOf(target.fieldId)?.querySelector<HTMLElement>(
            ".bio-properties-panel-open-feel-popup",
        );
        if (!button || this.hold.userHasMoved) {
            return false;
        }
        // The pop-up takes the focus once it drew its editor.
        this.hold.expectHandOver();
        button.click();
        for (let tick = 0; tick < POPUP_POLL_TICKS && !signal.aborted; tick++) {
            if (popupEditableOf(target.fieldId)) {
                return true;
            }
            await delay(POPUP_POLL_MS);
        }
        return !signal.aborted && popupEditableOf(target.fieldId) !== undefined;
    }

    writeField(target: InputFieldTarget, write: InputFieldWrite): boolean {
        const entry = entryOf(target.fieldId);
        const editable = write.inPopup
            ? popupEditableOf(target.fieldId)
            : entry && this.inlineEditable(entry, target.fieldId);
        if (this.hold.userHasMoved || !editable || !isFieldWritable(editable)) {
            return false;
        }
        const caught = this.hold.handOver(() => editable.focus({ preventScroll: true }));
        const shown = write.text ?? readFieldText(editable) ?? "";
        const { start, end } = write.selection;
        const text = caught ? shown.slice(0, start) + caught + shown.slice(end) : write.text;
        const caret = start + caught.length;
        writeFieldText(editable, text, caught ? { start: caret, end: caret } : write.selection);
        return true;
    }

    private inlineEditable(entry: HTMLElement, fieldId: string): PanelEditable | undefined {
        const editable = entry.querySelector<HTMLElement>(
            `#${CSS.escape(`bio-properties-panel-${fieldId}`)}`,
        );
        return editable && editable !== this.cancelledEditable && isFieldReady(editable)
            ? editable
            : undefined;
    }
}
