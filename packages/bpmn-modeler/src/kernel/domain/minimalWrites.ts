/*
 * What an edit may write beyond what it asked for. bpmn-js 18 writes an empty
 * `bpmndi:BPMNLabel` on a first rename and on its undo, re-appends an element
 * moved inside a pool to its process, and unwires and rewires every lane ref it
 * recomputes; each moves lines that a line merge and a Git diff then report.
 */

/** A moddle element as these rules read it. */
export interface SemanticElement {
    readonly $parent?: unknown;
    readonly processRef?: unknown;
    readonly laneSets?: readonly unknown[];
    readonly childLaneSet?: unknown;
    $instanceOf(type: string): boolean;
}

/** One flow node's lane change, as bpmn-js's `lane.updateRefs` applies it. */
export interface LaneRefUpdate<FlowNode = unknown, Lane = unknown> {
    readonly flowNode: FlowNode;
    readonly add: readonly Lane[];
    readonly remove: readonly Lane[];
}

/** The command stack steps after which a rename's label DI is settled. */
export const RENAME_STEPS = ["executed", "reverted"] as const;

export type RenameStep = (typeof RENAME_STEPS)[number];

/** A moddle element that serializes to a bare tag: no property, attribute or child set. */
export function isBareElement(element: object & { readonly $attrs?: object }): boolean {
    // Moddle's own members start with `$`; references such as `labelStyle` are not enumerable.
    const set = Object.getOwnPropertyNames(element).filter((name) => !name.startsWith("$"));
    return set.length === 0 && Object.keys(element.$attrs ?? {}).length === 0;
}

/**
 * The label a rename's step leaves on an internal-label element's DI. Its undo
 * gives back the label the DI had before the command; its execute and redo drop
 * a bare label bpmn-js added where there was none.
 */
export function labelAfterRename<Label extends object>(
    step: RenameStep,
    before: Label | undefined,
    now: Label | undefined,
): Label | undefined {
    if (step === "reverted") {
        return before;
    }
    return before === undefined && now !== undefined && isBareElement(now) ? undefined : now;
}

/**
 * The semantic parent to hand bpmn-js for `element` moving under `newParent`:
 * the element's own container when bpmn-js would unwrap `newParent` to it,
 * which keeps the element's place there; otherwise `newParent`.
 */
export function semanticParentFor<Parent extends SemanticElement | null | undefined>(
    element: SemanticElement,
    newParent: Parent,
): Parent {
    const current = element.$parent;
    if (!newParent || !current) {
        return newParent;
    }
    return unwrappedContainer(element, newParent as SemanticElement) === current
        ? (current as Parent)
        : newParent;
}

// Mirrors the unwrapping in bpmn-js's `BpmnUpdater.updateSemanticParent` and `getLaneSet`;
// only a participant has a `processRef`.
function unwrappedContainer(element: SemanticElement, parent: SemanticElement): unknown {
    if (element.$instanceOf("bpmn:Lane")) {
        return parent.$instanceOf("bpmn:Lane")
            ? parent.childLaneSet
            : (parent.processRef as SemanticElement | undefined)?.laneSets?.[0];
    }
    const contained =
        element.$instanceOf("bpmn:FlowElement") || element.$instanceOf("bpmn:Artifact");
    return contained ? parent.processRef : undefined;
}

/**
 * The updates without the lanes a flow node both leaves and enters, so a flow
 * node that stays in its lane keeps its place in the lane's refs, on undo too.
 */
export function withoutUnchangedLanes<FlowNode, Lane>(
    updates: readonly LaneRefUpdate<FlowNode, Lane>[],
): LaneRefUpdate<FlowNode, Lane>[] {
    return updates
        .map(({ flowNode, add, remove }) => ({
            flowNode,
            add: add.filter((lane) => !remove.includes(lane)),
            remove: remove.filter((lane) => !add.includes(lane)),
        }))
        .filter(({ add, remove }) => add.length > 0 || remove.length > 0);
}
