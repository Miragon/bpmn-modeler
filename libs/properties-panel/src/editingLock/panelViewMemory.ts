import { EDITING_LOCK_CHANGED } from "@miragon/bpmn-modeler-types/domain";

import {
    droppedViewAfter,
    type PanelViewState,
    readPanelViewState,
} from "../viewState/panelViewState";

interface ViewEventBus {
    on(event: string, listener: () => void): void;
    on(event: string, priority: number, listener: (event: { error?: unknown }) => void): void;
}

// Above the kernel's 10000 that ends the held panel input, which blurs the focused
// control, and the renderer's 1000 that draws the root after a failed import.
const VIEW_CAPTURE_PRIORITY = 20000;

/**
 * Keeps the view a lock change's remount should bring back. A failed import
 * draws the root in place of the selection before the lock it causes, so the
 * view from before that import wins over the one the lock change finds.
 */
export class PanelViewMemory {
    private beforeFailedImport: PanelViewState | undefined;

    private beforeLockChange: PanelViewState | undefined;

    constructor(
        eventBus: ViewEventBus,
        private readonly container: HTMLElement,
    ) {
        eventBus.on("import.done", VIEW_CAPTURE_PRIORITY, ({ error }) => {
            this.beforeFailedImport = error ? readPanelViewState(container) : undefined;
        });
        eventBus.on("selection.changed", () => {
            this.beforeFailedImport = undefined;
        });
        eventBus.on(EDITING_LOCK_CHANGED, VIEW_CAPTURE_PRIORITY, () => {
            const now = readPanelViewState(container);
            this.beforeLockChange = this.beforeFailedImport
                ? droppedViewAfter(this.beforeFailedImport, now, container)
                : now;
            this.beforeFailedImport = undefined;
        });
    }

    /** The view to restore once the lock change's remount drew the panel. */
    takeViewBeforeLockChange(): PanelViewState {
        const view = this.beforeLockChange ?? readPanelViewState(this.container);
        this.beforeLockChange = undefined;
        return view;
    }
}
