import {
    idOf,
    type ModdleElement,
    moddleElements,
    walkContainment,
} from "@miragon/bpmn-modeler-diff/domain";

import { isDiType } from "../domain/elementKey";
import { isReference, keyedHolderIn, unkeyedStepKeys } from "../domain/heldProperties";
import {
    actionHoldings,
    type HeldElement,
    type HeldProperty,
    type HistoryStep,
    type HistoryTrim,
    laneMemberKey,
    type PeerAspects,
    type StackAction,
    trimmedHistory,
} from "../domain/undoAcrossPatch";
import {
    dropStackedActions,
    type StackedAction,
    stackedActions,
} from "./upstreamInternals/commandStackInternals";
import { labelPropertyOf } from "./upstreamInternals/labelPropertyInternals";

interface ContextElement {
    readonly id: string;
    readonly type?: string;
    readonly businessObject: { readonly id?: unknown; readonly processRef?: unknown };
    readonly di?: unknown;
    readonly labelTarget?: ContextElement;
    readonly waypoints?: unknown;
    readonly source?: { readonly id: string };
    readonly target?: { readonly id: string };
}

interface ContextModdle {
    readonly $type: string;
    readonly id?: unknown;
    readonly $parent?: ContextModdle;
    readonly bpmnElement?: { readonly id?: unknown };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null;

const isElement = (value: Record<string, unknown>): boolean =>
    typeof value.id === "string" && "businessObject" in value;

const isModdle = (value: Record<string, unknown>): boolean => typeof value.$type === "string";

const isDi = (moddle: ContextModdle): boolean => isDiType(moddle.$type);

/** The id of the element a moddle element belongs to: its own, its DI's element's or its owner's. */
function ownerOf(moddle: ContextModdle | undefined): string | undefined {
    for (let current = moddle; current; current = current.$parent) {
        if (typeof current.bpmnElement?.id === "string") return current.bpmnElement.id;
        if (typeof current.id === "string" && !isDi(current)) return current.id;
    }
    return undefined;
}

/** The business object and, for a pool, the process it brings along. */
const rootsOf = (businessObject: object): ModdleElement[] =>
    [businessObject, (businessObject as { processRef?: unknown }).processRef].filter(
        (root): root is ModdleElement => isObject(root) && isModdle(root),
    );

/** The ids that come and go with an element: its DI's, those of what it contains and a group's category value. */
function idsWith({ businessObject, di }: ContextElement): string[] {
    const ids = [
        idOf(di),
        idOf((businessObject as { categoryValueRef?: unknown })?.categoryValueRef),
    ];
    for (const root of rootsOf(businessObject ?? {})) {
        walkContainment(root, ({ id }) => ids.push(id));
    }
    return ids.filter((id): id is string => id !== undefined);
}

/**
 * A label stands for its target: diagram-js clears a deleted label's
 * `labelTarget`, but the label keeps its target's business object and id. The
 * plane of a collapsed sub-process stands for the sub-process, whose id it
 * derives its own from.
 */
function heldElement(key: string, element: ContextElement): HeldElement {
    const target = element.labelTarget ?? element;
    const ends =
        Array.isArray(target.waypoints) && target.source && target.target
            ? [target.source.id, target.target.id]
            : [];
    const targetId = element.labelTarget?.id ?? element.businessObject?.id;
    const standsFor =
        typeof targetId === "string" &&
        (element.type === "label" || element.id === `${targetId}_plane`);
    return { key, id: standsFor ? targetId : target.id, ends, ids: () => idsWith(target) };
}

// Contexts nest elements in arrays and plain objects (hints, old properties) a few levels deep.
const DEPTH = 6;

/** Every diagram and moddle element a context names, by each top-level key it sits under. */
function heldBy(context: unknown): HeldElement[] {
    const held: HeldElement[] = [];
    // Per key: an element under two keys (a move's old and new parent) counts under both.
    let seen = new Set<unknown>();
    const visit = (value: unknown, key: string, depth: number): void => {
        if (!isObject(value) || seen.has(value) || depth > DEPTH) return;
        seen.add(value);
        if (isElement(value)) {
            held.push(heldElement(key, value as unknown as ContextElement));
        } else if (isModdle(value)) {
            const owner = ownerOf(value as unknown as ContextModdle);
            if (owner !== undefined) held.push({ key, id: owner, ends: [] });
        } else if (Array.isArray(value)) {
            for (const item of value) visit(item, key, depth + 1);
        } else if ([Object.prototype, null].includes(Object.getPrototypeOf(value))) {
            for (const child of Object.values(value)) visit(child, key, depth + 1);
        }
    };
    if (isObject(context)) {
        for (const [key, value] of Object.entries(context)) {
            seen = new Set();
            visit(value, key, 0);
        }
    }
    return held;
}

const localName = (key: string): string => key.slice(key.indexOf(":") + 1);

function businessObjectOf(element: unknown): ContextModdle | undefined {
    if (!isObject(element)) return undefined;
    const businessObject = (element as { businessObject?: unknown }).businessObject;
    return isObject(businessObject) ? (businessObject as unknown as ContextModdle) : undefined;
}

/**
 * The owner of a moddle element whose `$parent` chain reaches no id, found
 * where the command's element holds it (a participant's process included);
 * the element itself when it no longer holds it.
 */
function holderOf(
    moddle: ContextModdle,
    businessObject: ContextModdle | undefined,
): string | undefined {
    if (!businessObject) return undefined;
    const holder = keyedHolderIn(rootsOf(businessObject), moddle);
    return typeof holder?.id === "string" ? holder.id : undefined;
}

interface LaneUpdate {
    readonly flowNode: ContextModdle;
    readonly remove: readonly ContextModdle[];
    readonly add: readonly ContextModdle[];
}

/** The memberships a lane update takes back, or gives again, one by one. */
const laneMembersOf = (updates: readonly LaneUpdate[]): HeldProperty[] =>
    updates.flatMap(({ flowNode, remove, add }) =>
        [...remove, ...add].flatMap(({ id }) =>
            typeof id === "string" && typeof flowNode.id === "string"
                ? [{ owner: id, key: laneMemberKey(flowNode.id), di: false }]
                : [],
        ),
    );

/** The ids a command gives to or takes from an element, which names it by only one of them. */
function idsGiven(context: unknown): HeldElement[] {
    if (!isObject(context)) return [];
    const { id, properties, oldProperties } = context;
    return [id, ...[properties, oldProperties].map((values) => isObject(values) && values.id)]
        .filter((given): given is string => typeof given === "string")
        .map((given) => ({ key: "id", id: given, ends: [] }));
}

/** The properties a command stores an old and a new value of. */
function propertiesOf(command: string, context: unknown): HeldProperty[] {
    if (!isObject(context)) return [];
    if (command === "lane.updateRefs") {
        return laneMembersOf((context.updates ?? []) as readonly LaneUpdate[]);
    }
    const keys = isObject(context.properties) ? Object.keys(context.properties) : [];
    const businessObject = businessObjectOf(context.element);
    const owner = ownerOf(businessObject);
    if (command === "element.updateLabel") {
        const label = businessObject && labelPropertyOf(businessObject as never);
        return label ? [{ ...label, di: false }] : [];
    }
    if (command === "element.updateModdleProperties" && isObject(context.moddleElement)) {
        const moddle = context.moddleElement as unknown as ContextModdle;
        const di = isDi(moddle);
        const moddleOwner = di
            ? owner
            : (ownerOf(moddle) ?? holderOf(moddle, businessObject) ?? owner);
        if (moddleOwner === undefined) return [];
        if (di || typeof moddle.id === "string") {
            return keys.map((key) => ({ owner: moddleOwner, key: localName(key), di }));
        }
        return [...new Set(keys.flatMap((key) => unkeyedStepKeys(moddle.$type, key)))].map(
            (key) => ({ owner: moddleOwner, key, di }),
        );
    }
    if (owner === undefined) return [];
    return keys.map((key) => ({ owner, key: localName(key), di: key === "di" }));
}

/** The ids of the elements only the old or only the new value of a command's properties contains. */
function idsBrought(context: unknown): string[] {
    if (!isObject(context) || !isObject(context.properties)) return [];
    const holder = context.moddleElement ?? businessObjectOf(context.element);
    const old = isObject(context.oldProperties) ? context.oldProperties : {};
    const ids: string[] = [];
    for (const [name, value] of Object.entries(context.properties)) {
        if (isReference(holder, name)) continue;
        const [after, before] = [
            moddleElements([value].flat()),
            moddleElements([old[name]].flat()),
        ];
        const onOneSide = [
            ...after.filter((element) => !before.includes(element)),
            ...before.filter((element) => !after.includes(element)),
        ];
        for (const element of onOneSide) {
            walkContainment(element, ({ id }) => {
                if (typeof id === "string") ids.push(id);
            });
        }
    }
    return ids;
}

function stackActionOf({ command, context }: StackedAction): StackAction {
    return {
        command,
        held: [...heldBy(context), ...idsGiven(context)],
        properties: propertiesOf(command, context),
        brought: () => idsBrought(context),
    };
}

/** The history as undo steps: consecutive actions of one step id, oldest first. */
function stepsOf(
    actions: readonly StackedAction[],
    undoable: number,
): { readonly step: HistoryStep; readonly size: number }[] {
    const steps: {
        holdings: ReturnType<typeof actionHoldings>[];
        undoable: boolean;
        size: number;
    }[] = [];
    actions.forEach((action, index) => {
        const last = steps.at(-1);
        const holdings = actionHoldings(stackActionOf(action));
        if (last && actions[index - 1].step === action.step) {
            last.holdings.push(holdings);
            last.size++;
        } else {
            steps.push({ holdings: [holdings], undoable: index < undoable, size: 1 });
        }
    });
    return steps.map(({ size, ...step }) => ({ step, size }));
}

/**
 * Drops the undo and redo steps of `commandStack` that hold something the
 * peer's change touched, as `trimmedHistory` decides, without an event.
 *
 * @returns The steps dropped on each side.
 * @throws {Error} When diagram-js keeps its history otherwise than this reads it.
 */
export function keepUndoAcross(commandStack: unknown, peer: PeerAspects): HistoryTrim {
    const { actions, undoable } = stackedActions(commandStack);
    const steps = stepsOf(actions, undoable);
    const trim = trimmedHistory(
        steps.map(({ step }) => step),
        peer,
    );
    const undoSteps = steps.filter(({ step }) => step.undoable);
    const redoSteps = steps.filter(({ step }) => !step.undoable);
    const sizeOf = (list: typeof steps) => list.reduce((sum, { size }) => sum + size, 0);
    dropStackedActions(
        commandStack,
        sizeOf(undoSteps.slice(0, trim.dropUndo)),
        sizeOf(redoSteps.slice(redoSteps.length - trim.dropRedo)),
    );
    return trim;
}
