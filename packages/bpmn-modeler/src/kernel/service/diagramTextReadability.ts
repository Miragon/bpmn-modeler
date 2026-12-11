import { isBlankDocument } from "@miragon/bpmn-modeler-types/domain";

import { DIAGRAM_TEXT_GUARD } from "../domain/diagramTextGuardName";
import type { DiagramTextGuard } from "../port/diagramTextGuard";

interface GuardSurface {
    getService<T>(name: string): T;
}

/**
 * @internal Whether `surface` would import `text`, asked without touching its
 * canvas. A blank text, and a surface that cannot be asked (destroyed meanwhile),
 * count as readable, so the caller goes on as it did before the guard.
 */
export async function isReadableBy(
    surface: GuardSurface,
    text: string | undefined,
): Promise<boolean> {
    if (isBlankDocument(text)) {
        return true;
    }
    try {
        // Through the instance: importing the guard here would split it, with bpmn-js's importer,
        // into a chunk of its own that every surface fetches.
        const guard = surface.getService<DiagramTextGuard>(DIAGRAM_TEXT_GUARD);
        return (await guard.inspect(text ?? "")).kind === "accepted";
    } catch {
        return true;
    }
}
