/**
 * Typed adapter around the bpmn-js 18.33 behaviours the canvas patch repeats or
 * undoes, so a patched canvas equals an imported one:
 * - `BpmnImporter.prototype.add` draws an external label only for an element
 *   with a label text, places it from its DI bounds and our own text
 *   measurement, rounded, and draws a data store inside the shape of its
 *   process only when the store's centre lies in it;
 * - `BpmnTreeWalker` draws a container's flow nodes in their `flowElements`
 *   order, its boundary events after them in reverse and its sequence flows
 *   last, each label right after its element;
 * - `BpmnUpdater` writes a label's canvas bounds into its DI on every
 *   `shape.changed`, which an import never fires; the patch puts the incoming
 *   DI back after its change event.
 * The upstream-shape test pins each.
 */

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

interface CanvasChild {
    readonly businessObject?: unknown;
    readonly labelTarget?: unknown;
}

type ImportedClass = "node" | "boundary" | "flow";

const importedClassOf = (businessObject: unknown): ImportedClass => {
    const semantic = businessObject as Parameters<typeof is>[0];
    if (is(semantic, "bpmn:BoundaryEvent")) return "boundary";
    return is(semantic, "bpmn:SequenceFlow") ? "flow" : "node";
};

/**
 * The order the import gives `children` of one parent when it walks the
 * container's `flowElements` in their new order, `indexOf` naming each
 * member's place in it; children that are no member keep their place.
 */
export function importedChildOrder<C extends CanvasChild>(
    children: readonly C[],
    indexOf: (businessObject: unknown) => number | undefined,
): C[] {
    const memberIndex = (child: C) =>
        child.labelTarget ? undefined : indexOf(child.businessObject);
    const units: { readonly elements: C[]; readonly index?: number }[] = [];
    const unitOf = new Map<unknown, C[]>();
    for (const child of children) {
        const target = child.labelTarget ? unitOf.get(child.labelTarget) : undefined;
        if (target) {
            target.push(child);
            continue;
        }
        const elements = [child];
        const index = memberIndex(child);
        units.push({ elements, index });
        if (index !== undefined) unitOf.set(child, elements);
    }
    const byClass = new Map<ImportedClass, { slots: number[]; units: typeof units }>();
    units.forEach((unit, slot) => {
        if (unit.index === undefined) return;
        const kind = importedClassOf(unit.elements[0].businessObject);
        const group = byClass.get(kind) ?? { slots: [], units: [] };
        group.slots.push(slot);
        group.units.push(unit);
        byClass.set(kind, group);
    });
    const ordered = [...units];
    for (const [kind, group] of byClass) {
        // Boundary events wait for their hosts, each put in front of the ones before it.
        const direction = kind === "boundary" ? -1 : 1;
        const sorted = [...group.units].sort((a, b) => direction * (a.index! - b.index!));
        group.slots.forEach((slot, position) => {
            ordered[slot] = sorted[position];
        });
    }
    return ordered.flatMap((unit) => unit.elements);
}
