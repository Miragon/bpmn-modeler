/**
 * What a surface draws, element by element, for the specs that compare a
 * patched canvas with a fresh import of the same text: the tree, visibility,
 * geometry, labels, lane membership, names and the SVG order.
 */

interface SnapshotElement {
    readonly id: string;
    readonly type?: string;
    readonly parent?: SnapshotElement;
    readonly children?: readonly SnapshotElement[];
    readonly label?: SnapshotElement;
    readonly labelTarget?: SnapshotElement;
    readonly host?: SnapshotElement;
    readonly hidden?: boolean;
    readonly collapsed?: boolean;
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    readonly height?: number;
    readonly waypoints?: readonly { readonly x: number; readonly y: number }[];
    readonly businessObject?: {
        readonly name?: string;
        readonly lanes?: readonly { readonly id: string }[];
    };
}

interface SnapshotSurface {
    getService<S>(name: string): S;
}

interface SnapshotRegistry {
    getAll(): SnapshotElement[];
    getGraphics(element: SnapshotElement): SVGElement | undefined;
}

type ElementSnapshot = Readonly<Record<string, unknown>>;

function snapshotOf(element: SnapshotElement, graphics: SVGElement | undefined): ElementSnapshot {
    return {
        type: element.type,
        parent: element.parent?.id,
        children: element.children?.map((child) => child.id),
        label: element.label?.id,
        host: element.host?.id,
        hidden: Boolean(element.hidden),
        collapsed: element.collapsed,
        bounds: element.waypoints
            ? undefined
            : [element.x, element.y, element.width, element.height],
        waypoints: element.waypoints?.map(({ x, y }) => [x, y]),
        name: element.labelTarget ? undefined : element.businessObject?.name,
        lanes: element.labelTarget
            ? undefined
            : element.businessObject?.lanes?.map((lane) => lane.id),
        text: graphics?.textContent?.replace(/\s+/g, " "),
        display: graphics?.style.display || undefined,
    };
}

/** The drawn elements by id, plus `$svgOrder`, the order of their graphics. */
export function canvasSnapshot(surface: SnapshotSurface): Record<string, ElementSnapshot> {
    const registry = surface.getService<SnapshotRegistry>("elementRegistry");
    const snapshot: Record<string, ElementSnapshot> = {};
    for (const element of registry.getAll()) {
        snapshot[element.id] = snapshotOf(element, registry.getGraphics(element));
    }
    const container = surface.getService<{ getContainer(): HTMLElement }>("canvas").getContainer();
    snapshot.$svgOrder = {
        ids: [...container.querySelectorAll<SVGElement>(".djs-element[data-element-id]")].map(
            (graphics) => graphics.dataset.elementId,
        ),
    };
    return snapshot;
}

/** The ids whose snapshots differ, each with both sides, for a readable failure. */
export function canvasDifferences(
    patched: Record<string, ElementSnapshot>,
    imported: Record<string, ElementSnapshot>,
): string[] {
    const ids = new Set([...Object.keys(patched), ...Object.keys(imported)]);
    return [...ids].flatMap((id) => {
        const left = JSON.stringify(patched[id]);
        const right = JSON.stringify(imported[id]);
        return left === right ? [] : [`${id}\n  patched:  ${left}\n  imported: ${right}`];
    });
}
