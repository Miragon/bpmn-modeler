import type { ImportXMLResult } from "bpmn-js/lib/BaseViewer";

import type { ContrastMode, ThemeMode } from "../domain/themeMode";
import type { ViewState } from "../domain/viewState";
import type { RootElementManager, SelectionManager, ViewportManager } from "./canvasManagers";

/**
 * The editable surfaces' properties-panel input that still waits in the
 * panel's 600 ms input debounce, so it is not in the diagram or an export yet.
 * A host applies it before it exports for a save. An import drops it, so a host
 * that re-imports its own export applies it before that export too.
 */
export interface PendingInputHandle {
    /** Whether the properties panel holds such input; `false` once destroyed. */
    hasPendingInput(): boolean;

    /** Applies that input to the diagram now. A no-op once destroyed. */
    flushPendingInput(): void;
}

/**
 * @internal The editable surfaces' `onContentSaved` export that still waits in
 * its debounce. `destroy()` drops it.
 */
export interface PendingSaveHandle {
    /**
     * Runs that export now and resolves once it, and any save already running,
     * has settled. Delivers nothing without `onContentSaved`, with nothing
     * pending, or once destroyed.
     */
    flushContentSaved(): Promise<void>;
}

/**
 * The members every BPMN surface handle shares — modeler, designer and viewer
 * — with one contract: same document I/O, view state, theme and teardown.
 */
export interface BpmnSurfaceHandle {
    /**
     * Load BPMN 2.0 XML, replacing any current diagram, and fit it to view. On
     * an editable surface it drops the {@link PendingInputHandle} input, ends a
     * running drag and closes an open label editor, all without a warning.
     */
    loadDiagram(xml: string): Promise<ImportXMLResult>;

    /**
     * Load BPMN 2.0 XML that replaces the shown diagram from outside, such as
     * a text editor, Git or an agent writing the file, and keep the user's
     * plane, viewbox and selection as far as they still exist. Before the
     * first load it fits like {@link loadDiagram}. On an editable surface it
     * drops the {@link PendingInputHandle} input; to re-import your own export,
     * call `flushPendingInput()` before you export. A drag the user holds is
     * started again on the re-imported elements, or ended with a warning when
     * its element is gone. An open label editor reopens on the re-imported
     * element with the typed text, uncommitted; when the incoming text removed
     * that element or changed its label, the incoming text wins and the
     * typed text is dropped with a warning.
     */
    reloadDiagram(xml: string): Promise<ImportXMLResult>;

    /** Serialise the current diagram to formatted XML. */
    exportDiagram(): Promise<string>;

    /** Export the current diagram as SVG markup. */
    getDiagramSvg(): Promise<string>;

    /** Viewport (zoom/scroll/fit) accessor. */
    readonly viewport: ViewportManager;

    /** Selection accessor. */
    readonly selection: SelectionManager;

    /**
     * Drill-down plane accessor. Host-adapter surface for restoring the active
     * canvas root across an instance switch; the composed
     * {@link captureViewState}/{@link applyViewState} pair covers the common case.
     */
    readonly rootElement: RootElementManager;

    /**
     * Snapshot the drill-down plane, viewbox, and selection so they survive an
     * instance switch — capture here, `destroy()`, create the next instance,
     * `loadDiagram`, then {@link applyViewState}. See {@link ViewState}.
     */
    captureViewState(): ViewState;

    /**
     * Re-apply a {@link captureViewState} snapshot: plane, viewbox, and
     * selection are restored root → viewport → selection; a stale plane or
     * missing element ids degrade gracefully, and an empty selection clears.
     * A restore called right after `loadDiagram` survives the delayed initial
     * fit — the snapshot viewport decides, not a later observer delivery.
     */
    applyViewState(state: ViewState): void;

    /**
     * Switch the colour theme live. Toggles this instance's `data-bpmn-theme`
     * attribute and mirrors it to a legacy `#theme-link` when present. A no-op
     * once the instance is destroyed.
     */
    setTheme(theme: ThemeMode): void;

    /**
     * Switch the contrast live. Toggles this instance's `data-bpmn-contrast`
     * attribute. A no-op once the instance is destroyed.
     */
    setContrast(contrast: ContrastMode): void;

    /**
     * Tear the instance down and free its bpmn-js DI graph and DOM. Idempotent.
     * Afterwards every other member except the no-op `setTheme` and `setContrast` throws
     * {@link NoModelerError} (async members reject with it), including the host
     * pushes, so a host whose calls can race teardown must catch it.
     */
    destroy(): void;
}
