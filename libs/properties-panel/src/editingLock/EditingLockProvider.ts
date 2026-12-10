import {
    EDITING_LOCK_CHANGED,
    EDITING_LOCK_SERVICE,
    type EditingLockService,
} from "@miragon/bpmn-modeler-types/domain";

import { applyReadonly, type ReadonlyGroup } from "../render/applyReadonly";

interface LockPanelEventBus {
    on(event: string, listener: (event: { layout?: unknown }) => void): void;
}

interface LockPanelInjector {
    get(name: string, strict: false): unknown;
}

/** The members both renderers share, the fork's and bpmn-js-properties-panel's. */
interface LockablePanel {
    registerProvider(priority: number, provider: unknown): void;
    _container: HTMLElement;
    _layoutConfig: unknown;
    _render(element?: unknown): void;
    _destroy(): void;
}

interface Selection {
    get(): unknown[];
}

// Below the mode filter's 10, so it runs last and covers every group it kept.
const EDITING_LOCK_PRIORITY = 5;

/**
 * Makes the panel readonly while the kernel's editing lock holds, on the fork's
 * renderer and the upstream one alike. The upstream entries do not pass
 * `disabled` on to their fields, so the panel body is made inert; the fork's
 * entries are drawn disabled as well. A change of the lock remounts the panel
 * with the user's layout and selection, which also drops the text of a field
 * whose pending input the lock ended.
 */
export class EditingLockProvider {
    static $inject = ["propertiesPanel", "eventBus", "injector"];

    private readonly lock: EditingLockService | null;

    private remounted = false;

    constructor(
        private readonly propertiesPanel: LockablePanel,
        eventBus: LockPanelEventBus,
        private readonly injector: LockPanelInjector,
    ) {
        this.lock = injector.get(EDITING_LOCK_SERVICE, false) as EditingLockService | null;
        if (!this.lock) {
            return;
        }
        propertiesPanel.registerProvider(EDITING_LOCK_PRIORITY, this);
        eventBus.on("propertiesPanel.layoutChanged", (event) => {
            propertiesPanel._layoutConfig = event.layout;
        });
        eventBus.on(EDITING_LOCK_CHANGED, () => this.remount());
        // An effect still pending from a remount would read the destroyed canvas. Only then:
        // unmounting a panel that never remounted lets its effects reach a destroyed context pad.
        eventBus.on("diagram.destroy", () => {
            if (this.remounted) propertiesPanel._destroy();
        });
    }

    getGroups(_element: unknown) {
        return <G extends ReadonlyGroup>(groups: G[]): G[] =>
            this.lock?.isLocked() ? applyReadonly(groups) : groups;
    }

    private remount(): void {
        this.remounted = true;
        const selection = this.injector.get("selection", false) as Selection | null;
        const selected = selection?.get() ?? [];
        this.propertiesPanel._container.toggleAttribute("inert", Boolean(this.lock?.isLocked()));
        this.propertiesPanel._destroy();
        this.propertiesPanel._render(
            selected.length === 0 ? undefined : selected.length === 1 ? selected[0] : selected,
        );
    }
}

export const EditingLockPanelModule = {
    __init__: ["propertiesPanelEditingLock"],
    propertiesPanelEditingLock: ["type", EditingLockProvider],
};
