/**
 * Typed adapter around three bpmn-js 18.33 internals. `BpmnUpdater` routes every
 * semantic reparent through its public `updateSemanticParent` and every write
 * of an external label's bounds, on `shape.changed`, through `updateBounds`,
 * which the kernel overrides; and `lane.updateRefs` computes its updates in the private
 * `UpdateFlowNodeRefsHandler.prototype._computeUpdates`, whose result the
 * handler takes from `context.updates` when it is set. A shape change falls back
 * to stock bpmn-js writes; the upstream-shape test pins each.
 */

import BpmnUpdater from "bpmn-js/lib/features/modeling/BpmnUpdater";
import UpdateFlowNodeRefsHandler from "bpmn-js/lib/features/modeling/cmd/UpdateFlowNodeRefsHandler";

import {
    type LaneRefUpdate,
    type SemanticElement,
    semanticParentFor,
} from "../../domain/minimalWrites";

type UpdatedShape = Parameters<BpmnUpdater["updateBounds"]>[0];
type ModdleElement = Parameters<BpmnUpdater["updateSemanticParent"]>[0];
type BpmnUpdaterServices = ConstructorParameters<typeof BpmnUpdater>;

/** Decides whether a changed label gets the bounds `write` gives it. */
interface LabelBounds {
    settle(label: object, write: () => void): void;
}

/** The name the kernel registers its `LabelBounds` under. */
export const LABEL_ORIGINS = "labelOrigins";

/**
 * bpmn-js's updater, except that a move inside a pool keeps the element's
 * place in its process, and a label the file gave no bounds gets none while it
 * stands where the file left it.
 */
export class PlaceKeepingBpmnUpdater extends BpmnUpdater {
    static override readonly $inject = [...BpmnUpdater.$inject, LABEL_ORIGINS];

    private readonly labelBounds: LabelBounds;

    constructor(...services: [...BpmnUpdaterServices, LabelBounds]) {
        const [eventBus, bpmnFactory, connectionDocking, labelBounds] = services;
        super(eventBus, bpmnFactory, connectionDocking);
        this.labelBounds = labelBounds;
    }

    override updateBounds(shape: UpdatedShape): void {
        const write = () => super.updateBounds(shape);
        if ((shape as { type?: string }).type === "label") {
            this.labelBounds.settle(shape, write);
        } else {
            write();
        }
    }

    override updateSemanticParent(
        businessObject: ModdleElement,
        newParent: ModdleElement,
        visualParent: ModdleElement,
    ): void {
        super.updateSemanticParent(
            businessObject,
            semanticParentFor(
                businessObject as SemanticElement,
                newParent as SemanticElement | undefined,
            ) as ModdleElement,
            visualParent,
        );
    }
}

function isLaneRefUpdate(value: unknown): value is LaneRefUpdate {
    const update = value as Partial<LaneRefUpdate> | null;
    return (
        typeof update === "object" &&
        update !== null &&
        "flowNode" in update &&
        Array.isArray(update.add) &&
        Array.isArray(update.remove)
    );
}

/**
 * The lane ref updates bpmn-js would apply for `lane.updateRefs`, or
 * `undefined` when the installed handler no longer computes them this way.
 */
export function laneRefUpdatesOf(
    flowNodeShapes: unknown,
    laneShapes: unknown,
): LaneRefUpdate[] | undefined {
    const compute = (UpdateFlowNodeRefsHandler.prototype as { _computeUpdates?: unknown })
        ._computeUpdates;
    if (typeof compute !== "function") {
        return undefined;
    }
    const updates: unknown = compute.call(
        UpdateFlowNodeRefsHandler.prototype,
        flowNodeShapes,
        laneShapes,
    );
    return Array.isArray(updates) && updates.every(isLaneRefUpdate) ? updates : undefined;
}

interface Labelled {
    readonly type?: string;
    readonly label?: object;
}

/**
 * The external label the command of `context` reaches, with its target, which
 * diagram-js names in the context only for a label it creates or has deleted.
 */
export function labelReachedBy(context: {
    readonly shape?: object;
    readonly connection?: object;
    readonly element?: object;
    readonly labelTarget?: object;
}): { readonly label: object; readonly target: object | undefined } | undefined {
    const element = (context.shape ?? context.connection ?? context.element) as
        Labelled | undefined;
    const label = element?.type === "label" ? element : element?.label;
    if (!label) return undefined;
    const { labelTarget } = label as { readonly labelTarget?: object | null };
    return { label, target: labelTarget ?? context.labelTarget };
}
