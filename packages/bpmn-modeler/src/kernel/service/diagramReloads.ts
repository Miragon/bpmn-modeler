import type { OwnEditTexts } from "@miragon/bpmn-modeler-types/domain";

import { DIAGRAM_RELOADS } from "../domain/diagramReloadsName";
import type { OutsideChange } from "../domain/outsideChange";

/** Hears of each outside text once the canvas shows it. */
export interface ReloadListener {
    /**
     * The canvas may show every element anew; what it changed is empty for a
     * redraw, and comes in a second call where our own edits had to be told apart.
     */
    reloaded(change: OutsideChange): void;
    /** Another document took the place of the shown one. */
    replaced(): void;
}

/** How a surface took the outside texts it reloaded; hosts ask it through the unpublished helpers. */
export class DiagramReloads {
    private redraws = 0;

    private running = 0;

    private readonly listeners: ReloadListener[] = [];

    /** The page's own texts around edits the reloaded text may lack or bring back, which are no outside change. */
    ownEdits: readonly OwnEditTexts[] = [];

    /** Counts the documents that took the shown one's place, so late news of a reload can tell it is outdated. */
    replacements = 0;

    /** How the last reload of an outside text drew it, `undefined` before the first. */
    lastReload: "patched" | "imported" | undefined;

    /** Whether the last reload's patch dropped undo or redo steps; an import clears them all. */
    droppedSteps = false;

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
        this.replacements++;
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

    /** Runs `reload` with the elements our own edits explain left out of what it announces. */
    async besideOwnEdits<R>(
        ownEdits: readonly OwnEditTexts[],
        reload: () => Promise<R>,
    ): Promise<R> {
        this.ownEdits = ownEdits;
        try {
            return await reload();
        } finally {
            this.ownEdits = [];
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

interface ReloadingSurface<R = unknown> {
    getService<T>(name: string): T;
    reloadDiagram(xml: string): Promise<R>;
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

/**
 * @internal Reloads `xml`, a text that may lack edits of ours or bring them
 * back, so the marks of an outside change leave those out. They follow the
 * reload a moment later.
 */
export async function reloadBesideOwnEdits<R>(
    surface: ReloadingSurface<R>,
    xml: string,
    ownEdits: readonly OwnEditTexts[],
): Promise<R> {
    const reload = (): Promise<R> => surface.reloadDiagram(xml);
    const reloads = reloadsOf(surface);
    return reloads ? reloads.besideOwnEdits(ownEdits, reload) : reload();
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
