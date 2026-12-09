import type { InputOrigin } from "@miragon/bpmn-modeler-types";

interface PanelEventBus {
    on(event: string, listener: (event: PanelEvent) => void): void;
}

interface PanelElement {
    readonly id?: unknown;
    readonly isImplicit?: boolean;
}

interface PanelEvent {
    readonly element?: PanelElement | readonly unknown[];
    readonly config?: { readonly entryId?: unknown };
}

// Several selected elements arrive as an array, which names no single element.
function singleElementId(element: PanelEvent["element"]): string | undefined {
    const id = element && !Array.isArray(element) ? (element as PanelElement).id : undefined;
    return typeof id === "string" ? id : undefined;
}

/**
 * Follows the panel's element and open pop-up, so each debounced call can name
 * the element and the entry it was typed into.
 */
export function trackPanelInputOrigin(eventBus: PanelEventBus): () => InputOrigin {
    let panelElementId: string | undefined;
    let popupEntryId: string | undefined;
    eventBus.on("propertiesPanel.updated", ({ element }) => {
        panelElementId = singleElementId(element);
    });
    // The panel draws the first root it is given without an update, and the update
    // after the import is lost when the import ends before the panel listens.
    eventBus.on("root.added", ({ element }) => {
        if (panelElementId === undefined && !(element as PanelElement | undefined)?.isImplicit) {
            panelElementId = singleElementId(element);
        }
    });
    // Fires after the pop-up service closed the pop-up an open request replaces.
    eventBus.on("propertiesPanelPopup.open", ({ config }) => {
        popupEntryId = typeof config?.entryId === "string" ? config.entryId : undefined;
    });
    eventBus.on("propertiesPanelPopup.close", () => {
        popupEntryId = undefined;
    });
    return () => ({
        elementId: panelElementId,
        fieldId:
            document.activeElement?.closest<HTMLElement>("[data-entry-id]")?.dataset.entryId ??
            popupEntryId,
    });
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
