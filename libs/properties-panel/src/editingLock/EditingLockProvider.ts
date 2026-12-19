import {
    EDITING_LOCK_CHANGED,
    EDITING_LOCK_SERVICE,
    type EditingLockService,
} from "@miragon/bpmn-modeler-types/domain";

import { applyReadonly, type ReadonlyGroup } from "../render/applyReadonly";
import {
    readRemountablePanel,
    type RemountablePanel,
} from "../upstreamInternals/panelRendererInternals";
import { type InertableGroup, makeEntriesInert, makeHeaderActionsInert } from "./inertWhileLocked";
import { PanelViewMemory } from "./panelViewMemory";
import { restorePanelViewState } from "../viewState/panelViewState";

/** The DI value a panel sets whose entries do not pass `disabled` on to their fields. */
export const PANEL_ENTRIES_IGNORE_DISABLED = "propertiesPanelEntriesIgnoreDisabled";

interface LockPanelEventBus {
    on(event: string, listener: (event: { layout?: unknown }) => void): void;
    on(event: string, priority: number, listener: (event: { error?: unknown }) => void): void;
}

interface LockPanelInjector {
    get(name: string, strict: false): unknown;
}

interface ProviderRegistry {
    registerProvider(priority: number, provider: unknown): void;
}

interface SelectedElement {
    readonly labelTarget?: unknown;
}

interface Selection {
    get(): SelectedElement[];
}

// Below the mode filter's 10, so it runs last and covers every group it kept.
const EDITING_LOCK_PRIORITY = 5;

/**
 * Makes the panel readonly while the kernel's editing lock holds. Its entries
 * are drawn disabled and its group header actions inert, all but the section
 * toggles; on a panel whose entries ignore `disabled` (the C7 and C8 modelers'
 * upstream one) each entry is inert as well. A change of the lock remounts the
 * panel with the user's layout, selection, open list items and focus, which also
 * drops the text of a field whose pending input the lock ended.
 */
export class EditingLockProvider {
    static $inject = ["propertiesPanel", "eventBus", "injector"];

    private readonly lock: EditingLockService | null;

    private readonly entriesIgnoreDisabled: boolean;

    private remounted = false;

    constructor(
        propertiesPanel: ProviderRegistry,
        eventBus: LockPanelEventBus,
        private readonly injector: LockPanelInjector,
    ) {
        this.lock = injector.get(EDITING_LOCK_SERVICE, false) as EditingLockService | null;
        this.entriesIgnoreDisabled = injector.get(PANEL_ENTRIES_IGNORE_DISABLED, false) === true;
        if (!this.lock) {
            return;
        }
        propertiesPanel.registerProvider(EDITING_LOCK_PRIORITY, this);
        const panel = readRemountablePanel(propertiesPanel);
        eventBus.on("propertiesPanel.layoutChanged", (event) => panel.keepLayout(event.layout));
        const views = new PanelViewMemory(eventBus, panel.container);
        eventBus.on(EDITING_LOCK_CHANGED, () => this.remount(panel, views));
        // An effect still pending from a remount would read the destroyed canvas. Only then:
        // unmounting a panel that never remounted lets its effects reach a destroyed context pad.
        eventBus.on("diagram.destroy", () => {
            if (this.remounted) panel.unmount();
        });
    }

    getGroups(_element: unknown) {
        return <G extends ReadonlyGroup & InertableGroup>(groups: G[]): G[] => {
            if (!this.lock?.isLocked()) {
                return groups;
            }
            makeHeaderActionsInert(applyReadonly(groups));
            return this.entriesIgnoreDisabled ? makeEntriesInert(groups) : groups;
        };
    }

    private remount(panel: RemountablePanel, views: PanelViewMemory): void {
        this.remounted = true;
        const selection = this.injector.get("selection", false) as Selection | null;
        // The renderer draws a label's element, as its own selection update does.
        const selected = (selection?.get() ?? []).map((element) => element.labelTarget ?? element);
        const view = views.takeViewBeforeLockChange();
        try {
            panel.remount(
                selected.length === 0 ? undefined : selected.length === 1 ? selected[0] : selected,
            );
            restorePanelViewState(panel.container, view);
        } catch (error) {
            // Thrown on, it would stop the lock's banner and palette listeners after this one.
            console.error("Unable to draw the properties panel for the editing lock", error);
        }
    }
}

export const EditingLockPanelModule = {
    __init__: ["propertiesPanelEditingLock"],
    propertiesPanelEditingLock: ["type", EditingLockProvider],
};
