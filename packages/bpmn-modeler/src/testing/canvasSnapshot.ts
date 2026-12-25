/**
 * What a surface draws, element by element, for the specs that compare a
 * patched canvas with a fresh import of the same text: the tree, its
 * references, visibility, geometry as modelled and as rendered, where each
 * connection docks, each element's drawing, labels, lane membership, names,
 * the active root and each root's drawing order.
 */

import { type PlaneCanvas, planesOf } from "./upstreamInternals/canvasPlanes";

interface SnapshotPoint {
    readonly x: number;
    readonly y: number;
    /** Where the point docks inside its end's shape, from which bpmn-js lays the next route. */
    readonly original?: SnapshotPoint | null;
}

interface SnapshotElement {
    readonly id: string;
    readonly type?: string;
    readonly parent?: SnapshotElement;
    readonly children?: readonly SnapshotElement[];
    readonly attachers?: readonly SnapshotElement[];
    readonly incoming?: readonly SnapshotElement[];
    readonly outgoing?: readonly SnapshotElement[];
    readonly source?: SnapshotElement;
    readonly target?: SnapshotElement;
    readonly label?: SnapshotElement;
    readonly labelTarget?: SnapshotElement;
    readonly host?: SnapshotElement;
    readonly hidden?: boolean;
    readonly collapsed?: boolean;
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    readonly height?: number;
    readonly waypoints?: readonly SnapshotPoint[];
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

interface SnapshotCanvas extends PlaneCanvas<SnapshotElement> {
    getRootElement(): SnapshotElement;
}

const ids = (elements: readonly SnapshotElement[] | undefined) => elements?.map(({ id }) => id);

// A reference in an attribute value, `url(#id)` or `href="#id"`, read up to the last character an id can hold.
const REFERENCE = /#([\w.:-]+)/g;

/**
 * The drawing's markup with the ids it defines numbered in document order, and
 * each attribute that references one of them renamed with it: a connection's
 * marker gets a random id per drawing. Worked on a copy of the DOM, not on the
 * text as the canvas patch does, so this oracle shares no rule with it.
 */
export function withoutIds(visual: Element): string {
    const copy = visual.cloneNode(true) as Element;
    const all = [copy, ...copy.querySelectorAll("*")];
    const numbers = new Map<string, string>();
    for (const element of all) {
        const id = element.getAttribute("id");
        if (id !== null && !numbers.has(id)) numbers.set(id, `#${numbers.size}`);
    }
    for (const element of all) {
        for (const attribute of [...element.attributes]) {
            const value =
                attribute.name === "id"
                    ? (numbers.get(attribute.value) ?? attribute.value)
                    : attribute.value.replace(
                          REFERENCE,
                          (whole, id: string) => numbers.get(id) ?? whole,
                      );
            if (value !== attribute.value) element.setAttribute(attribute.name, value);
        }
    }
    return copy.innerHTML;
}

function rendered(graphics: SVGElement | undefined): Record<string, unknown> {
    const visual = [...(graphics?.children ?? [])].find((child) =>
        child.classList.contains("djs-visual"),
    );
    const path = visual?.querySelector("path");
    const box = visual?.firstElementChild;
    return {
        transform: graphics?.getAttribute("transform") ?? undefined,
        path: graphics?.classList.contains("djs-connection")
            ? (path?.getAttribute("d") ?? undefined)
            : undefined,
        size: box ? [box.getAttribute("width"), box.getAttribute("height")] : undefined,
        drawing: visual ? withoutIds(visual) : undefined,
    };
}

type ElementSnapshot = Readonly<Record<string, unknown>>;

function snapshotOf(element: SnapshotElement, graphics: SVGElement | undefined): ElementSnapshot {
    return {
        type: element.type,
        parent: element.parent?.id,
        children: ids(element.children),
        attachers: ids(element.attachers),
        incoming: ids(element.incoming),
        outgoing: ids(element.outgoing),
        source: element.source?.id,
        target: element.target?.id,
        label: element.label?.id,
        host: element.host?.id,
        hidden: Boolean(element.hidden),
        collapsed: element.collapsed,
        bounds: element.waypoints
            ? undefined
            : [element.x, element.y, element.width, element.height],
        waypoints: element.waypoints?.map(({ x, y }) => [x, y]),
        dockings: element.waypoints?.flatMap(({ original }, index) =>
            original ? [{ index, x: original.x, y: original.y }] : [],
        ),
        name: element.labelTarget ? undefined : element.businessObject?.name,
        lanes: element.labelTarget
            ? undefined
            : element.businessObject?.lanes?.map((lane) => lane.id),
        text: graphics?.textContent?.replace(/\s+/g, " "),
        display: graphics?.style.display || undefined,
        ...rendered(graphics),
    };
}

/**
 * The drawn elements by id, plus `$activeRoot` and `$svgOrder`, the order of
 * the graphics on each root's layer, inactive ones included.
 */
export function canvasSnapshot(surface: SnapshotSurface): Record<string, ElementSnapshot> {
    const registry = surface.getService<SnapshotRegistry>("elementRegistry");
    const snapshot: Record<string, ElementSnapshot> = {};
    for (const element of registry.getAll()) {
        snapshot[element.id] = snapshotOf(element, registry.getGraphics(element));
    }
    const canvas = surface.getService<SnapshotCanvas>("canvas");
    snapshot.$activeRoot = { id: canvas.getRootElement().id };
    snapshot.$svgOrder = Object.fromEntries(
        planesOf(canvas).map(({ rootElement, layer }) => [
            rootElement.id,
            [...layer.querySelectorAll<SVGElement>(".djs-element[data-element-id]")].map(
                (graphics) => graphics.dataset.elementId,
            ),
        ]),
    );
    return snapshot;
}

const SIBLINGS: ReadonlySet<string> = new Set([
    "children",
    "attachers",
    "incoming",
    "outgoing",
    "lanes",
]);

/**
 * The snapshot without the order of siblings: an undo gives an element back
 * where it stood, not where an import of the new text would draw it.
 */
export function withoutOrder(
    snapshot: Record<string, ElementSnapshot>,
): Record<string, ElementSnapshot> {
    const sorted = ([name, value]: [string, unknown]): [string, unknown] =>
        SIBLINGS.has(name) && Array.isArray(value)
            ? [name, ([...value] as string[]).sort()]
            : [name, value];
    return Object.fromEntries(
        Object.entries(snapshot)
            .filter(([id]) => id !== "$svgOrder")
            .map(([id, element]) => [
                id,
                Object.fromEntries(
                    Object.entries(element)
                        // A container's text runs through its children, which each have their own.
                        .filter(([name]) => name !== "text" || !hasChildren(element))
                        .map(sorted),
                ),
            ]),
    );
}

const hasChildren = ({ children }: ElementSnapshot): boolean =>
    Array.isArray(children) && children.length > 0;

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
