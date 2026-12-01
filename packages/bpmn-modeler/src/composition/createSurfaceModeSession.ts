import type { SurfaceMode } from "@miragon/bpmn-modeler-types";

import type {
    BpmnSurface,
    EditingSurface,
    ModalSurface,
    ViewingSurface,
} from "../kernel/port/bpmnSurface";
import type {
    ModeSession,
    ModeSessionOptions,
    ModelerSurfaceContext,
    SurfaceContext,
} from "../modeSession/port/publicApi";
import { openModeSession } from "../modeSession/service/modeSession";

/**
 * @experimental The per-mode kernel surface factories. View takes a surface on
 * `viewerBase`; Design and Implement take one on `modelerBase`. An `implement`
 * surface built with `mode: ctx.mode` toggles Design↔Implement live, keeping undo
 * and selection; one built without a mode is rebuilt in the target mode instead.
 */
export interface SurfaceModeFactories {
    view?: (ctx: SurfaceContext) => Promise<ViewingSurface>;
    design?: (ctx: SurfaceContext) => Promise<EditingSurface | ModalSurface>;
    implement?: (ctx: ModelerSurfaceContext) => Promise<EditingSurface | ModalSurface>;
}

/** @experimental {@link ModeSessionOptions} with kernel surface factories. */
export interface SurfaceModeSessionOptions extends Omit<
    ModeSessionOptions,
    "surfaces" | "onSurfaceCreated"
> {
    surfaces: SurfaceModeFactories;
    onSurfaceCreated?: (surface: BpmnSurface, mode: SurfaceMode) => void;
}

/** @experimental {@link ModeSession} holding a kernel surface. */
export interface SurfaceModeSession extends Omit<ModeSession, "getHandle"> {
    getHandle(): BpmnSurface;
}

/**
 * @experimental The View / Design / Implement session of `/mode` over kernel
 * surfaces. Narrow the surface with `base` and `"setMode" in`, not with the
 * `/mode` guards, which suit preset handles only. A kernel surface has no
 * pending `onContentSaved`, so flush your own save in `beforeDestroy`.
 */
export function createSurfaceModeSession(
    options: SurfaceModeSessionOptions,
): Promise<SurfaceModeSession> {
    return openModeSession(options, "createSurfaceModeSession");
}
