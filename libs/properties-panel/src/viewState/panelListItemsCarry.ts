import { singleElementId } from "../debounceInput/panelInputDescription";
import { readRemountablePanel } from "../upstreamInternals/panelRendererInternals";
import { listItemsOnPanelUpdate, type OpenListItems } from "./listItemsAcrossImport";
import { readOpenListItems, reopenListItems } from "./panelViewState";

interface ListItemsEventBus {
    on(event: string, priority: number, listener: (event: PanelEvent) => void): void;
}

interface PanelElement {
    readonly parent?: unknown;
    readonly isImplicit?: boolean;
}

interface PanelEvent {
    readonly element?: PanelElement | readonly unknown[];
}

// Above Selection's reset at the clear, which makes the panel draw the root.
const CLEAR_PRIORITY = 2500;
// Above the panel's own `import.done` listener, which shows the root.
const IMPORT_DONE_PRIORITY = 1500;
const DEFAULT_PRIORITY = 1000;

function isRoot(element: PanelEvent["element"]): boolean {
    return !!element && !Array.isArray(element) && !(element as PanelElement).parent;
}

/**
 * Opens again, after an import, the list items the panel showed open for an element:
 * the import draws the panel anew and a list item keeps its open state in component
 * state, so it comes back collapsed with its fields hidden.
 */
export class PanelListItemsCarry {
    static $inject = ["eventBus", "propertiesPanel"];

    private shownElementId: string | undefined;

    private kept: OpenListItems | undefined;

    private importDone = false;

    private scheduled: { readonly items: OpenListItems; readonly timer: number } | undefined;

    constructor(eventBus: ListItemsEventBus, propertiesPanel: unknown) {
        const { container } = readRemountablePanel(propertiesPanel);
        eventBus.on("diagram.clear", CLEAR_PRIORITY, () => this.keep(container));
        eventBus.on("import.done", IMPORT_DONE_PRIORITY, () => {
            this.importDone = true;
        });
        eventBus.on("propertiesPanel.updated", DEFAULT_PRIORITY, ({ element }) => {
            this.shownElementId = singleElementId(element);
            this.panelShows(element, container);
        });
        // The panel draws the first root it is given without an update.
        eventBus.on("root.added", DEFAULT_PRIORITY, ({ element }) => {
            if (this.shownElementId === undefined && !(element as PanelElement)?.isImplicit) {
                this.shownElementId = singleElementId(element);
            }
        });
        eventBus.on("diagram.destroy", DEFAULT_PRIORITY, () => {
            this.unschedule();
            this.kept = undefined;
        });
    }

    private keep(container: HTMLElement): void {
        const elementId = this.shownElementId;
        const scheduled = this.scheduled?.items;
        this.unschedule();
        this.importDone = false;
        if (elementId === undefined) {
            this.kept = undefined;
            return;
        }
        // A reopen the clear came before still counts.
        const notYetReopened = scheduled?.elementId === elementId ? scheduled.entryIds : [];
        const entryIds = [...new Set([...readOpenListItems(container), ...notYetReopened])];
        this.kept = entryIds.length > 0 ? { elementId, entryIds } : undefined;
    }

    private panelShows(element: PanelEvent["element"], container: HTMLElement): void {
        if (!this.kept || !this.importDone) {
            return;
        }
        const items = this.kept;
        const step = listItemsOnPanelUpdate(items, {
            elementId: singleElementId(element),
            isRoot: isRoot(element),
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

/** Starts with the panel, upstream's or the fork's. */
export const PanelListItemsCarryModule = {
    __init__: ["propertiesPanelListItemsCarry"],
    propertiesPanelListItemsCarry: ["type", PanelListItemsCarry],
};
