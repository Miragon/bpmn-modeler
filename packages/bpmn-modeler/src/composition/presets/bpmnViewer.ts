import type { ImportXMLResult } from "bpmn-js/lib/BaseViewer";

import type { ContrastMode, ThemeMode } from "../../kernel/domain/themeMode";
import type { ViewState } from "../../kernel/domain/viewState";
import type { ViewingSurface } from "../../kernel/port/bpmnSurface";
import type {
    RootElementManager,
    SelectionManager,
    ViewportManager,
} from "../../kernel/port/canvasManagers";
import type { CoreViewerServices } from "../../viewer/port/publicApi";

// Assigned in the class's static block: a static method would put the kernel's surface type,
// which is unpublished, into the entry's declarations.
let viewerOver: (surface: ViewingSurface) => BpmnViewer;

/** Wraps the surface `createViewer` built. */
export function bpmnViewerOver(surface: ViewingSurface): BpmnViewer {
    return viewerOver(surface);
}

/**
 * An independent readonly BPMN surface with optional properties and model navigation.
 * Create it with {@link createViewer}; accessors require a live instance.
 */
export class BpmnViewer {
    static {
        viewerOver = (surface) => new BpmnViewer(surface);
    }

    private constructor(private readonly surface: ViewingSurface) {}

    /** Access the viewport manager of the live instance. */
    get viewport(): ViewportManager {
        return this.surface.viewport;
    }

    /** Access the selection manager of the live instance. */
    get selection(): SelectionManager {
        return this.surface.selection;
    }

    /** Access the root element manager of the live instance. */
    get rootElement(): RootElementManager {
        return this.surface.rootElement;
    }

    /**
     * Snapshots the drill-down plane, viewbox, and selection so they survive an
     * instance switch (View ↔ Design ↔ Implement) — capture here, `destroy()`,
     * create the next instance, `loadDiagram`, then {@link applyViewState}. See
     * {@link ViewState} for the plane/selection degradation rules.
     */
    captureViewState(): ViewState {
        return this.surface.captureViewState();
    }

    /**
     * Re-applies a {@link captureViewState} snapshot, restoring plane, viewbox,
     * and selection in the required root → viewport → selection order.
     */
    applyViewState(state: ViewState): void {
        this.surface.applyViewState(state);
    }

    loadDiagram(xml: string): Promise<ImportXMLResult> {
        return this.surface.loadDiagram(xml);
    }

    /** @see BpmnSurfaceHandle.reloadDiagram */
    reloadDiagram(xml: string): Promise<ImportXMLResult> {
        return this.surface.reloadDiagram(xml);
    }

    exportDiagram(): Promise<string> {
        return this.surface.exportDiagram();
    }

    getDiagramSvg(): Promise<string> {
        return this.surface.getDiagramSvg();
    }

    /**
     * Switches the colour theme live. Toggles `data-bpmn-theme` on this
     * instance's container (the authoritative per-instance mechanism) and
     * mirrors the choice to a legacy page-global `#theme-link` when present.
     */
    setTheme(theme: ThemeMode): void {
        this.surface.setTheme(theme);
    }

    setContrast(contrast: ContrastMode): void {
        this.surface.setContrast(contrast);
    }

    /**
     * Returns a service from the viewer's DI container. The
     * {@link CoreViewerServices} names are semver-stable; every other name is an
     * unstable escape hatch.
     */
    getService<K extends keyof CoreViewerServices>(name: K): CoreViewerServices[K];
    getService<T = unknown>(name: string): T;
    getService<T = unknown>(name: string): T {
        return this.surface.getService<T>(name);
    }

    /**
     * Tears the instance down: disposes every registered lifecycle resource (the
     * canvas-size observer, focus features, theme controller, and the underlying
     * bpmn-js viewer) in reverse order. Idempotent.
     *
     * @see BpmnViewerHandle.destroy
     */
    destroy(): void {
        this.surface.destroy();
    }
}
