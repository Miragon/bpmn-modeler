import { isLabelExternal } from "bpmn-js/lib/util/LabelUtil";
import { getDi } from "bpmn-js/lib/util/ModelUtil";

import {
    labelAfterRename,
    RENAME_STEPS,
    type RenameStep,
    withoutUnchangedLanes,
} from "../domain/minimalWrites";
import { FileDiOrdering } from "./diOrder";
import {
    laneRefUpdatesOf,
    PlaceKeepingBpmnUpdater,
} from "./upstreamInternals/bpmnUpdaterInternals";
import { DI_ORDERING_SERVICE } from "./upstreamInternals/diOrderingInternals";
import { UndonePlaces } from "./undonePlaces";
import { UndoneReferences } from "./undoneReferences";

const MINIMAL_WRITES = "minimalWrites";
const UNDONE_PLACES = "undonePlaces";
const UNDONE_REFERENCES = "undoneReferences";
// After bpmn-js's own label listener, which runs at the default priority.
const AFTER_BPMN_UPDATER = 500;

interface CommandEvent<Context> {
    readonly context: Context;
}

interface WritesEventBus {
    on<Context>(
        event: string,
        priority: number,
        listener: (event: CommandEvent<Context>) => void,
    ): void;
}

interface ShapeDi {
    label?: object;
    $instanceOf(type: string): boolean;
    set(property: "label", value: object | undefined): void;
}

interface LabelContext {
    readonly element: object;
}

interface LaneRefsContext {
    readonly flowNodeShapes: unknown;
    readonly laneShapes: unknown;
    updates?: unknown;
}

// bpmn-js keeps the label of an external label and a plane in its own commands.
function internalLabelDi(element: object): ShapeDi | undefined {
    const di = getDi(element as never) as ShapeDi | undefined;
    return di?.$instanceOf("bpmndi:BPMNShape") && !isLabelExternal(element as never)
        ? di
        : undefined;
}

/** Keeps an edit's XML to what it asked for, on execute, undo and redo. */
class MinimalWrites {
    static readonly $inject = ["eventBus"];

    private readonly labelsBefore = new WeakMap<LabelContext, object | undefined>();

    constructor(eventBus: WritesEventBus) {
        // `execute` fires on a redo as well; `preExecute` does not.
        eventBus.on<LabelContext>(
            "commandStack.element.updateLabel.execute",
            AFTER_BPMN_UPDATER,
            ({ context }) => {
                this.labelsBefore.set(context, internalLabelDi(context.element)?.label);
            },
        );
        for (const step of RENAME_STEPS) {
            eventBus.on<LabelContext>(
                `commandStack.element.updateLabel.${step}`,
                AFTER_BPMN_UPDATER,
                ({ context }) => {
                    this.settleLabel(step, context);
                },
            );
        }
        eventBus.on<LaneRefsContext>(
            "commandStack.lane.updateRefs.execute",
            AFTER_BPMN_UPDATER,
            ({ context }) => {
                if (context.updates) return;
                const updates = laneRefUpdatesOf(context.flowNodeShapes, context.laneShapes);
                if (updates) context.updates = withoutUnchangedLanes(updates);
            },
        );
    }

    private settleLabel(step: RenameStep, context: LabelContext): void {
        const di = internalLabelDi(context.element);
        if (!di || !this.labelsBefore.has(context)) return;
        const label = labelAfterRename(step, this.labelsBefore.get(context), di.label);
        if (label !== di.label) di.set("label", label);
    }
}

/**
 * The kernel's writes on an editing surface: bpmn-js's updater, with the edits'
 * extra writes left out, and an export that keeps the file's DI order.
 */
export function createMinimalWritesModule() {
    return {
        __init__: [MINIMAL_WRITES, UNDONE_REFERENCES, UNDONE_PLACES],
        [MINIMAL_WRITES]: ["type", MinimalWrites],
        [UNDONE_REFERENCES]: ["type", UndoneReferences],
        [UNDONE_PLACES]: ["type", UndonePlaces],
        bpmnUpdater: ["type", PlaceKeepingBpmnUpdater],
        [DI_ORDERING_SERVICE]: ["type", FileDiOrdering],
    };
}
