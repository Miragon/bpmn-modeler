import { DIAGRAM_RELOADS } from "../domain/diagramReloadsName";
import type { OutsideChange } from "../domain/outsideChange";

/** Hears of each outside text once the canvas shows it. */
export interface ReloadListener {
    /** The canvas may show every element anew; what it changed is empty for a redraw. */
    reloaded(change: OutsideChange): void;
    /** Another document took the place of the shown one. */
    replaced(): void;
}

/** How a surface took the outside texts it reloaded; hosts ask it through the unpublished helpers. */
export class DiagramReloads {
    private redraws = 0;

    private running = 0;

    private readonly listeners: ReloadListener[] = [];

    /** How the last reload of an outside text drew it, `undefined` before the first. */
    lastReload: "patched" | "imported" | undefined;

    /** Whether the last reload's patch dropped undo or redo steps; an import clears them all. */
    droppedSteps = false;

    /** Why the last reload imported a text it could have patched in; unset for a first text and a redraw. */
    fullImportReason: string | undefined;

    /** Whether a reload may patch the canvas instead of importing the text. */
    get patches(): boolean {
        return this.redraws === 0;
    }

    /** Whether a reload runs, so a change event tells of it and not of the user. */
    get reloading(): boolean {
        return this.running > 0;
    }

    /** Whether someone asks what a text changes, which costs a comparison. */
    get watched(): boolean {
        return this.listeners.length > 0;
    }

    /** Listens for the surface's lifetime. */
    listen(listener: ReloadListener): void {
        this.listeners.push(listener);
    }

    announceReload(change: OutsideChange): void {
        for (const listener of this.listeners) listener.reloaded(change);
    }

    announceReplacement(): void {
        for (const listener of this.listeners) listener.replaced();
    }

    async whileReloading<R>(reload: () => Promise<R>): Promise<R> {
        this.running++;
        try {
            return await reload();
        } finally {
            this.running--;
        }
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

/** @internal Why the surface's last reload imported the text in full; `undefined` where no patch was to be expected. */
export function lastReloadFullImportReason(
    surface: Pick<ReloadingSurface, "getService">,
): string | undefined {
    return reloadsOf(surface as ReloadingSurface)?.fullImportReason;
}
