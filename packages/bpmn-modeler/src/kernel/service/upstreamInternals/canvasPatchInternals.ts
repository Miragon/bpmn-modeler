/**
 * Typed adapter around two bpmn-js 18.33 behaviours the canvas patch repeats or
 * undoes. `BpmnImporter.prototype.addLabel` places an external label from its
 * DI bounds and our own text measurement, rounded; the patch places a label the
 * same way, so a patched canvas equals an imported one. `BpmnUpdater` writes a
 * label's canvas bounds into its DI on every `shape.changed`, which an import
 * never fires; the patch puts the incoming DI back after its change event. The
 * upstream-shape test pins both.
 */

import { getExternalLabelBounds, getLabel } from "bpmn-js/lib/util/LabelUtil";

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
