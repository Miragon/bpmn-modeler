import {
    type CleanupOutcome,
    type Disposer,
    type MinimalEventBus,
    subscribe,
} from "@miragon/bpmn-modeler-types";

import { LAYOUT_FORMATTED_EVENT } from "../domain/layoutNames";
import {
    cleanupWithoutLayout,
    formatWithoutLayout,
    type LayoutOutcome,
} from "../domain/layoutOutcomes";
import type { CleanupService } from "./CleanupService";
import type { Layouter } from "./Layouter";

/** A surface's DI injector, such as `surface.getService("injector")`. */
export interface SurfaceInjector {
    get<T>(name: string): T;
    get<T>(name: string, strict: false): T | null;
}

export function hasSurfaceLayout(injector: SurfaceInjector): boolean {
    return layouterOf(injector) !== null;
}

function layouterOf(injector: SurfaceInjector): Pick<Layouter, "format"> | null {
    return injector.get<Pick<Layouter, "format">>("bpmnLayouter", false);
}

export async function formatSurfaceDiagram(injector: SurfaceInjector): Promise<LayoutOutcome> {
    const layouter = layouterOf(injector);
    if (!layouter) {
        return formatWithoutLayout();
    }
    return layouter.format();
}

export function cleanupSurfaceDiagram(
    injector: SurfaceInjector,
    options?: { apply?: boolean },
): CleanupOutcome {
    const cleanup = injector.get<Pick<CleanupService, "inspect" | "apply">>("bpmnCleanup", false);
    if (!cleanup) {
        return cleanupWithoutLayout();
    }
    return options?.apply ? cleanup.apply() : cleanup.inspect();
}

export function subscribeFormatted(
    injector: SurfaceInjector,
    listener: (outcome: LayoutOutcome) => void,
): Disposer {
    return subscribe(
        injector.get<MinimalEventBus>("eventBus"),
        LAYOUT_FORMATTED_EVENT,
        (event: LayoutOutcome) => {
            listener(layoutOutcomeOf(event));
        },
    );
}

// The bus copies the outcome onto its own event object; the consumer gets the outcome alone.
function layoutOutcomeOf({ status, code, message, diagnostics }: LayoutOutcome): LayoutOutcome {
    const outcome: LayoutOutcome = { status, diagnostics };
    if (code !== undefined) outcome.code = code;
    if (message !== undefined) outcome.message = message;
    return outcome;
}
