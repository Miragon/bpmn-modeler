import type { ClipboardOptions } from "@miragon/bpmn-modeler";
import {
    createModeSession,
    isEditableSurface,
    type DetectedEngine,
    type ModeSession,
    type SurfaceFactories,
    type SurfaceHandle,
} from "@miragon/bpmn-modeler/mode";
import {
    emptyDocument,
    type HostThemeKind,
    unreadableCauseOf,
} from "@miragon/bpmn-modeler-editor-chrome";
import { isReadableBy } from "@miragon/bpmn-modeler/unpublished-editing";
import {
    detectEngineWithNamespaceFallback,
    engineSwitchFor,
    isBlankDocument,
} from "@miragon/bpmn-modeler-types";

import { TabTextHistory } from "../../domain/tabTextHistory";
import type { ModelCanvas } from "../../port/modelCanvas";
import { memoryClipboard } from "./memoryClipboard";

export interface BpmnCanvasOptions {
    container: HTMLElement;
    panelParent: HTMLElement;
    readOnly: boolean;
    theme: HostThemeKind;
    /** Runs for every surface the canvas builds, before it loads. */
    onSurfaceCreated?(surface: SurfaceHandle): void;
}

export interface BpmnCanvas extends ModelCanvas {
    setTheme(theme: HostThemeKind): void;
    focusCanvas(): void;
    isCanvasFocused(): boolean;
}

interface CanvasFocus {
    focus(): void;
    isFocused(): boolean;
}

function surfaceFactories(panelParent: HTMLElement, clipboard: ClipboardOptions): SurfaceFactories {
    const linting = async () => ({
        linting: { module: await import("@miragon/bpmn-modeler/lint") },
    });
    return {
        view: async ({ container, theme }) => {
            const { createViewModeler } = await import("./viewFeatures");
            return createViewModeler(container, {
                theme,
                propertiesPanel: { parent: panelParent },
            });
        },
        design: async ({ container, theme }) => {
            const { createDesignModeler } = await import("./designFeatures");
            return createDesignModeler(container, {
                theme,
                clipboard,
                propertiesPanel: { parent: panelParent },
                ...(await linting()),
            });
        },
        implement: async ({ container, theme, mode, engine }) => {
            const { createImplementModeler } = await import("./implementFeatures");
            return createImplementModeler(container, {
                engine,
                mode,
                theme,
                clipboard,
                propertiesPanel: { parent: panelParent },
                ...(await linting()),
            });
        },
    };
}

/**
 * The BPMN mode session as a canvas, without a mode switch: a read-only tab is
 * viewed, an editable one lands in Implement when the model names an execution
 * platform and in Design when it does not. The engine is read from each text
 * Orca hands over that the live editor can read; a text for another engine
 * rebuilds the session, since a surface's engine is fixed when it is created.
 * An unreadable text names no engine and goes to the kept session, which
 * rejects it and keeps its diagram. A blank text opens a new diagram only in a
 * tab that has seen no content ({@link TabTextHistory}); otherwise it is an
 * emptied document, refused without touching the canvas.
 */
export function createBpmnCanvas(options: BpmnCanvasOptions): BpmnCanvas {
    const { view, design, implement } = surfaceFactories(options.panelParent, {
        bridge: memoryClipboard(),
    });
    // An untagged model has no engine for the modeler, so Design serves it;
    // a tagged one gets both modes from the modeler.
    const surfaces: SurfaceFactories = options.readOnly ? { view } : { design, implement };
    const editListeners = new Set<() => void>();
    let theme = options.theme;
    let engine: DetectedEngine;
    let session: ModeSession | undefined;
    const history = new TabTextHistory(!options.readOnly);

    const canvasFocus = (): CanvasFocus | undefined =>
        session?.getHandle().getService<CanvasFocus>("canvas");

    async function startSession(nextEngine: DetectedEngine): Promise<ModeSession> {
        await session?.destroy();
        engine = nextEngine;
        session = await createModeSession({
            container: options.container,
            engine,
            surfaces,
            theme,
            onSurfaceCreated: (surface) => options.onSurfaceCreated?.(surface),
        });
        const liveSession = session;
        liveSession.onContentChanged(() => {
            history.edited();
            editListeners.forEach((listener) => listener());
        });
        return liveSession;
    }

    async function sessionFor(text: string): Promise<ModeSession> {
        const nextEngine = detectEngineWithNamespaceFallback(text);
        if (!session) return startSession(nextEngine);
        let engineSwitch = engineSwitchFor(engine, nextEngine);
        if (engineSwitch === "checkReadable") {
            const readable = await isReadableBy(session.getHandle(), text);
            engineSwitch = engineSwitchFor(engine, nextEngine, readable);
        }
        return engineSwitch === "switch" ? startSession(nextEngine) : session;
    }

    async function showBlank(): Promise<void> {
        const opening = history.blankTextOpens();
        if (opening === "keepNewModel") return;
        if (opening === "emptiedDocument") {
            // A tab whose first text is blank still gets a canvas, empty and locked.
            if (!session) await startSession(undefined);
            throw emptyDocument();
        }
        // A new diagram names no engine.
        const live =
            session && engineSwitchFor(engine, undefined) === "keep"
                ? session
                : await startSession(undefined);
        const surface = live.getHandle();
        if (isEditableSurface(surface)) {
            await surface.newDiagram();
            history.newModelShown();
        }
    }

    async function show(text: string): Promise<void> {
        history.textReceived(text);
        if (isBlankDocument(text)) {
            await showBlank();
            return;
        }
        await (await sessionFor(text)).getHandle().reloadDiagram(text);
    }

    return {
        async importText(text) {
            try {
                await show(text);
                return { kind: "imported" };
            } catch (error) {
                console.warn("Unable to open the BPMN diagram", error);
                const cause = unreadableCauseOf(error);
                return cause ? { kind: "unreadable", cause } : { kind: "failed" };
            }
        },
        exportText: () => session!.getHandle().exportDiagram(),
        applyPendingInput: () => session?.flushPendingInput(),
        onEdit: (listener) => {
            editListeners.add(listener);
            return () => editListeners.delete(listener);
        },
        setTheme: (next) => {
            theme = next;
            session?.setTheme(next);
        },
        focusCanvas: () => canvasFocus()?.focus(),
        isCanvasFocused: () => canvasFocus()?.isFocused() ?? false,
    };
}
