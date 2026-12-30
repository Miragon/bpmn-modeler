import {
    type DrawnText,
    emptyDocument,
    type HostImportFacts,
} from "@miragon/bpmn-modeler-editor-chrome";
import { LogWarningCommand } from "@miragon/bpmn-modeler-shared";
import { formatErrors, isBlankDocument } from "@miragon/bpmn-modeler-types";
import type { OwnEditTexts } from "@miragon/bpmn-modeler-types/domain";
import { isEditableSurface, isModelerSurface } from "@miragon/bpmn-modeler/mode";
import {
    isReadableBy,
    lastReloadKeptHistory,
    lastReloadPatched,
    redrawDiagram,
    reloadBesideOwnEdits,
} from "@miragon/bpmn-modeler/unpublished-editing";

import type { SurfaceHandle } from "../../port/surface";
import type { BpmnDocumentSurface } from "../../port/documentSessionPorts";
import type { HostChannel } from "../../port/hostChannel";

interface SurfaceDocumentPorts {
    getSurface(): SurfaceHandle;
    /** An import fires no command stack change, so what follows the diagram hears of it here. */
    afterImport(): void;
    /** Whether the live surface has a step to undo or redo. */
    hasUndoHistory(): boolean;
    /** Every import of a host text, finished or not; a refresh of the page's own text is none. */
    hostTextImported(facts: HostImportFacts): void;
}

/**
 * Opens a host document in `surface` as the document session does. A blank
 * text is refused before the surface is touched: the host sets up a new file
 * before it sends it, so a blank text is a document someone emptied.
 */
export async function openSurfaceContent(
    surface: SurfaceHandle,
    content: string | undefined,
    ownEdits?: readonly OwnEditTexts[],
): Promise<{ warnings: unknown[] }> {
    if (isBlankDocument(content)) throw emptyDocument();
    const xml = content ?? "";
    return ownEdits ? reloadBesideOwnEdits(surface, xml, ownEdits) : surface.reloadDiagram(xml);
}

/**
 * Backs the document session with whichever surface is live; the surface's
 * `reloadDiagram` keeps the user's plane, viewbox and selection across re-imports.
 */
export function createSurfaceDocument(
    host: HostChannel,
    { getSurface, afterImport, hasUndoHistory, hostTextImported }: SurfaceDocumentPorts,
): BpmnDocumentSurface {
    async function openDocument(
        content: string | undefined,
        ownEdits?: readonly OwnEditTexts[],
    ): Promise<DrawnText> {
        const surface = getSurface();
        const result = await openSurfaceContent(surface, content, ownEdits);
        if (result.warnings.length > 0) {
            host.postMessage(
                new LogWarningCommand(
                    `Diagram opened with following warnings: ${formatErrors(result.warnings)}`,
                ),
            );
        }
        return { patched: lastReloadPatched(surface) };
    }

    const flushPendingInput = (): void => {
        // A diff or merge pane has none, and an editor has none until its first import.
        const surface: SurfaceHandle | undefined = getSurface();
        if (surface !== undefined && isEditableSurface(surface)) {
            surface.flushPendingInput();
        }
    };

    return {
        importDocument: async (content, ownEdits) => {
            const hadHistoryBefore = hasUndoHistory();
            let importCompleted = false;
            let drawn: DrawnText;
            try {
                drawn = await openDocument(content, ownEdits);
                importCompleted = true;
            } finally {
                hostTextImported({
                    hadHistoryBefore,
                    importCompleted,
                    hasHistoryAfter: hasUndoHistory(),
                    historyKept: importCompleted && lastReloadKeptHistory(getSurface()),
                });
            }
            afterImport();
            return drawn;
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
        // bpmn-js re-invokes `translate()` for rendered elements only on a full import, which a
        // patch is not. It re-imports the page's own document, so pending input is applied, not dropped.
        refreshDiagram: async () => {
            flushPendingInput();
            const xml = await getSurface().exportDiagram();
            await redrawDiagram(getSurface(), xml);
        },
        centerOnElement: (elementId) => getSurface().viewport.centerOnElement(elementId),
        canRead: (content) => isReadableBy(getSurface(), content),
    };
}
