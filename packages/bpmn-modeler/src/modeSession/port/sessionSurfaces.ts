import type { ImportXMLResult } from "bpmn-js/lib/BaseViewer";
import type { SurfaceMode } from "@miragon/bpmn-modeler-types";

import type { BpmnSurfaceHandle, PendingInputHandle } from "../../kernel/port/surfaceHandle";
import type { ModelerMode } from "../../modeler/port/publicApi";
import type {
    ModeSession,
    ModeSessionOptions,
    ModelerSurfaceContext,
    SurfaceContext,
} from "./publicApi";

/**
 * What the session needs from a Design or Implement surface: the preset designer
 * and modeler and the kernel's editing surfaces all fit. The session reads these
 * members off a surface, never its type.
 */
export interface EditSessionSurface extends BpmnSurfaceHandle, PendingInputHandle {
    onCommandStackChanged(listener: () => void): () => void;
    newDiagram(): Promise<ImportXMLResult>;
}

/** A surface that toggles Design↔Implement live, as the preset modeler and a modal surface do. */
export interface ModeToggle {
    setMode(mode: ModelerMode): void;
    getMode(): ModelerMode;
}

export interface SessionFactories<
    View extends BpmnSurfaceHandle,
    Design extends EditSessionSurface,
    Implement extends EditSessionSurface,
> {
    view?: (ctx: SurfaceContext) => Promise<View>;
    design?: (ctx: SurfaceContext) => Promise<Design>;
    implement?: (ctx: ModelerSurfaceContext) => Promise<Implement>;
}

export interface SessionOptions<
    View extends BpmnSurfaceHandle,
    Design extends EditSessionSurface,
    Implement extends EditSessionSurface,
> extends Omit<ModeSessionOptions, "surfaces" | "onSurfaceCreated"> {
    surfaces: SessionFactories<View, Design, Implement>;
    onSurfaceCreated?: (handle: View | Design | Implement, mode: SurfaceMode) => void;
}

export interface SessionOver<Handle extends BpmnSurfaceHandle> extends Omit<
    ModeSession,
    "getHandle"
> {
    getHandle(): Handle;
}
