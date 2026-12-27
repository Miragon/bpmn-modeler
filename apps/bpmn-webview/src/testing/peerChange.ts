import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import type { Element } from "diagram-js/lib/model/Types";
import { DIAGRAM_PATCHED } from "@miragon/bpmn-modeler-types/domain";

import { renameElement } from "./peerEdits";
import type { SurfaceServices } from "./surfaceServices";
import { IMPORT_TIMEOUT_MS, settle } from "./syncTiming";
import type { WebviewUnderTest } from "./webviewUnderTest";

export interface ImportDoneEvent {
    readonly error?: Error | null;
    /** The page patched its canvas to the text instead of importing it. */
    readonly patched?: boolean;
}

/**
 * Calls `listener` for each text the live surface took: each `import.done`,
 * and each canvas patch, which fires none.
 */
export function onTextTaken(
    surface: SurfaceServices,
    listener: (event: ImportDoneEvent) => void,
): void {
    const eventBus = surface.get<EventBus>("eventBus");
    // A diagram-js listener that returns a value stops the event for later listeners.
    eventBus.on("import.done", (event: unknown) => {
        listener(event as ImportDoneEvent);
    });
    eventBus.on(DIAGRAM_PATCHED, () => {
        listener({ error: null, patched: true });
    });
}

/** Resolves with the next `import.done` or canvas patch of the live surface. */
function nextImportDone(surface: SurfaceServices): Promise<ImportDoneEvent> {
    const eventBus = surface.get<EventBus>("eventBus");
    return new Promise((resolve, reject) => {
        const timer = setTimeout(
            () => reject(new Error(`No import.done within ${IMPORT_TIMEOUT_MS} ms`)),
            IMPORT_TIMEOUT_MS,
        );
        const done = (event: ImportDoneEvent): void => {
            clearTimeout(timer);
            eventBus.off("import.done", imported);
            eventBus.off(DIAGRAM_PATCHED, patched);
            resolve(event);
        };
        const imported = (event: unknown): void => done(event as ImportDoneEvent);
        const patched = (): void => done({ error: null, patched: true });
        eventBus.on("import.done", imported);
        eventBus.on(DIAGRAM_PATCHED, patched);
    });
}

/**
 * A peer writes `text` into the host document; resolves once the webview
 * re-imported it or patched its canvas to it, and the work behind that ran.
 */
export async function peerWrites(
    webview: WebviewUnderTest,
    text: string,
): Promise<ImportDoneEvent> {
    const imported = nextImportDone(webview.surface);
    webview.host.peerWrite(text);
    const event = await imported;
    await settle();
    return event;
}

/** The smallest change a peer sends: one element renamed in the host document. */
export function peerRenames(
    webview: WebviewUnderTest,
    elementId: string,
    name: string,
): Promise<ImportDoneEvent> {
    return peerWrites(webview, renameElement(webview.host.text, elementId, name));
}

/** Elements a command names that are no longer the ones the registry holds under their ids. */
export function removedElementsIn(
    registry: ElementRegistry,
    context: Record<string, unknown> | undefined,
): Element[] {
    const named = [
        context?.element,
        context?.shape,
        context?.connection,
        ...(Array.isArray(context?.elements) ? context.elements : []),
        ...(Array.isArray(context?.shapes) ? context.shapes : []),
    ];
    return named.filter(
        (candidate): candidate is Element =>
            typeof candidate === "object" &&
            candidate !== null &&
            "id" in candidate &&
            registry.get((candidate as Element).id) !== candidate,
    );
}

interface CommandStackInternals {
    readonly _stack: ReadonlyArray<{ command: string; context?: Record<string, unknown> }>;
}

/** Undo entries on elements an import removed, as `<command> <element id>`. */
export function undoEntriesOnRemovedElements(surface: SurfaceServices): string[] {
    const registry = surface.get<ElementRegistry>("elementRegistry");
    const { _stack: stack } = surface.get<CommandStackInternals>("commandStack");
    return stack.flatMap(({ command, context }) =>
        removedElementsIn(registry, context).map((element) => `${command} ${element.id}`),
    );
}
