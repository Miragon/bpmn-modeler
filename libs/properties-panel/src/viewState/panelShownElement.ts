interface PanelElement {
    readonly id?: unknown;
    readonly isImplicit?: boolean;
}

export interface ShownElementEvent {
    readonly element?: PanelElement | readonly unknown[];
}

export interface ShownElementEventBus {
    on(event: string, listener: (event: ShownElementEvent) => void): void;
}

// Several selected elements arrive as an array, which names no single element.
export function singleElementId(element: ShownElementEvent["element"]): string | undefined {
    const id = element && !Array.isArray(element) ? (element as PanelElement).id : undefined;
    return typeof id === "string" ? id : undefined;
}

/** The single element the panel shows. */
export class PanelShownElement {
    private shown: string | undefined;

    constructor(eventBus: ShownElementEventBus) {
        eventBus.on("propertiesPanel.updated", ({ element }) => {
            this.shown = singleElementId(element);
        });
        // The panel draws the first root it is given without an update, and the update
        // after the import is lost when the import ends before the panel listens.
        eventBus.on("root.added", ({ element }) => {
            if (this.shown === undefined && !(element as PanelElement | undefined)?.isImplicit) {
                this.shown = singleElementId(element);
            }
        });
    }

    get elementId(): string | undefined {
        return this.shown;
    }
}
