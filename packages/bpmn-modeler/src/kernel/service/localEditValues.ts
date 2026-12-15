import { getLabel } from "bpmn-js/lib/util/LabelUtil";

import type { Bounds, LocalEditStep, Point, PropertyValue } from "../domain/localEditStep";

/** A diagram element as the local-edit steps read it. */
export interface EditedElement {
    readonly id: string;
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    readonly height?: number;
    readonly waypoints?: readonly Point[];
    readonly labelTarget?: EditedElement;
    readonly parent?: EditedElement;
    readonly businessObject?: { get(key: string): unknown };
}

export function labelOf(element: EditedElement): string | undefined {
    return getLabel(element as unknown as Parameters<typeof getLabel>[0]);
}

export function propertyOf(element: EditedElement, key: string): unknown {
    return element.businessObject?.get(key);
}

export function isPropertyValue(value: unknown): value is PropertyValue {
    return value === undefined || ["string", "number", "boolean"].includes(typeof value);
}

export function positionOf(element: EditedElement): Point {
    return { x: element.x ?? 0, y: element.y ?? 0 };
}

export function boundsOf(element: EditedElement): Bounds {
    return { ...positionOf(element), width: element.width ?? 0, height: element.height ?? 0 };
}

export function waypointsOf(element: EditedElement): readonly Point[] {
    return (element.waypoints ?? []).map(({ x, y }) => ({ x, y }));
}

/** The owner a label follows when the owner moves; a flow's label has none it can be measured against. */
export function anchorOf(element: EditedElement): EditedElement | undefined {
    const owner = element.labelTarget;
    return owner && owner.waypoints === undefined ? owner : undefined;
}

/** The value `step` set, as `element` holds it now. */
export function currentValueOf(
    step: LocalEditStep,
    element: EditedElement,
): LocalEditStep["before"] {
    switch (step.kind) {
        case "label":
            return labelOf(element);
        case "property": {
            const value = propertyOf(element, step.key);
            return isPropertyValue(value) ? value : String(value);
        }
        case "move":
            return positionOf(element);
        case "resize":
            return boundsOf(element);
        case "waypoints":
            return waypointsOf(element);
    }
}
