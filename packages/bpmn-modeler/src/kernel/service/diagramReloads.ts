interface ReloadingSurface {
    reloadDiagram(xml: string): Promise<void>;
}

export class DiagramReloads {
    redraws = 0;
    lastReload: "patched" | "imported" = "imported";

    get patches(): boolean {
        return this.redraws === 0;
    }
}

/** @internal */
export async function redrawDiagram(surface: ReloadingSurface, xml: string): Promise<void> {
    await surface.reloadDiagram(xml);
}

/** @internal */
export function lastReloadPatched(_surface: unknown): boolean {
    return false;
}
