import type { FlushableDebounceInput as PanelDebounceInput } from "@miragon/bpmn-modeler-types";
import type {
    SurfaceModeChangedEvent as ModeChangedEvent,
    SurfaceModeService as ModeService,
} from "@miragon/bpmn-modeler-types/domain";

/**
 * @experimental The value of `surfaceRoots`: the canvas container first, then the extra roots
 * (such as the properties panel's parent) in the order the surface was given.
 * A feature that must tell the canvas apart relies on that first position.
 */
export type SurfaceRoots = readonly HTMLElement[];

/** @experimental The `diagramTemplate` slot: what `newDiagram` opens on a modeler base. */
export interface DiagramTemplate {
    newDiagramXml(): string;
}

/**
 * @experimental The `debounceInput` slot. The kernel calls `hasPending` and `flush` on it,
 * so a plain debounce in the slot breaks `hasPendingInput` and the flush before a save.
 */
export type FlushableDebounceInput = PanelDebounceInput;

/** @experimental The value of `surfaceMode`, which only the kernel sets. */
export type SurfaceModeService = ModeService;

/** @experimental The payload of `SURFACE_MODE_CHANGED`. */
export type SurfaceModeChangedEvent = ModeChangedEvent;
