/**
 * Diagram formatting and cleanup for the bpmn-js modeler.
 *
 * `domain/` holds the pure geometry, plan, pre-flight and cleanup rules,
 * `adapter/out/` is the only place that knows the layout engine, and
 * `adapter/in/` and `service/` are the only places that know bpmn-js.
 *
 * Register as an `additionalModule` when creating the modeler:
 * ```ts
 * import { createBpmnLayoutModule } from "@miragon/bpmn-modeler-layout";
 *
 * new BpmnModeler({ additionalModules: [createBpmnLayoutModule()] });
 * ```
 */
export {
    createBpmnLayoutModule,
    createBpmnLayoutServiceModule,
    createBpmnLayoutUiModule,
} from "./composition/layoutModule";

export type {
    Bounds,
    DiagramSnapshot,
    EdgeGeometry,
    ElementSnapshot,
    LayoutOperation,
    LayoutResult,
    Point,
    ShapeGeometry,
} from "./domain/geometry";

export type { LayoutEngine } from "./port/layoutEngine";
export { LayoutEngineError } from "./domain/layoutEngineError";

export { BpmnAutoLayoutEngine } from "./adapter/out/autoLayoutEngine";

export {
    CLEANUP_COMMAND,
    CLEANUP_MODDLE_COMMAND,
    LAYOUT_APPLY_COMMAND,
    LAYOUT_FORMATTED_EVENT,
} from "./domain/layoutNames";
export { cleanupWithoutLayout, formatWithoutLayout } from "./domain/layoutOutcomes";
export type { LayoutOutcome } from "./domain/layoutOutcomes";
export { Layouter } from "./service/Layouter";
export { CleanupService } from "./service/CleanupService";
export {
    cleanupSurfaceDiagram,
    formatSurfaceDiagram,
    hasSurfaceLayout,
    subscribeFormatted,
} from "./service/surfaceLayout";
export type { SurfaceInjector } from "./service/surfaceLayout";

export { analyzeLayoutability } from "./domain/preflight";
export type { PreflightModel } from "./domain/preflight";

export { computeLayoutPlan } from "./domain/plan";

export {
    findCleanupCandidates,
    indexModelElements,
    planCleanupActions,
    tidyWaypoints,
} from "./domain/cleanupRules";
export type { CleanupAction, ModdleNode } from "./domain/cleanupRules";
