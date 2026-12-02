import { MutableDisposable } from "@miragon/bpmn-modeler-types";

import type { ViewState } from "../domain/viewState";
import type { RootElementManager, SelectionManager, ViewportManager } from "../port/canvasManagers";
import type { CoreServiceAccessor } from "../port/coreServices";
import { armInitialViewportPolicy } from "./initialViewport";
import { CanvasRootElementManager } from "./rootElement";
import { ElementSelectionManager } from "./selection";
import { CanvasViewportManager } from "./viewport";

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
    apply(state: ViewState): void {
        this.rootElement.setRootElementById(state.rootElementId);
        this.viewport.setViewport(state.viewport);
        this.selection.selectElementsByIds(state.selectedElementIds);
    }

    /**
     * Runs `reimport` and puts the plane, viewbox and selection back as far as
     * they still exist. The first import has nothing to keep and fits instead.
     */
    async keepAcross<R>(reimport: () => Promise<R>): Promise<R> {
        const snapshot = this.shown ? this.capture() : undefined;
        try {
            return await reimport();
        } finally {
            // A failed import may already have reset the canvas to the top-level plane.
            if (snapshot && !this.disposed) {
                this.apply(snapshot);
            }
        }
    }

    dispose(): void {
        this.disposed = true;
        this.initialFitObserver.dispose();
    }
}
