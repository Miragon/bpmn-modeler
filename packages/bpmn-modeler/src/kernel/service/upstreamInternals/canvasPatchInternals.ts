/**
 * Typed adapter around the bpmn-js 18.33 behaviours the canvas patch repeats or
 * undoes, so a patched canvas equals an imported one:
 * - `BpmnImporter.prototype.add` draws an external label only for an element
 *   with a label text, places it from its DI bounds and our own text
 *   measurement, rounded, and draws a data store inside the shape of its
 *   process only when the store's centre lies in it;
 * - the import adds each element to its parent's `children`, and each
 *   boundary event to its host's `attachers` and each connection to its ends'
 *   `outgoing` and `incoming`, in the order its tree walk reaches them, but
 *   puts each lane in front of its parent's children and each external label
 *   right after its element;
 * - `ImportDockingFix` docks both ends of each connection the import added,
 *   from the drawn geometry, in its one `bpmnElement.added` listener; the text
 *   holds no docking, and the next layout starts from it;
 * - `BpmnUpdater` writes a label's canvas bounds into its DI on every
 *   `shape.changed`, which an import never fires; the patch puts the incoming
 *   DI back after its change event.
 * The upstream-shape test pins each.
 */

import ImportDockingFix from "bpmn-js/lib/features/modeling/behavior/ImportDockingFix";
import { is } from "bpmn-js/lib/util/ModelUtil";
import { getExternalLabelBounds, getLabel, isLabelExternal } from "bpmn-js/lib/util/LabelUtil";
import { getBoundsMid } from "diagram-js/lib/layout/LayoutUtil";

interface Rect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export interface LabelTextRenderer {
    getDimensions(text: string, options: { box: Rect; style: unknown }): { height: number };
    getExternalStyle(): unknown;
    getExternalLabelBounds(bounds: Rect, text: string): Rect;
}

interface LabelDi {
    label?: { bounds?: Rect };
}

/** A label's target, as `addLabel` reads it. */
export interface LabelTarget {
    readonly di: LabelDi;
    readonly hidden?: boolean;
}

/** The bounds and visibility `BpmnImporter.addLabel` gives the label of `target`. */
export function importedLabel(
    target: LabelTarget,
    textRenderer: LabelTextRenderer,
): Rect & { readonly hidden: boolean } {
    const element = target as unknown as Parameters<typeof getLabel>[0];
    let bounds: Rect = getExternalLabelBounds(target.di as never, element);
    const text = getLabel(element);
    if (text && target.di.label?.bounds && bounds.width > 0) {
        const dimensions = textRenderer.getDimensions(text, {
            box: bounds,
            style: textRenderer.getExternalStyle(),
        });
        bounds = { ...bounds, height: Math.ceil(dimensions.height) };
    } else if (text) {
        bounds = textRenderer.getExternalLabelBounds(bounds, text);
    }
    return {
        x: Math.round(bounds.x),
        y: Math.round(bounds.y),
        width: Math.round(bounds.width),
        height: Math.round(bounds.height),
        hidden: Boolean(target.hidden) || !text,
    };
}

/**
 * Keeps the label DI of `targets` as it is now across `fire`, which fires the
 * change event BpmnUpdater answers by writing each label's canvas bounds into
 * its DI.
 */
export function keepingLabelDi(targets: readonly LabelTarget[], fire: () => void): void {
    const kept = targets.map(({ di }) => {
        const bounds = di.label?.bounds;
        const copy = bounds && {
            x: bounds.x,
            y: bounds.y,
            width: bounds.width,
            height: bounds.height,
        };
        return { di, label: di.label, bounds: copy };
    });
    fire();
    for (const { di, label, bounds } of kept) {
        if (label === undefined) {
            delete di.label;
            continue;
        }
        di.label = label;
        if (bounds === undefined) delete label.bounds;
        else if (label.bounds) Object.assign(label.bounds, bounds);
    }
}

/** Whether the import draws a label shape for `element`, by its label text now. */
export function importDrawsLabel(element: { readonly businessObject?: unknown }): boolean {
    const semantic = element.businessObject as Parameters<typeof isLabelExternal>[0];
    return (
        isLabelExternal(semantic) &&
        Boolean(getLabel(element as unknown as Parameters<typeof getLabel>[0]))
    );
}

/** Docks both ends of a drawn connection where the import would, by its route and its ends as they are now. */
export function dockAsImported(connection: { readonly waypoints?: readonly unknown[] }): void {
    const eventBus = {
        on: (_event: "bpmnElement.added", fixDockings: (event: { element: unknown }) => void) =>
            fixDockings({ element: connection }),
    };
    new ImportDockingFix(eventBus as never);
}

interface CanvasNode {
    readonly parent?: CanvasNode;
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    readonly height?: number;
}

const rootOf = (element: CanvasNode): CanvasNode =>
    element.parent ? rootOf(element.parent) : element;

/**
 * The canvas parent the import gives a data store whose bounds are `bounds`,
 * when `semanticParent` draws the process or sub-process that holds it.
 */
export function importedDataStoreParent(semanticParent: CanvasNode, bounds: Rect): CanvasNode {
    if (!semanticParent.parent) return semanticParent;
    const { x, y } = getBoundsMid(bounds);
    const { x: left = 0, y: top = 0, width = 0, height = 0 } = semanticParent;
    const inside = x >= left && x <= left + width && y >= top && y <= top + height;
    return inside ? semanticParent : rootOf(semanticParent);
}

interface WalkedElement {
    readonly businessObject?: unknown;
    readonly labelTarget?: unknown;
}

interface Indexed<E> {
    readonly element: E;
    readonly index: number;
}

/**
 * `children` of one parent in the order the import adds them, `indexOf`
 * giving each element's place in the walk; `undefined` when one has none.
 */
export function importedChildren<E extends WalkedElement>(
    children: readonly E[],
    indexOf: (element: E) => number | undefined,
): E[] | undefined {
    const lanes: Indexed<E>[] = [];
    const others: Indexed<E>[] = [];
    const labels = new Map<unknown, E[]>();
    for (const element of children) {
        if (element.labelTarget) {
            labels.set(element.labelTarget, [...(labels.get(element.labelTarget) ?? []), element]);
            continue;
        }
        const index = indexOf(element);
        if (index === undefined) return undefined;
        const lane = is(element.businessObject as Parameters<typeof is>[0], "bpmn:Lane");
        (lane ? lanes : others).push({ element, index });
    }
    // Each lane goes in at index 0, in front of the lanes added before it.
    lanes.sort((a, b) => b.index - a.index);
    others.sort((a, b) => a.index - b.index);
    const ordered = [...lanes, ...others].flatMap(({ element }) => [
        element,
        ...(labels.get(element) ?? []),
    ]);
    return ordered.length === children.length ? ordered : undefined;
}

/** `elements` in the order the import adds them; `undefined` when one has no place in the walk. */
export function importedOrder<E>(
    elements: readonly E[],
    indexOf: (element: E) => number | undefined,
): E[] | undefined {
    const indexed = elements.map((element) => ({ element, index: indexOf(element) }));
    if (indexed.some(({ index }) => index === undefined)) return undefined;
    return indexed.sort((a, b) => a.index! - b.index!).map(({ element }) => element);
}
