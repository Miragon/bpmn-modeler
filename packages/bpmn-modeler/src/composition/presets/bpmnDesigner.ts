import type { ImportXMLResult } from "bpmn-js/lib/BaseViewer";
import { cleanupWithoutLayout, formatWithoutLayout } from "@miragon/bpmn-modeler-layout";
import type { LayoutOutcome } from "@miragon/bpmn-modeler-layout";
import { DisposableStore } from "@miragon/bpmn-modeler-types";
import type {
    BpmnlintConfig,
    CleanupOutcome,
    ElementIdProposals,
    LintResults,
} from "@miragon/bpmn-modeler-types";

import { appendMenuOf } from "../../appendMenu/service/appendMenuAccessor";
import type { CoreDesignerServices, DesignerOptions } from "../../design/port/publicApi";
import { elementIdsOf } from "../../elementIds/service/elementIdsAccessor";
import type { ThemeMode } from "../../kernel/domain/themeMode";
import type { ViewState } from "../../kernel/domain/viewState";
import type { EditingSurface } from "../../kernel/port/bpmnSurface";
import type {
    RootElementManager,
    SelectionManager,
    ViewportManager,
} from "../../kernel/port/canvasManagers";
import { wireContentSaved } from "../../kernel/service/contentSaved";
import { createSurfaceLintHandle } from "../../kernel/service/editableSurface";
import type { LintHandleMethods } from "../../kernel/service/lintHandle";
import { createReporter, type SurfaceReporter } from "../../kernel/service/reporting";
import { initOrTeardown } from "../../kernel/service/surfaceLifecycle";
import { layoutOf } from "../../layout/service/layoutAccessor";
import type { ElementIdOptions } from "../../modeler/port/publicApi";
import { lintElementIdConvention } from "../lintModules";
import { surfaceServicesOf } from "./surfaceServices";

// A surface built without the layout feature never formats, so nothing to unsubscribe.
const NO_SUBSCRIPTION = (): void => undefined;

// Assigned in the class's static block: a static method would put the kernel's surface type,
// which is unpublished, into the entry's declarations.
let designerOver: (surface: EditingSurface, options: DesignerOptions) => Promise<BpmnDesigner>;

/** Wraps the surface `createDesigner` built; a failure while attaching destroys it. */
export function bpmnDesignerOver(
    surface: EditingSurface,
    options: DesignerOptions,
): Promise<BpmnDesigner> {
    return designerOver(surface, options);
}

/**
 * An independent, editable BPMN surface without an execution platform.
 * Create it with {@link createDesigner}; accessors require a live instance.
 */
export class BpmnDesigner {
    static {
        designerOver = (surface, options) =>
            initOrTeardown(
                () => new BpmnDesigner(surface, options),
                (designer) => designer.attach(),
            );
    }

    private readonly reporter: SurfaceReporter;

    private readonly lintHandle: LintHandleMethods;

    private readonly store = new DisposableStore();

    private deliverPendingContentSave: () => Promise<void> = () => Promise.resolve();

    private constructor(
        private readonly surface: EditingSurface,
        private readonly options: DesignerOptions,
    ) {
        this.reporter = createReporter({ onError: options.onError });
        this.lintHandle = createSurfaceLintHandle(surfaceServicesOf(surface), this.reporter);
    }

    private attach(): void {
        const { favouriteBpmnElements, elementIdSettings, linting, onContentSaved } = this.options;
        if (favouriteBpmnElements) {
            this.setFavouriteBpmnElements(favouriteBpmnElements);
        }
        this.setElementIdSettings({
            ...elementIdSettings,
            convention: elementIdSettings?.convention ?? lintElementIdConvention(linting),
        });
        if (onContentSaved) {
            this.deliverPendingContentSave = wireContentSaved({
                store: this.store,
                eventBus: this.surface.getService("eventBus"),
                exportDiagram: () => this.exportDiagram(),
                onContentSaved,
                reporter: this.reporter,
            });
        }
    }

    /** Access the viewport manager while the designer lives. */
    get viewport(): ViewportManager {
        return this.surface.viewport;
    }

    /** Access the selection manager while the designer lives. */
    get selection(): SelectionManager {
        return this.surface.selection;
    }

    /** Access the root element manager while the designer lives. */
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

    newDiagram(): Promise<ImportXMLResult> {
        return this.surface.newDiagram();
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

    /** @see BpmnDesignerHandle.formatDiagram */
    async formatDiagram(): Promise<LayoutOutcome> {
        return layoutOf(this.surface)?.formatDiagram() ?? formatWithoutLayout();
    }

    /** @see BpmnDesignerHandle.cleanupDiagram */
    cleanupDiagram(options?: { apply?: boolean }): CleanupOutcome {
        return layoutOf(this.surface)?.cleanupDiagram(options) ?? cleanupWithoutLayout();
    }

    getDiagramSvg(): Promise<string> {
        return this.surface.getDiagramSvg();
    }

    /** @see BpmnDesignerHandle.setFavouriteBpmnElements */
    setFavouriteBpmnElements(types: readonly string[]): void {
        appendMenuOf(this.surface)?.setFavourites(types);
    }

    /** @see BpmnDesignerHandle.setElementIdSettings */
    setElementIdSettings(options: ElementIdOptions): void {
        elementIdsOf(this.surface)?.configure(options);
    }

    /** @see BpmnDesignerHandle.proposeElementIds */
    proposeElementIds(unchecked?: readonly string[]): ElementIdProposals {
        return elementIdsOf(this.surface)?.propose(unchecked) ?? { rows: [] };
    }

    /** @see BpmnDesignerHandle.renameElementIds */
    renameElementIds(unchecked: readonly string[]): number {
        return elementIdsOf(this.surface)?.rename(unchecked) ?? 0;
    }

    /**
     * Switches the colour theme live. Toggles `data-bpmn-theme` on this
     * instance's container + panel parent and mirrors the choice to a legacy
     * page-global `#theme-link` when present.
     */
    setTheme(theme: ThemeMode): void {
        this.surface.setTheme(theme);
    }

    /**
     * Returns a service from the modeler's DI container. The
     * {@link CoreDesignerServices} names are semver-stable; every other name is
     * an unstable escape hatch.
     */
    getService<K extends keyof CoreDesignerServices>(name: K): CoreDesignerServices[K];
    getService<T = unknown>(name: string): T;
    getService<T = unknown>(name: string): T {
        return this.surface.getService<T>(name);
    }

    /**
     * Feeds host-computed lint results to the in-canvas overlays (external tier).
     * A no-op with a warning when the designer was created without a lint module.
     */
    applyLintResults(results: LintResults | null): void {
        this.lintHandle.applyLintResults(results);
    }

    /**
     * Renders the host's user-disabled lint state (external tier). A no-op with a
     * warning when the designer was created without a lint module.
     */
    applyLintingDisabled(): void {
        this.lintHandle.applyLintingDisabled();
    }

    /**
     * Starts (or restarts) the in-page linter on host instruction. A no-op with a
     * warning when the designer was created without a lint module.
     */
    startInPageLinting(config?: BpmnlintConfig, configToken?: string): void {
        this.lintHandle.startInPageLinting(config, configToken);
    }

    /** @see BpmnDesignerHandle.onCommandStackChanged */
    onCommandStackChanged(listener: () => void): () => void {
        return this.surface.onCommandStackChanged(listener);
    }

    /** @see BpmnDesignerHandle.onFormatted */
    onFormatted(listener: (outcome: LayoutOutcome) => void): () => void {
        return layoutOf(this.surface)?.onFormatted(listener) ?? NO_SUBSCRIPTION;
    }

    /** @see PendingInputHandle.hasPendingInput */
    hasPendingInput(): boolean {
        return this.surface.hasPendingInput();
    }

    /** @see PendingInputHandle.flushPendingInput */
    flushPendingInput(): void {
        this.surface.flushPendingInput();
    }

    /** @internal See {@link PendingSaveHandle.flushContentSaved}. */
    flushContentSaved(): Promise<void> {
        return this.deliverPendingContentSave();
    }

    /**
     * Tears the instance down: stops the debounced export, then destroys the
     * surface with its focus features, theme controller, clipboard polyfill and
     * bpmn-js instance. Idempotent.
     *
     * @see BpmnDesignerHandle.destroy
     */
    destroy(): void {
        this.store.dispose();
        this.surface.destroy();
    }
}
