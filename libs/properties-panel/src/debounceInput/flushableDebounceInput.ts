import {
    createFlushableDebounceInput,
    type FlushableDebounceInput,
    type InputOrigin,
} from "@miragon/bpmn-modeler-types";

/** The delay of the `@bpmn-io/properties-panel` default this service replaces. */
export const PANEL_INPUT_DEBOUNCE_MS = 600;

interface PanelEventBus {
    on(event: string, listener: (event: PanelEvent) => void): void;
    on(event: string, priority: number, listener: (event: PanelEvent) => void): void;
}

interface PanelEvent {
    readonly element?: { readonly id?: unknown } | readonly unknown[];
    readonly entryId?: unknown;
}

// Above the pop-up service, whose answer to the request ends the event.
const OPEN_POPUP_PRIORITY = 1500;

function debounceInputFactory(eventBus: PanelEventBus): FlushableDebounceInput {
    let panelElementId: string | undefined;
    let popupEntryId: string | undefined;
    eventBus.on("propertiesPanel.updated", ({ element }) => {
        // Several selected elements arrive as an array, which names no single element.
        const id =
            element && !Array.isArray(element) ? (element as { id?: unknown }).id : undefined;
        panelElementId = typeof id === "string" ? id : undefined;
    });
    eventBus.on("propertiesPanel.openPopup", OPEN_POPUP_PRIORITY, ({ entryId }) => {
        popupEntryId = typeof entryId === "string" ? entryId : undefined;
    });
    eventBus.on("propertiesPanelPopup.close", () => {
        popupEntryId = undefined;
    });
    const describeCall = (): InputOrigin => ({
        elementId: panelElementId,
        fieldId:
            document.activeElement?.closest<HTMLElement>("[data-entry-id]")?.dataset.entryId ??
            popupEntryId,
    });
    const debounceInput = createFlushableDebounceInput(PANEL_INPUT_DEBOUNCE_MS, { describeCall });
    const cancel = debounceInput.cancel;
    return Object.assign(debounceInput, {
        cancel: () => {
            const dropped = cancel();
            if (dropped.length > 0) {
                blurWithoutCommit();
            }
            return dropped;
        },
    });
}
debounceInputFactory.$inject = ["eventBus"];

const PANEL_FIELD_CONTAINERS = ".bio-properties-panel, .bio-properties-panel-popup";

// Removing a focused field fires its blur, and the panel's blur handler commits the
// field's value directly, outside the debounce, to the element the import removes.
function blurWithoutCommit(): void {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement) || !focused.closest(PANEL_FIELD_CONTAINERS)) {
        return;
    }
    // A capture listener on the target runs before the panel's own `onBlur` there.
    const holdBack = (event: Event): void => event.stopImmediatePropagation();
    focused.addEventListener("blur", holdBack, { capture: true });
    try {
        focused.blur();
    } finally {
        focused.removeEventListener("blur", holdBack, { capture: true });
    }
}

/** Registers the service under the library's `debounceInput` name, once per modeler. */
export const FlushableDebounceInputModule = {
    // Built with the modeler, so it hears the panel's first `propertiesPanel.updated`.
    __init__: ["debounceInput"],
    debounceInput: ["factory", debounceInputFactory],
};
