/**
 * Typed adapter around four bpmn-js 18.33 behaviours that lose a reference on
 * undo or redo:
 * - the revert of `connection.reconnect` in `BpmnUpdater` deletes the new
 *   source's `default` whenever the moved flow was the old source's, so the
 *   redo of a gateway's type change finds none to keep;
 * - `DataInputAssociationBehavior` points an association at a placeholder
 *   `bpmn:Property` of its target, which it creates with a new id each time and
 *   removes from a target no other association uses it in;
 * - `SubProcessPlaneBehavior` takes the plane of a replaced collapsed
 *   sub-process off the canvas before `shape.delete` looks for it, so the undo
 *   draws an empty one;
 * - `BpmnUpdater.updateParent` leaves a data store in a collaboration to
 *   `DataStoreBehavior`, which never runs on an undo: a deleted or moved one
 *   stays out of its process.
 * The upstream-shape test pins each.
 */

import { getDi, is } from "bpmn-js/lib/util/ModelUtil";

import { indexAt, type ListPlace, placeIn } from "../../domain/listPlace";

interface Moddle {
    readonly $type?: string;
    readonly $parent?: Moddle | null;
    readonly name?: string;
    default?: unknown;
    targetRef?: unknown;
    properties?: Moddle[];
}

interface DrawnElement {
    readonly businessObject: Moddle;
}

interface DrawnConnection extends DrawnElement {
    readonly target?: DrawnElement | null;
}

/** The new source of a `connection.reconnect`. */
export const newSourceOf = (context: { readonly newSource?: DrawnElement }): Moddle | undefined =>
    context.newSource?.businessObject;

/** The commands after which bpmn-js points a data input association at its target anew. */
export const TARGET_PROPERTY_COMMANDS = [
    "connection.create",
    "connection.delete",
    "connection.move",
    "connection.reconnect",
] as const;

const PLACEHOLDER_NAME = "__targetRef_placeholder";

interface AssociationContext {
    readonly connection?: DrawnConnection;
    /** Of a create, or of a delete once it ran. */
    readonly target?: DrawnElement | null;
    readonly oldTarget?: DrawnElement | null;
    readonly newTarget?: DrawnElement | null;
}

interface HeldPlaceholder {
    readonly owner: Moddle;
    readonly place: ListPlace<Moddle> | undefined;
    readonly property: Moddle | undefined;
}

/** What a data input association points at, and the placeholder of each target its command has. */
export interface AssociationTargets {
    readonly targetRef: unknown;
    readonly placeholders: readonly HeldPlaceholder[];
}

const associationOf = ({ connection }: AssociationContext): Moddle | undefined =>
    is(connection?.businessObject as never, "bpmn:DataInputAssociation")
        ? connection!.businessObject
        : undefined;

const placeholderOf = (owner: Moddle): Moddle | undefined =>
    owner.properties?.find(({ name }) => name === PLACEHOLDER_NAME);

/** The targets of a command's data input association as they are now; `undefined` for another command. */
export function associationTargetsOf(context: AssociationContext): AssociationTargets | undefined {
    const association = associationOf(context);
    if (!association) return undefined;
    const { connection, target, oldTarget, newTarget } = context;
    const owners = new Set(
        [connection!.target, target, oldTarget, newTarget].flatMap((end) =>
            end ? [end.businessObject] : [],
        ),
    );
    return {
        targetRef: association.targetRef,
        placeholders: [...owners].map((owner) => {
            const property = placeholderOf(owner);
            return { owner, property, place: property && placeIn(owner.properties!, property) };
        }),
    };
}

/** Gives the association of `context` and its targets back what they had, in place of what bpmn-js just made. */
export function giveTargetsBack(context: AssociationContext, wanted: AssociationTargets): void {
    const association = associationOf(context)!;
    association.targetRef = wanted.targetRef;
    for (const { owner, property, place } of wanted.placeholders) {
        const made = placeholderOf(owner);
        if (made === property) continue;
        const properties = (owner.properties ??= []);
        if (made) properties.splice(properties.indexOf(made), 1);
        if (property && place) properties.splice(indexAt(properties, place), 0, property);
    }
}

/** The plane bpmn-js took off the canvas in a `shape.replace`, by the shape it belongs to. */
export function detachedPlaneOf(context: {
    readonly oldShape?: object;
    readonly oldRoot?: object;
}): readonly [shape: object, plane: object] | undefined {
    return context.oldShape && context.oldRoot ? [context.oldShape, context.oldRoot] : undefined;
}

/** The context of a `shape.delete`: `newRootElement` is the plane its undo draws again. */
export interface DeletedShapeContext {
    readonly shape?: object;
    newRootElement?: object;
}

interface DataStoreParents {
    readonly dataStore: Moddle;
    readonly process: Moddle;
    readonly di: object;
    readonly plane: object;
}

/** The process and the plane that hold the data store a command deletes or moves. */
export function dataStoreParentsOf(context: {
    readonly shape?: DrawnElement;
}): DataStoreParents | undefined {
    const dataStore = context.shape?.businessObject;
    if (!is(dataStore as never, "bpmn:DataStoreReference") || !dataStore?.$parent) return undefined;
    const di = getDi(context.shape as never) as unknown as { readonly $parent: object };
    return { dataStore, process: dataStore.$parent, di, plane: di.$parent };
}

/** The `BpmnUpdater` members that write an element's parents; a no-op for the ones it has. */
export interface ParentUpdater {
    updateSemanticParent(businessObject: object, parent: object): void;
    updateDiParent(di: object, parent: object): void;
}
