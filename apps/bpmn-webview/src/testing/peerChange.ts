import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import type { Element } from "diagram-js/lib/model/Types";

import { renameElement } from "./peerEdits";
import type { SurfaceServices } from "./surfaceServices";
import { IMPORT_TIMEOUT_MS, settle } from "./syncTiming";
import type { WebviewUnderTest } from "./webviewUnderTest";

interface ImportDoneEvent {
    readonly error?: unknown;
}

/** Resolves with the next `import.done` of the live surface. */
function nextImportDone(surface: SurfaceServices): Promise<ImportDoneEvent> {
    const eventBus = surface.get<EventBus>("eventBus");
    return new Promise((resolve, reject) => {
        const timer = setTimeout(
            () => reject(new Error(`No import.done within ${IMPORT_TIMEOUT_MS} ms`)),
            IMPORT_TIMEOUT_MS,
        );
        const listener = (event: unknown): void => {
            clearTimeout(timer);
            eventBus.off("import.done", listener);
            resolve(event as ImportDoneEvent);
        };
        eventBus.on("import.done", listener);
    });
}

/**
 * A peer writes `text` into the host document; resolves once the webview
 * re-imported it and the work behind the import ran.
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
