import { DIAGRAM_RELOADS } from "../domain/diagramReloadsName";

/** How a surface took the outside texts it reloaded; hosts ask it through the unpublished helpers. */
export class DiagramReloads {
    private redraws = 0;

    /** How the last reload of an outside text drew it, `undefined` before the first. */
    lastReload: "patched" | "imported" | undefined;

    /** Whether the last reload's patch dropped undo or redo steps; an import clears them all. */
    droppedSteps = false;

    /** Whether a reload may patch the canvas instead of importing the text. */
    get patches(): boolean {
        return this.redraws === 0;
    }

    /** Runs `reload` with every reload a full import, which draws each element anew. */
    async redrawing<R>(reload: () => Promise<R>): Promise<R> {
        this.redraws++;
        try {
            return await reload();
        } finally {
            this.redraws--;
        }
    }
}

export function createDiagramReloadsModule() {
    return { [DIAGRAM_RELOADS]: ["type", DiagramReloads] };
}

interface ReloadingSurface {
    getService<T>(name: string): T;
    reloadDiagram(xml: string): Promise<unknown>;
}

interface OptionalInjector {
    get<T>(name: string, strict: false): T | null;
}

function reloadsOf(surface: ReloadingSurface): DiagramReloads | undefined {
    return (
        surface
            .getService<OptionalInjector>("injector")
            .get<DiagramReloads>(DIAGRAM_RELOADS, false) ?? undefined
    );
}

/**
 * @internal Reloads `xml` as a full import, which draws every element anew,
 * as a changed language needs: a patch would keep the drawn elements.
 */
export async function redrawDiagram(surface: ReloadingSurface, xml: string): Promise<void> {
    const reloads = reloadsOf(surface);
    if (reloads) {
        await reloads.redrawing(() => surface.reloadDiagram(xml));
    } else {
        await surface.reloadDiagram(xml);
    }
}

/** @internal Whether the surface's last reload patched the canvas instead of importing the text. */
export function lastReloadPatched(surface: Pick<ReloadingSurface, "getService">): boolean {
    return reloadsOf(surface as ReloadingSurface)?.lastReload === "patched";
}

/**
 * @internal Whether the surface's last reload kept its undo history whole: a
 * patch that dropped no step. An import empties it.
 */
export function lastReloadKeptHistory(surface: Pick<ReloadingSurface, "getService">): boolean {
    const reloads = reloadsOf(surface as ReloadingSurface);
    return reloads?.lastReload === "patched" && !reloads.droppedSteps;
}
