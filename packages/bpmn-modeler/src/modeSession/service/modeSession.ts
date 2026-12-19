import {
    DEFAULT_CONTRAST,
    DEFAULT_THEME_MODE,
    SURFACE_MODES,
    defaultMode,
    isModeAvailable,
    planTransition,
    resolveInitialMode,
    type SurfaceMode,
} from "@miragon/bpmn-modeler-types";
import type { ModelerMode } from "../../modeler/port/publicApi";
import type { ContrastMode, ThemeMode } from "../../kernel/domain/themeMode";
import type { ViewState } from "../../kernel/domain/viewState";
import type { BpmnSurfaceHandle } from "../../kernel/port/surfaceHandle";
import { editsDiagram, holdsPendingSave, togglesMode } from "./surfaceCapabilities";
import type { ModeSession, ModeSessionOptions } from "../port/publicApi";
import type { EditSessionSurface, SessionOptions, SessionOver } from "../port/sessionSurfaces";
import { servingSurfaces } from "../domain/servingSurfaces";

/**
 * Owns the single live surface for a BPMN page and switches it between modes. A
 * Design↔Implement change on a tagged model is a live `setMode` toggle
 * (undo/selection/plane survive); anything else destroys the instance and stands
 * up the target factory, handing the captured view state over. Switch requests
 * that arrive while a recreate is in flight are dropped — the consumer's own
 * operation queue (if any) is the single serialisation point.
 */
export async function createModeSession(options: ModeSessionOptions): Promise<ModeSession> {
    return openModeSession(options, "createModeSession");
}

/**
 * The session over any surfaces that carry the members it reads: `newDiagram`
 * marks an editing surface, `setMode` one that toggles live and
 * `flushContentSaved` a pending save. The handle types never decide.
 */
export async function openModeSession<
    View extends BpmnSurfaceHandle,
    Design extends EditSessionSurface,
    Implement extends EditSessionSurface,
>(
    options: SessionOptions<View, Design, Implement>,
    entryName: string,
): Promise<SessionOver<View | Design | Implement>> {
    type Surface = View | Design | Implement;
    const { container, engine, surfaces } = options;
    let theme: ThemeMode = options.theme ?? DEFAULT_THEME_MODE;
    let contrast: ContrastMode = options.contrast ?? DEFAULT_CONTRAST;

    const serving = servingSurfaces(
        SURFACE_MODES.filter((mode) => surfaces[mode] !== undefined),
        engine,
    );
    const available = SURFACE_MODES.filter(
        (mode) => isModeAvailable(mode, engine) && serving[mode] !== undefined,
    );
    if (available.length === 0) {
        throw new Error(
            `${entryName}: no surface factory is available for this engine — ` +
                "supply at least one of view / design / implement.",
        );
    }

    let busy = false;
    let disposed = false;
    const contentListeners = new Set<() => void>();
    let stopForwardingEdits = (): void => undefined;

    // Each surface has its own command stack, so a recreated one is subscribed again.
    function forwardEdits(surface: Surface): void {
        stopForwardingEdits();
        stopForwardingEdits = editsDiagram(surface)
            ? surface.onCommandStackChanged(() => {
                  if (!disposed) contentListeners.forEach((listener) => listener());
              })
            : () => undefined;
    }

    function bindSurface(surface: Surface, mode: SurfaceMode): void {
        forwardEdits(surface);
        options.onSurfaceCreated?.(surface, mode);
    }

    let currentMode = resolveInitialMode(options.initialMode ?? null, engine, available);
    let handle = await buildSurface(currentMode);
    try {
        bindSurface(handle, currentMode);
    } catch (error) {
        stopForwardingEdits();
        handle.destroy();
        throw error;
    }
    // The in-flight recreate transaction, or null when idle. `busy` already drops
    // concurrent requests, so at most one exists; `disposed` is terminal. Should
    // #1499 change drop-while-busy to supersede, a per-op token would be needed.
    let inFlight: Promise<void> | null = null;

    function safeDestroy(surface: Surface | null): void {
        try {
            surface?.destroy();
        } catch (error) {
            if (!disposed) {
                options.onError?.(error);
            }
        }
    }

    // Only an available mode is built, and each available mode has a serving factory.
    async function buildSurface(mode: SurfaceMode): Promise<Surface> {
        const surface = await callFactory(mode);
        // A consumer's factory may not pass the contrast on.
        surface.setContrast(contrast);
        return surface;
    }

    function callFactory(mode: SurfaceMode): Promise<Surface> {
        const servedBy = serving[mode]!;
        const context = { container, engine, theme, contrast };
        if (servedBy.kind === "modeler") {
            return surfaces.implement!({
                ...context,
                engine: servedBy.engine,
                mode: servedBy.mode,
            });
        }
        return surfaces[servedBy.factory]!(context);
    }

    function isAvailable(mode: SurfaceMode): boolean {
        return available.includes(mode);
    }

    async function requestMode(target: SurfaceMode): Promise<void> {
        if (disposed || !isAvailable(target) || busy) {
            return;
        }
        const kind = planTransition(currentMode, target, engine);
        if (kind === "none") {
            return;
        }
        if (kind === "toggle" && togglesMode(handle)) {
            handle.setMode(target as ModelerMode);
            // The handle is the single source of truth for the applied mode.
            currentMode = handle.getMode();
            options.onModeChanged?.(currentMode, "toggle");
            return;
        }
        await recreate(target);
    }

    async function recreate(target: SurfaceMode): Promise<void> {
        busy = true;
        options.onSwitchStateChanged?.(true);
        inFlight = runSwitch(target);
        try {
            await inFlight;
        } finally {
            inFlight = null;
            busy = false;
            if (!disposed) {
                options.onSwitchStateChanged?.(false);
            }
        }
    }

    async function runSwitch(target: SurfaceMode): Promise<void> {
        const original = handle;
        let snapshot: ViewState;
        let xml: string;

        // Phase 1 — the original stays authoritative until we are certain we can
        // proceed, so a throw here leaves exactly one live surface (the original).
        try {
            // The panel's debounced input is not in the diagram yet; applied now, it
            // reaches the snapshot, the export and a sync the host flushes in
            // `beforeDestroy`.
            if (editsDiagram(original)) {
                original.flushPendingInput();
            }
            snapshot = original.captureViewState();
            xml = await original.exportDiagram();
            if (disposed) {
                safeDestroy(original);
                return;
            }
            // The destroy would drop the debounced save, and the next surface's import
            // fires no change that saves the edit again.
            if (holdsPendingSave(original)) {
                await original.flushContentSaved();
            }
            if (disposed) {
                safeDestroy(original);
                return;
            }
            await options.beforeDestroy?.();
            if (disposed) {
                safeDestroy(original);
                return;
            }
        } catch (error) {
            if (disposed) {
                safeDestroy(original);
                return;
            }
            options.onError?.(error);
            return;
        }

        // Phase 2 — point of no return: the original is gone from here on.
        stopForwardingEdits();
        original.destroy();

        // Phase 3 — stand up the candidate; any failure destroys it and falls back.
        let candidate: Surface | null = null;
        try {
            candidate = await buildSurface(target);
            if (disposed) {
                safeDestroy(candidate);
                return;
            }
            handle = candidate;
            currentMode = target;
            // A setTheme or setContrast during the build reached only the destroyed original.
            handle.setTheme(theme);
            handle.setContrast(contrast);
            bindSurface(handle, target);
            await handle.loadDiagram(xml);
            if (disposed) {
                safeDestroy(candidate);
                return;
            }
            handle.applyViewState(snapshot);
            options.onModeChanged?.(target, "recreate");
        } catch (error) {
            safeDestroy(candidate);
            if (disposed) {
                return;
            }
            options.onError?.(error);
            await buildFallback(xml);
        }
    }

    async function buildFallback(xml: string): Promise<void> {
        const fallback = defaultMode(engine, available);
        let surface: Surface | null = null;
        try {
            surface = await buildSurface(fallback);
            if (disposed) {
                safeDestroy(surface);
                return;
            }
            handle = surface;
            currentMode = fallback;
            handle.setTheme(theme);
            handle.setContrast(contrast);
            bindSurface(handle, fallback);
            await handle.loadDiagram(xml);
            if (disposed) {
                safeDestroy(surface);
                return;
            }
            options.onModeChanged?.(fallback, "fallback");
        } catch (error) {
            // A double failure escapes nowhere: the session simply holds no live
            // surface until the next requestMode rebuilds one.
            safeDestroy(surface);
            if (!disposed) {
                options.onError?.(error);
            }
        }
    }

    return {
        getMode: () => currentMode,
        getHandle: () => handle,
        availableModes: () => available,
        isAvailable,
        requestMode,
        flushPendingInput: () => {
            if (!disposed && editsDiagram(handle)) {
                handle.flushPendingInput();
            }
        },
        onContentChanged: (listener: () => void) => {
            contentListeners.add(listener);
            return () => {
                contentListeners.delete(listener);
            };
        },
        setTheme: (next: ThemeMode) => {
            if (disposed) {
                return;
            }
            theme = next;
            handle.setTheme(next);
        },
        setContrast: (next: ContrastMode) => {
            if (disposed) {
                return;
            }
            contrast = next;
            handle.setContrast(next);
        },
        destroy: async () => {
            if (disposed) {
                return;
            }
            disposed = true;
            stopForwardingEdits();
            if (inFlight) {
                // The transaction destroys whichever surface it owns at its next checkpoint.
                await inFlight;
            } else {
                handle.destroy();
            }
        },
    };
}
