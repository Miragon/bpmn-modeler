import type { DetectedEngine, Engine, SurfaceMode } from "@miragon/bpmn-modeler-types";
import type { ModelerMode } from "../../modeler/port/publicApi";
import type { ContrastMode, ThemeMode } from "../../kernel/domain/themeMode";
import type { BpmnModelerHandle } from "../../modeler/port/publicApi";
import type { BpmnViewerHandle } from "../../viewer/port/publicApi";
import type { BpmnDesignerHandle } from "../../design/port/publicApi";

/**
 * The public TypeScript surface of `@miragon/bpmn-modeler/mode`: the
 * View ↔ Design ↔ Implement session that owns the single live surface for a BPMN
 * page and switches it between modes, plus the opt-in mode strip.
 *
 * `/mode` value-imports **no** bpmn-js / Camunda code — the consumer injects the
 * per-mode surface factories (`createViewer` / `createDesigner` / `createModeler`),
 * so a consumer that supplies one factory gets one mode and no control. The strip
 * ({@link mountModeStrip}) is a separate export that only renders its chip when two
 * or more modes are available. See the
 * [mode-session decision](../../../../docs/adr/bpmn-modeler.md#mode-session-and-lifecycle).
 */

/** Any of the three surfaces the session can hold; the modeler is the superset. */
export type SurfaceHandle = BpmnViewerHandle | BpmnDesignerHandle | BpmnModelerHandle;

/** What every surface factory receives: where to mount, the detected engine, the theme and contrast. */
export interface SurfaceContext {
    container: HTMLElement;
    engine: DetectedEngine;
    theme: ThemeMode;
    /**
     * The session also applies it to the built surface, so a factory may leave it
     * out. Optional, so a context built outside a session stays valid.
     */
    contrast?: ContrastMode;
}

/**
 * The {@link SurfaceFactories.implement} context — a full modeler serves both
 * Design and Implement on a tagged model, so it is told which one to open with.
 */
export interface ModelerSurfaceContext extends SurfaceContext {
    mode: ModelerMode;
    /**
     * Narrowed from {@link SurfaceContext.engine}: the implement factory only
     * runs on a tagged model (the engine rule), so the factory can hand the
     * engine straight to `createModeler` without an undefined check.
     */
    engine: Engine;
}

/**
 * The per-mode surface factories a consumer injects. Each is optional: the set
 * that is present decides which modes the session offers (and therefore which
 * entries the strip offers). A surface's availability also honours the engine
 * rule (`implement` needs a tagged model).
 */
export interface SurfaceFactories {
    /** Readonly viewer for View. */
    view?: (ctx: SurfaceContext) => Promise<BpmnViewerHandle>;
    /** Engine-neutral editor; served for Design on an untagged model. */
    design?: (ctx: SurfaceContext) => Promise<BpmnDesignerHandle>;
    /** Full modeler; on a tagged model it serves Design *and* Implement via `ctx.mode`. */
    implement?: (ctx: ModelerSurfaceContext) => Promise<BpmnModelerHandle>;
}

/** How a mode change was applied — see {@link ModeSessionOptions.onModeChanged}. */
export type ModeTransition = "toggle" | "recreate" | "fallback";

export interface ModeSessionOptions {
    /** The shared canvas container every surface mounts into. */
    container: HTMLElement;
    /** The detected execution platform, or `undefined` for an untagged model. */
    engine: DetectedEngine;
    /** The per-mode surface factories; the present set decides available modes. */
    surfaces: SurfaceFactories;
    /**
     * The requested initial mode (saved mode / host default / `?mode=`), vetted
     * by `resolveInitialMode` against the available set and the engine rule.
     */
    initialMode?: string | null;
    /** Colour theme forwarded to every surface and `setTheme`; defaults to `"automatic"`. */
    theme?: ThemeMode;
    /** Contrast forwarded to every surface and `setContrast`; defaults to `"normal"`. */
    contrast?: ContrastMode;
    /**
     * Fires after each factory returns (initial, recreate, fallback) and before
     * `loadDiagram` — the place to rebind per-instance subscriptions. Edit
     * events need none: {@link ModeSession.onContentChanged} follows the switch.
     */
    onSurfaceCreated?: (handle: SurfaceHandle, mode: SurfaceMode) => void;
    /**
     * Fires once per applied change: `"toggle"` for a live `setMode`, `"recreate"`
     * for a new instance, `"fallback"` for a post-destroy recovery.
     */
    onModeChanged?: (mode: SurfaceMode, transition: ModeTransition) => void;
    /** Fires when a recreate enters/leaves its handle-less window. */
    onSwitchStateChanged?: (busy: boolean) => void;
    /**
     * Runs before `destroy()` on a recreate, once the outgoing surface's pending
     * properties-panel input is applied, the diagram exported and the surface's
     * pending `onContentSaved` delivered — the place for a host to flush pending
     * sync.
     */
    beforeDestroy?: () => void | Promise<void>;
    /**
     * Fires when a switch fails — applying the pending properties-panel input,
     * capture, export or `beforeDestroy`, and the post-destroy path. Fires twice
     * when the fallback surface itself also fails, after which the session holds
     * no live surface until the next `requestMode`.
     */
    onError?: (error: unknown) => void;
}

export interface ModeSession {
    /** The mode of the live surface. */
    getMode(): SurfaceMode;
    /** The live surface handle. */
    getHandle(): SurfaceHandle;
    /** The modes the injected factories offer for this engine — what the strip renders. */
    availableModes(): readonly SurfaceMode[];
    /** Whether `mode` is offered for this engine. */
    isAvailable(mode: SurfaceMode): boolean;
    /**
     * Requests a switch to `mode`. Ignored when unavailable, a no-op transition,
     * a switch is in flight, or the session was destroyed; the returned promise
     * resolves once applied.
     */
    requestMode(mode: SurfaceMode): Promise<void>;
    /**
     * Applies the live surface's properties-panel input that still waits in its
     * debounce, so the next export carries it. A no-op on the readonly viewer
     * and once destroyed.
     */
    flushPendingInput(): void;
    /**
     * Subscribes to each edit on the live surface's command stack, on whichever
     * surface a switch builds, until the returned function is called. Silent on
     * the readonly viewer and once destroyed.
     */
    onContentChanged(listener: () => void): () => void;
    /** Switches the colour theme on the live surface (and future ones). */
    setTheme(theme: ThemeMode): void;
    /** Switches the contrast on the live surface (and future ones). */
    setContrast(contrast: ContrastMode): void;
    /**
     * Tears the live surface down. Idempotent; awaits an in-flight switch and
     * destroys whichever surface that transaction owns, so no callbacks fire
     * after `destroy()` and no surface is ever left orphaned.
     */
    destroy(): Promise<void>;
}
