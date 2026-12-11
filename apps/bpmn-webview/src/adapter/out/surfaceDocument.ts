import { emptyDocument } from "@miragon/bpmn-modeler-editor-chrome";
import { LogWarningCommand } from "@miragon/bpmn-modeler-shared";
import { formatErrors, isBlankDocument } from "@miragon/bpmn-modeler-types";
import { isEditableSurface, isModelerSurface } from "@miragon/bpmn-modeler/mode";
import { isReadableBy } from "@miragon/bpmn-modeler/unpublished-editing";

import type { SurfaceHandle } from "../../port/surface";
import type { BpmnDocumentSurface } from "../../port/documentSessionPorts";
import type { HostChannel } from "../../port/hostChannel";

interface SurfaceDocumentPorts {
    getSurface(): SurfaceHandle;
    /** An import fires no command stack change, so what follows the diagram hears of it here. */
    afterImport(): void;
}

/**
 * Opens a host document in `surface` as the document session does. A blank
 * text is refused before the surface is touched: the host sets up a new file
 * before it sends it, so a blank text is a document someone emptied.
 */
export async function openSurfaceContent(
    surface: SurfaceHandle,
    content: string | undefined,
): Promise<{ warnings: unknown[] }> {
    if (isBlankDocument(content)) throw emptyDocument();
    return surface.reloadDiagram(content ?? "");
}

/**
 * Backs the document session with whichever surface is live; the surface's
 * `reloadDiagram` keeps the user's plane, viewbox and selection across re-imports.
 */
export function createSurfaceDocument(
    host: HostChannel,
    { getSurface, afterImport }: SurfaceDocumentPorts,
): BpmnDocumentSurface {
    async function openDocument(content: string | undefined): Promise<void> {
        const result = await openSurfaceContent(getSurface(), content);
        if (result.warnings.length > 0) {
            host.postMessage(
                new LogWarningCommand(
                    `Diagram opened with following warnings: ${formatErrors(result.warnings)}`,
                ),
            );
        }
    }

    const flushPendingInput = (): void => {
        const surface = getSurface();
        if (isEditableSurface(surface)) {
            surface.flushPendingInput();
        }
    };

    return {
        importDocument: async (content) => {
            await openDocument(content);
            afterImport();
        },
        exportDocument: () => getSurface().exportDiagram(),
        afterSync: () => {
            const surface = getSurface();
            if (isModelerSurface(surface)) {
                surface.alignElementsToOrigin();
            }
        },
        hasPendingInput: () => {
            const surface = getSurface();
            return isEditableSurface(surface) && surface.hasPendingInput();
        },
        flushPendingInput,
        // bpmn-js re-invokes `translate()` for rendered elements only on a re-import. It
        // re-imports the page's own document, so pending input is applied, not dropped.
        refreshDiagram: async () => {
            flushPendingInput();
            const xml = await getSurface().exportDiagram();
            await getSurface().reloadDiagram(xml);
        },
        centerOnElement: (elementId) => getSurface().viewport.centerOnElement(elementId),
        canRead: (content) => isReadableBy(getSurface(), content),
    };
}
