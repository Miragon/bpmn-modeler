import { readRemountablePanel } from "../upstreamInternals/panelRendererInternals";
import {
    listItemsAtClear,
    listItemsOnPanelUpdate,
    type OpenListItems,
} from "./listItemsAcrossImport";
import {
    PanelShownElement,
    type ShownElementEvent,
    type ShownElementEventBus,
    singleElementId,
} from "./panelShownElement";
import { readOpenListItems, reopenListItems } from "./panelViewState";

interface ListItemsEventBus extends ShownElementEventBus {
    on(event: string, listener: (event: ShownElementEvent) => void): void;
    on(event: string, priority: number, listener: (event: ShownElementEvent) => void): void;
}

// Above Selection's reset at the clear, which makes the panel draw the root.
const CLEAR_PRIORITY = 2500;
// Above the panel's own `import.done` listener, which shows the root.
const IMPORT_DONE_PRIORITY = 1500;

function isRoot(element: ShownElementEvent["element"]): boolean {
    return !!element && !Array.isArray(element) && !(element as { parent?: unknown }).parent;
}

/**
 * Opens again, after an import, the list items the panel showed open for an element:
 * the import draws the panel anew and a list item keeps its open state in component
 * state, so it comes back collapsed with its fields hidden.
 */
export class PanelListItemsCarry {
    static $inject = ["eventBus", "propertiesPanel"];

    private readonly shown: PanelShownElement;

    private kept: OpenListItems | undefined;

    private importDone = false;

    private scheduled: { readonly items: OpenListItems; readonly timer: number } | undefined;

    constructor(eventBus: ListItemsEventBus, propertiesPanel: unknown) {
        const { container } = readRemountablePanel(propertiesPanel);
        this.shown = new PanelShownElement(eventBus);
        eventBus.on("diagram.clear", CLEAR_PRIORITY, () => this.keep(container));
        eventBus.on("import.done", IMPORT_DONE_PRIORITY, () => {
            this.importDone = true;
        });
        eventBus.on("propertiesPanel.updated", ({ element }) =>
            this.panelShows(element, container),
        );
        eventBus.on("diagram.destroy", () => {
            this.unschedule();
            this.kept = undefined;
        });
    }

    private keep(container: HTMLElement): void {
        const notYetReopened = this.scheduled?.items;
        this.unschedule();
        this.importDone = false;
        this.kept = listItemsAtClear(
            this.shown.elementId,
            readOpenListItems(container),
            notYetReopened,
        );
    }

    private panelShows(element: ShownElementEvent["element"], container: HTMLElement): void {
        if (!this.kept) {
            return;
        }
        const items = this.kept;
        const step = listItemsOnPanelUpdate(items, {
            elementId: singleElementId(element),
            isRoot: isRoot(element),
            importDone: this.importDone,
        });
        if (step.kind === "wait") {
            return;
        }
        this.kept = undefined;
        if (step.kind === "reopen") {
            // The panel draws the update in a microtask after this event.
            const timer = window.setTimeout(() => {
                this.scheduled = undefined;
                reopenListItems(container, step.entryIds);
            }, 0);
            this.scheduled = { items, timer };
        }
    }

    private unschedule(): void {
        if (this.scheduled) {
            window.clearTimeout(this.scheduled.timer);
            this.scheduled = undefined;
        }
    }
}

export const PanelListItemsCarryModule = {
    __init__: ["propertiesPanelListItemsCarry"],
    propertiesPanelListItemsCarry: ["type", PanelListItemsCarry],
};
