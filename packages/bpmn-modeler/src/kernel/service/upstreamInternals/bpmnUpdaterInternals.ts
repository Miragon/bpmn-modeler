/**
 * Typed adapter around two bpmn-js 18.33 internals. `BpmnUpdater` routes every
 * semantic reparent through its public `updateSemanticParent`, which the kernel
 * overrides; and `lane.updateRefs` computes its updates in the private
 * `UpdateFlowNodeRefsHandler.prototype._computeUpdates`, whose result the
 * handler takes from `context.updates` when it is set. A shape change falls back
 * to stock bpmn-js writes; the upstream-shape test pins both.
 */

import BpmnUpdater from "bpmn-js/lib/features/modeling/BpmnUpdater";
import UpdateFlowNodeRefsHandler from "bpmn-js/lib/features/modeling/cmd/UpdateFlowNodeRefsHandler";

import {
    type LaneRefUpdate,
    type SemanticElement,
    semanticParentFor,
} from "../../domain/minimalWrites";

type ModdleElement = Parameters<BpmnUpdater["updateSemanticParent"]>[0];

/** bpmn-js's updater, except that a move inside a pool keeps the element's place in its process. */
export class PlaceKeepingBpmnUpdater extends BpmnUpdater {
    static override readonly $inject = BpmnUpdater.$inject;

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
