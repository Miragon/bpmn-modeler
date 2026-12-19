/**
 * The kernel: `createSurface` builds a BPMN surface from a bpmn-js base and the features a client
 * lists. Experimental: any export may change in a minor release. Load
 * `@miragon/bpmn-modeler/kernel.css`, never together with `styles.css` or another surface sheet
 * except `mode.css`, which styles the mode strip over `createSurfaceModeSession`.
 *
 * Root types such as `ThemeMode` or `CoreModelerServices` stay in the root entry, under semver.
 */

export { createSurface } from "./composition/createSurface";
export { createSurfaceModeSession } from "./composition/createSurfaceModeSession";
export type {
    SurfaceModeFactories,
    SurfaceModeSession,
    SurfaceModeSessionOptions,
} from "./composition/createSurfaceModeSession";
export { modelerBase, viewerBase } from "./composition/surfaceBases";
export { detectEngine } from "./kernel/domain/kernelDetectEngine";
export type { DetectedEngine } from "./kernel/domain/kernelDetectEngine";
export {
    DEBOUNCE_INPUT,
    DIAGRAM_TEMPLATE,
    SURFACE_MODE_CHANGED,
    SURFACE_MODE_SERVICE,
    SURFACE_ROOTS,
} from "./kernel/domain/kernelNames";
export { DIAGRAM_PATCHED } from "@miragon/bpmn-modeler-types";
export type { BpmnFeature } from "./kernel/domain/bpmnFeature";
export type { EditableSurfaceMode } from "./kernel/domain/surfaceMode";
export type {
    BpmnSurface,
    EditingSurface,
    EditingSurfaceOptions,
    FeatureEntry,
    ModalSurface,
    ModalSurfaceOptions,
    ViewerSurfaceOptions,
    ViewingSurface,
    ViewingSurfaceServices,
} from "./kernel/port/bpmnSurface";
export type {
    DiagramTemplate,
    FlushableDebounceInput,
    SurfaceModeChangedEvent,
    SurfaceModeService,
    SurfaceRoots,
} from "./kernel/port/kernelServices";
