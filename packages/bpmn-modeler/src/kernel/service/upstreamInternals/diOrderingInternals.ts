/**
 * Two bpmn-js 18.33 names the kernel's DI order relies on. bpmn-js registers
 * the service that rewrites every plane into canvas order on `saveXML.start`
 * as `bpmnDiOrdering`; the kernel registers its own under that name. A type
 * change runs diagram-js's `shape.replace`, whose context holds the old and the
 * new shape once it has run. Should upstream rename either, the export falls
 * back to stock bpmn-js's order; the upstream-shape test pins both.
 */

export const DI_ORDERING_SERVICE = "bpmnDiOrdering";

export const SHAPE_REPLACED = "commandStack.shape.replace.postExecuted";

export interface ReplacedShapes {
    readonly oldShape: object;
    readonly newShape: object;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

/** The shapes a `shape.replace` context holds, or `undefined` when it holds no pair. */
export function replacedShapesOf(context: unknown): ReplacedShapes | undefined {
    const shapes = context as Partial<ReplacedShapes> | null | undefined;
    return isObject(shapes?.oldShape) && isObject(shapes.newShape)
        ? { oldShape: shapes.oldShape, newShape: shapes.newShape }
        : undefined;
}
