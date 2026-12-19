import { MutableDisposable } from "@miragon/bpmn-modeler-types";

import { restoresViewAfter } from "../domain/importOutcome";
import { restoresViewboxOn, type ViewState } from "../domain/viewState";
import type { RootElementManager, SelectionManager, ViewportManager } from "../port/canvasManagers";
import type { CoreServiceAccessor } from "../port/coreServices";
import { armInitialViewportPolicy } from "./initialViewport";
import { CanvasRootElementManager } from "./rootElement";
import { ElementSelectionManager } from "./selection";
import { CanvasViewportManager } from "./viewport";

interface ClearEventBus {
    on(event: "diagram.clear", priority: number, listener: () => void): void;
    off(event: "diagram.clear", listener: () => void): void;
}

// Any priority hears the clear; above Canvas#_clear at 500, as the input capture.
const CLEAR_PRIORITY = 1500;

/**
 * Owns where the user looks on one bpmn-js instance across the load → initial
 * fit → drill-down fit → restore sequence. The drill-down fit is a feature
 * (`drilldownFit()`); without it sub-process planes do not fit on first visit.
 */
export class SurfaceView {
    readonly viewport: ViewportManager;

    readonly selection: SelectionManager;

    readonly rootElement: RootElementManager;

    private readonly initialFitObserver = new MutableDisposable();

    private shown = false;

    private disposed = false;

    constructor(private readonly getService: CoreServiceAccessor) {
        this.viewport = new CanvasViewportManager(getService);
        this.selection = new ElementSelectionManager(getService);
        this.rootElement = new CanvasRootElementManager(getService);
    }

    /** Arms the one-time initial fit for the diagram that was just imported. */
    diagramLoaded(): void {
        this.shown = true;
        this.initialFitObserver.set(
            armInitialViewportPolicy(this.getService("canvas"), this.viewport),
        );
    }

    capture(): ViewState {
        return {
            rootElementId: this.rootElement.getRootElementId(),
            viewport: this.viewport.getViewport(),
            selectedElementIds: this.selection.getSelectedElementIds(),
        };
    }

    // Restore the root first: coordinates are plane-relative, and root.set fits or
    // centres the canvas. Applying the saved viewport afterward overrides that.
    // Without its plane the canvas still shows the gone plane's viewbox, so it fits.
    apply(state: ViewState): void {
        this.rootElement.setRootElementById(state.rootElementId);
        if (restoresViewboxOn(state.rootElementId, this.rootElement.getRootElementId())) {
            this.viewport.setViewport(state.viewport);
        } else {
            this.viewport.fitViewport();
        }
        this.selection.selectElementsByIds(state.selectedElementIds);
    }

    /**
     * Runs `reimport` and puts the plane, viewbox and selection back as far as
     * they still exist. The first import has nothing to keep and fits instead.
     */
    async keepAcross<R>(reimport: () => Promise<R>): Promise<R> {
        if (!this.shown) {
            return reimport();
        }
        const snapshot = this.capture();
        const eventBus: ClearEventBus = this.getService("eventBus");
        let cleared = false;
        const noteClear = (): void => {
            cleared = true;
        };
        eventBus.on("diagram.clear", CLEAR_PRIORITY, noteClear);
        let imported = false;
        try {
            const result = await reimport();
            imported = true;
            return result;
        } finally {
            eventBus.off("diagram.clear", noteClear);
            if (!this.disposed && restoresViewAfter(imported ? "imported" : "failed", cleared)) {
                this.apply(snapshot);
            }
        }
    }

    dispose(): void {
        this.disposed = true;
        this.initialFitObserver.dispose();
    }
}
