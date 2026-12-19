// The glue file, not the barrel: a client without code links keeps its modules out of its bundle.
import {
    applyImplementationStatus,
    type CodeLinkInjector,
    hasSurfaceCodeLink,
} from "@miragon/bpmn-modeler-code-link/implementationStatus";

import type { EditingSurface } from "../../kernel/port/bpmnSurface";

/** @experimental What a host calls on a surface's code-link feature. */
export interface CodeLinkAccessor {
    /** Marks each task by whether the host found its implementation. */
    applyImplementationStatus(resolved: Record<string, boolean>): void;
}

/** @experimental `undefined` on a surface built without code links. */
export function codeLinkOf(
    surface: Pick<EditingSurface, "getService">,
): CodeLinkAccessor | undefined {
    const injector = surface.getService<CodeLinkInjector>("injector");
    if (!hasSurfaceCodeLink(injector)) {
        return undefined;
    }
    return {
        applyImplementationStatus: (resolved) => applyImplementationStatus(injector, resolved),
    };
}
