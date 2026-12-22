/**
 * Typed adapter around the lists bpmn-js 18.33 and diagram-js 15.30 take
 * elements out of in a command and append them to on its undo:
 * - `BpmnUpdater` moves an element between its container's lists (a data
 *   object, a pool's process with it) and a sequence flow between the
 *   `incoming` and `outgoing` of its ends; `lane.updateRefs` moves a flow node
 *   between the `flowNodeRef` of lanes, as the canvas never holds it in one; a
 *   data store and the root have a command of their own;
 * - `GroupBehavior` takes a deleted group's category value out of its category
 *   and that out of the definitions, and `group.updateRefs` updates the flow
 *   elements' `categoryValueRef`;
 * - `SubProcessPlaneBehavior` takes a collapsed sub-process's diagram out of
 *   the definitions;
 * - diagram-js keeps a connection in its ends' `outgoing` and `incoming`; it
 *   restores the index in `children` and `attachers` only.
 * A command read otherwise falls back to the stock append; the upstream-shape
 * test pins the contexts.
 */

/** A list by its owner and name: another writer may have replaced the array. */
export interface Membership {
    readonly owner: object;
    readonly property: string;
    readonly member: unknown;
}

interface Moddle {
    readonly $type?: string;
    readonly $parent?: Moddle;
    readonly sourceRef?: Moddle;
    readonly targetRef?: Moddle;
    readonly dataObjectRef?: Moddle;
    readonly processRef?: Moddle;
    readonly categoryValueRef?: unknown;
}

interface CanvasElement {
    readonly type?: string;
    readonly businessObject?: Moddle;
    readonly children?: readonly CanvasElement[];
    readonly source?: CanvasElement | null;
    readonly target?: CanvasElement | null;
}

interface CommandContext {
    readonly shape?: CanvasElement;
    readonly connection?: CanvasElement;
    /** Of a deleted group, whose own reference `GroupBehavior` cleared by now. */
    readonly categoryValue?: Moddle;
    readonly dataStoreBo?: Moddle;
    /** Of `lane.updateRefs`, which the kernel computes before the handler. */
    readonly updates?: unknown;
    readonly affectedFlowElements?: readonly CanvasElement[];
    readonly affectedGroupEntries?: readonly unknown[];
}

interface LaneRefUpdate {
    readonly flowNode: Moddle;
    readonly remove: readonly Moddle[];
}

/** What a context does not name. */
export interface DiagramElements {
    /** The root `canvas.updateRoot` replaces. */
    root(): unknown;
    all(): readonly unknown[];
    definitions(): object | undefined;
}

/** The lists of `owner` that hold `member`. */
function listsHolding(owner: object | null | undefined, member: unknown): Membership[] {
    return Object.entries(owner ?? {}).flatMap(([property, value]) =>
        Array.isArray(value) && value.includes(member)
            ? [{ owner: owner as object, property, member }]
            : [],
    );
}

/** The lists of `element`'s container that hold it. */
const contained = (element: Moddle | undefined): Membership[] =>
    element ? listsHolding(element.$parent, element) : [];

function membershipsOfBusinessObject(element: Moddle | undefined): Membership[] {
    if (!element) return [];
    const flow = element.$type === "bpmn:SequenceFlow";
    return [
        ...contained(element),
        ...contained(element.dataObjectRef),
        ...contained(element.processRef),
        ...(flow && element.sourceRef
            ? [{ owner: element.sourceRef, property: "outgoing", member: element }]
            : []),
        ...(flow && element.targetRef
            ? [{ owner: element.targetRef, property: "incoming", member: element }]
            : []),
    ];
}

function membershipsOfElement(element: CanvasElement | undefined): Membership[] {
    // A label shares its target's business object, which its own commands never move.
    if (!element || element.type === "label") return [];
    const ends = (
        [
            [element.source, "outgoing"],
            [element.target, "incoming"],
        ] as const
    ).flatMap(([owner, property]) => (owner ? [{ owner, property, member: element }] : []));
    return [...ends, ...membershipsOfBusinessObject(element.businessObject)];
}

const laneRefs = ({ updates }: CommandContext): Membership[] =>
    (Array.isArray(updates) ? (updates as LaneRefUpdate[]) : []).flatMap(({ flowNode, remove }) =>
        remove.map((owner) => ({ owner, property: "flowNodeRef", member: flowNode })),
    );

/** `group.updateRefs` works its updates out in its handler, so every value it may take out counts. */
function categoryValueRefs(context: CommandContext, diagram: DiagramElements): Membership[] {
    const elements = context.affectedGroupEntries?.length
        ? (diagram.all() as readonly CanvasElement[])
        : (context.affectedFlowElements ?? []);
    return elements.flatMap(({ businessObject }) => {
        const values = businessObject?.categoryValueRef;
        return Array.isArray(values)
            ? values.map((member) => ({
                  owner: businessObject!,
                  property: "categoryValueRef",
                  member,
              }))
            : [];
    });
}

interface Definitions {
    readonly diagrams?: readonly { readonly plane?: { readonly bpmnElement?: unknown } }[];
}

/** The diagram a collapsed sub-process keeps its content in. */
function diagramOf(
    element: CanvasElement | undefined,
    definitions: Definitions | undefined,
): Membership[] {
    const businessObject = element?.businessObject;
    if (!definitions || !businessObject || element.type === "label") return [];
    const member = definitions.diagrams?.find(({ plane }) => plane?.bpmnElement === businessObject);
    return member ? [{ owner: definitions, property: "diagrams", member }] : [];
}

/**
 * The list memberships `command` may end, read when its `execute` event fires:
 * after bpmn-js's own `execute` listeners and before the handler.
 */
export function membershipsAt(
    command: string,
    context: CommandContext,
    diagram: DiagramElements,
): Membership[] {
    switch (command) {
        case "canvas.updateRoot": {
            const root = diagram.root() as CanvasElement;
            return [root, ...(root.children ?? [])].flatMap(membershipsOfElement);
        }
        case "dataStore.updateContainment":
            return contained(context.dataStoreBo);
        case "lane.updateRefs":
            return laneRefs(context);
        case "group.updateRefs":
            return categoryValueRefs(context, diagram);
        default:
            return [
                ...membershipsOfElement(context.shape ?? context.connection),
                ...diagramOf(context.shape, diagram.definitions()),
                ...contained(context.categoryValue),
                ...contained(context.categoryValue?.$parent),
            ];
    }
}
