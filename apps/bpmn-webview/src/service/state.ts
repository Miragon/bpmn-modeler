import type { WebviewStateHost, WebviewStateStore } from "@miragon/bpmn-modeler-editor-chrome";
import { isUsableViewbox, type SurfaceMode } from "@miragon/bpmn-modeler-types";
import type { PanelUiStateKeeper } from "../port/panelUiStateKeeper";
import type { WebviewState } from "../port/webviewState";
import type { BpmnModelerHandle } from "@miragon/bpmn-modeler";

/**
 * The structural subset of a surface handle {@link WebviewStateManager} drives:
 * the viewport, selection and plane accessors. Every surface (modeler, designer,
 * viewer) satisfies it, so the manager binds to any of them without knowing
 * which is live.
 */
type StatefulSurface = Pick<BpmnModelerHandle, "viewport" | "selection" | "rootElement">;

/**
 * Reads this editor's persisted surface mode without a full
 * {@link WebviewStateManager}. Returns `undefined` when no mode is saved yet
 * (first-ever open), so the caller falls back to the host default; read before
 * surface construction.
 */
export function readSavedMode(host: WebviewStateHost<WebviewState>): SurfaceMode | undefined {
    return host.getState()?.mode;
}

/**
 * Lifecycle phases (call in order):
 * 1. {@link restoreViewport}       — after importXML (canvas must exist)
 * 2. {@link restoreSelection}      — after element templates + settings applied
 * 3. {@link restorePanelUiState}   — after properties panel is rendered
 * 4. {@link startPersisting}       — subscribes to change events
 *
 * A mid-session re-import (undo/redo, XML push, language switch) keeps the
 * drill-down plane, viewbox and selection through the surface's `reloadDiagram`.
 */
export class WebviewStateManager {
    constructor(
        private readonly stateStore: WebviewStateStore<WebviewState>,
        // Any of the three surfaces (modeler / designer / viewer) — bound
        // structurally so the manager rebinds on every mode switch.
        private readonly modeler: StatefulSurface,
        private readonly panelUiState: PanelUiStateKeeper,
    ) {}

    /**
     * Persists this editor's surface mode so a later page rebuild (a reload, a
     * tab moved in the desktop app) reopens in the same mode. The single writer is the session's mode controller.
     */
    persistMode(mode: SurfaceMode): void {
        this.stateStore.merge({ mode });
    }

    /**
     * Must be called after importXML — the canvas does not exist before that.
     *
     * A saved viewbox only exists after a page rebuild in an open tab (VS Code
     * retains `getState()`); a fresh open/reopen starts with empty state and keeps the
     * fit the surface armed on import. A restore while the host has not laid
     * the canvas out yet is held by the surface and applied once it has a size.
     */
    restoreViewport(): void {
        const saved = this.stateStore.read();

        // Restore the drill-down plane before the viewbox — viewbox
        // coordinates are plane-relative, and applying them against the
        // wrong root would pan to a nonsensical position. If the
        // sub-process no longer exists (removed by an undo before the
        // tab was revisited), setRootElementById returns false and the
        // canvas stays on the top-level process root.
        if (saved?.rootElementId) {
            this.modeler.rootElement.setRootElementById(saved.rootElementId);
        }

        if (saved?.viewport) {
            this.modeler.viewport.setViewport(saved.viewport);
        }
    }

    /**
     * Must be called after element templates and settings have been applied
     * so their side-effects do not clear the restored selection.
     */
    restoreSelection(): void {
        const saved = this.stateStore.read();
        if (saved?.selectedElementIds && saved.selectedElementIds.length > 0) {
            this.modeler.selection.selectElementsByIds(saved.selectedElementIds);
        }
    }

    /** Must be called after the resizer has made the panel visible. */
    restorePanelUiState(): void {
        this.panelUiState.restoreGroupsAndScroll();
    }

    /**
     * Writes the current viewport to persisted state immediately, bypassing the
     * 100 ms debounce in {@link ViewportManager.onViewportChanged}. Called on
     * `visibilitychange → hidden` so a tab switch right after a gesture does
     * not lose the last position.
     */
    flushViewport(): void {
        const viewport = this.modeler.viewport.getViewport();
        if (isUsableViewbox(viewport)) {
            // Persist the drill-down plane alongside the viewbox — a viewbox
            // captured inside a sub-process plane is meaningless against the
            // top-level plane on restore. `getRootElementId` already returns
            // `undefined` for the implicit root, so implicit ids are never saved.
            this.stateStore.merge({
                viewport,
                rootElementId: this.modeler.rootElement.getRootElementId(),
            });
        }
    }

    startPersisting(): void {
        this.modeler.rootElement.onRootChanged((rootElementId) => {
            this.stateStore.merge({ rootElementId });
        });

        this.modeler.viewport.onViewportChanged((viewport) => {
            this.stateStore.merge({ viewport });
        });

        this.modeler.selection.onSelectionChanged((selectedElementIds) => {
            this.stateStore.merge({ selectedElementIds });
        });

        this.panelUiState.startPersisting();
    }
}
