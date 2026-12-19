import type { InputOrigin } from "@miragon/bpmn-modeler-types";

import { PanelShownElement, type ShownElementEvent } from "../viewState/panelShownElement";
import type { PanelFieldStartTexts } from "./panelFieldStartText";
import { panelEditableOf } from "./panelFieldText";

export interface PanelEventBus {
    on(event: string, listener: (event: PanelEvent) => void): void;
}

interface PanelEvent extends ShownElementEvent {
    readonly config?: { readonly entryId?: unknown };
}

/**
 * Follows the panel's element and open pop-up, so each debounced call can name
 * the element and the entry it was typed into, and the text the entry started from.
 */
export class PanelInputOrigins {
    private readonly shown: PanelShownElement;

    private popupEntryId: string | undefined;

    constructor(
        eventBus: PanelEventBus,
        private readonly startTexts: PanelFieldStartTexts,
    ) {
        this.shown = new PanelShownElement(eventBus);
        // Fires after the pop-up service closed the pop-up an open request replaces.
        eventBus.on("propertiesPanelPopup.open", ({ config }) => {
            this.popupEntryId = typeof config?.entryId === "string" ? config.entryId : undefined;
        });
        eventBus.on("propertiesPanelPopup.close", () => {
            this.popupEntryId = undefined;
        });
    }

    /** The single element the panel shows. */
    get panelElementId(): string | undefined {
        return this.shown.elementId;
    }

    /** The entry `focused` belongs to: its own, or the open pop-up's. */
    entryOf(focused: Element | null): string | undefined {
        return (
            focused?.closest<HTMLElement>("[data-entry-id]")?.dataset.entryId ?? this.popupEntryId
        );
    }

    /** @param waiting The origin of the entry's earlier call that still waits. */
    describe(waiting: InputOrigin | undefined): InputOrigin {
        const focused = document.activeElement;
        return {
            elementId: this.shown.elementId,
            fieldId: this.entryOf(focused),
            startText: this.startTexts.startOfRun(panelEditableOf(focused), waiting),
        };
    }
}

/**
 * The value a panel entry's debounced call carries, as text. Text entries pass
 * the value; number and simple entries pass the field itself.
 */
export function panelInputText([value]: readonly unknown[]): string | undefined {
    if (typeof value === "string") {
        return value;
    }
    if (typeof value === "number") {
        return String(value);
    }
    if (
        value instanceof HTMLInputElement ||
        value instanceof HTMLTextAreaElement ||
        value instanceof HTMLSelectElement
    ) {
        return value.value;
    }
    return undefined;
}
