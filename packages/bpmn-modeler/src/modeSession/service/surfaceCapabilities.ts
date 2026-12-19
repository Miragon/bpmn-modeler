import type { BpmnDesignerHandle } from "../../design/port/publicApi";
import type { BpmnModelerHandle } from "../../modeler/port/publicApi";
import type { BpmnSurfaceHandle, PendingSaveHandle } from "../../kernel/port/surfaceHandle";
import type { SurfaceHandle } from "../port/publicApi";
import type { EditSessionSurface, ModeToggle } from "../port/sessionSurfaces";

/**
 * The surfaces that edit: the designer and the modeler. Both carry the edit
 * event, a new diagram, format and clean-up, lint results and the properties
 * panel's pending input.
 */
export type EditableSurfaceHandle = BpmnDesignerHandle | BpmnModelerHandle;

/**
 * Narrows to the full modeler, the one surface that toggles Design↔Implement
 * live and edits engine properties. A host's own subtype of the handle stays
 * narrowed to that subtype.
 */
export function isModelerSurface<Handle extends SurfaceHandle>(
    handle: Handle,
): handle is Extract<Handle, BpmnModelerHandle> {
    return togglesMode(handle);
}

/** Narrows to a surface that edits (designer or modeler); the readonly viewer does not. */
export function isEditableSurface<Handle extends SurfaceHandle>(
    handle: Handle,
): handle is Extract<Handle, EditableSurfaceHandle> {
    return editsDiagram(handle);
}

/**
 * @internal Narrows any surface the session holds, preset or kernel, to one that
 * toggles Design↔Implement live.
 */
export function togglesMode<Handle extends BpmnSurfaceHandle>(
    handle: Handle,
): handle is Handle & ModeToggle {
    return "setMode" in handle;
}

/**
 * @internal Narrows any surface the session holds to one that edits. A kernel
 * viewer also has `onCommandStackChanged` and `flushPendingInput`, but no
 * `newDiagram`, so the session never subscribes to it or applies its input.
 */
export function editsDiagram<Handle extends BpmnSurfaceHandle>(
    handle: Handle,
): handle is Handle & EditSessionSurface {
    return "newDiagram" in handle;
}

/** @internal Narrows to a surface whose `onContentSaved` export can still wait in its debounce. */
export function holdsPendingSave<Handle extends BpmnSurfaceHandle>(
    handle: Handle,
): handle is Handle & PendingSaveHandle {
    return "flushContentSaved" in handle;
}
