import {
    idsOf,
    isModdleElement,
    isNamespaceDeclaration,
    isType,
    type ModdleElement,
    type ModdlePropertyDescriptor,
} from "@miragon/bpmn-modeler-diff/domain";

import { isDiType, keyOf } from "./elementKey";

/*
 * What an element holds but the canvas does not draw: every typed property and
 * foreign attribute of an element with a key, compared as the serializer
 * writes it and taken from the incoming text generically, not one listed
 * property after another. Whether a change is drawn after all is left to the
 * canvas patch, which renders the elements that show it.
 */

/**
 * An incoming value as the live definitions take it: a live element in place
 * of an incoming one with the same key, a copy of one without a key.
 */
export type TakenValue<E = ModdleElement> =
    | string
    | number
    | boolean
    | undefined
    | readonly TakenValue<E>[]
    | {
          readonly kind: "live";
          readonly element: E;
          /** The value contains it, so it moves under the new owner; else the value references it. */
          readonly contained: boolean;
      }
    | {
          readonly kind: "copy";
          readonly type: string;
          readonly properties: Readonly<Record<string, TakenValue<E>>>;
          readonly attrs: Readonly<Record<string, string>>;
      };

/** Whether a taken value is a list, which `Array.isArray` does not narrow to for a readonly one. */
export const isTakenList = <E>(value: TakenValue<E>): value is readonly TakenValue<E>[] =>
    Array.isArray(value);

/** A property key an undo step can hold, as it names it: `bpmn:Documentation.text` inside an element without an id. */
interface HeldKey<E = ModdleElement> {
    readonly owner: E;
    readonly key: string;
}

/** A property the import does not read to build the canvas, set to the incoming value. */
export interface HeldPropertyEdit<E = ModdleElement> {
    readonly kind: "property";
    readonly element: E;
    /** The descriptor's name, or the qualified name of an attribute no descriptor types. */
    readonly property: string;
    readonly attribute: boolean;
    readonly value: TakenValue<E>;
    /** The element and those above it, up to the one the canvas shows it with. */
    readonly owners: readonly E[];
    /** The text says the same: the reference moves on to the element that took its target's place. */
    readonly repointed: boolean;
    /** Every key the change touches, those of the lists that hold the element included. */
    readonly keys: readonly HeldKey<E>[];
}

/*
 * What bpmn-js's import reads, besides each element's own drawing, to build
 * the canvas: the elements it draws and their containers, the ends of a
 * connection, a host, a participant's process, lane membership and a group's
 * label. A property elsewhere that another element's drawing reads (a
 * gateway's `default`) is a reference, whose old and new target the canvas
 * patch renders.
 */
const IMPORT_READS: ReadonlySet<string> = new Set([
    "artifacts",
    "attachedToRef",
    "categoryValueRef",
    "childLaneSet",
    "conversationLinks",
    "conversations",
    "dataInputAssociations",
    "dataInputs",
    "dataOutputAssociations",
    "dataOutputs",
    "diagrams",
    "flowElements",
    "flowNodeRef",
    "ioSpecification",
    "lanes",
    "laneSets",
    "messageFlows",
    "participants",
    "processRef",
    "rootElements",
    "sourceRef",
    "targetRef",
]);

/** Of those, the references of one drawn element: a change draws that element anew and no other. */
const REDRAWING_REFERENCES: ReadonlySet<string> = new Set([
    "attachedToRef",
    "categoryValueRef",
    "processRef",
    "sourceRef",
    "targetRef",
]);

// The elements the canvas shows by themselves; anything else it shows with the element that holds it.
const STANDING_TYPES: readonly string[] = [
    "bpmn:FlowElement",
    "bpmn:RootElement",
    "bpmn:Artifact",
    "bpmn:Participant",
    "bpmn:Lane",
    "bpmn:MessageFlow",
    "bpmn:Definitions",
];

// A generic element keeps its body and its children under these.
const GENERIC_CONTENT: ReadonlySet<string> = new Set(["$body", "$children"]);

/** The key of an attribute no descriptor types, apart from the descriptor's names. */
const ATTRIBUTE = "@";

const localName = (name: string): string => name.slice(name.indexOf(":") + 1);

/** The held properties a peer's text changes, pair by pair of elements with a key. */
export class HeldProperties {
    readonly found: HeldPropertyEdit[] = [];
    /** The ids of the changed elements and of the elements above them that show them. */
    readonly touched = new Set<string>();
    /** The keys of the elements a changed reference has the import draw elsewhere. */
    readonly redrawn = new Set<string>();

    /**
     * @param twins The element each incoming key stands for.
     * @param replaced Whether a live element makes way for another one with
     *   its key, so a reference the text left alone may name the old one.
     */
    constructor(
        private readonly twins: ReadonlyMap<string, ModdleElement>,
        private readonly replaced: boolean,
    ) {}

    /** Every typed property of an incoming element without a live twin, or why the live definitions cannot take one. */
    contentOf(key: string, next: ModdleElement): Readonly<Record<string, TakenValue>> | string {
        return refusingUntakeable(key, () => this.contentTaken(next));
    }

    /**
     * Finds every property of the pair whose value differs, but its id, name
     * and the `listed` ones, and takes the incoming value; refuses one the
     * import reads or the live definitions cannot take.
     */
    compare(
        key: string,
        current: ModdleElement,
        next: ModdleElement,
        listed: ReadonlySet<string>,
    ): string | undefined {
        // The canvas patch compares DI by its geometry; the export check sees the rest of it.
        if (isDiType(next.$type) || next.$descriptor.isGeneric) return undefined;
        for (const name of propertyNames(current, next)) {
            if (compared(name, listed)) continue;
            const property = descriptorOf(current, name);
            const [before, after] = [stored(current, name), stored(next, name)];
            const same = sameValue(before, after);
            if (same && !this.namesReplaced(before)) continue;
            const attribute = name.startsWith(ATTRIBUTE);
            const shown = attribute ? name.slice(ATTRIBUTE.length) : name;
            if (!same && IMPORT_READS.has(localName(shown))) {
                if (REDRAWING_REFERENCES.has(localName(shown))) this.redrawn.add(key);
                // An element with a key is compared, and drawn, by itself.
                else if (property?.isReference || ![before, after].every(noneOrKeyed)) {
                    return `${key}.${shown} changes what the import draws`;
                }
            }
            const value = refusingUntakeable(`${key}.${shown}`, () => [
                this.taken(after, property),
            ]);
            if (typeof value === "string") return value;
            const owners = ownersOf(current);
            // A value that holds a reference is taken as a copy, so a step inside the old one is stale.
            const repointed = same && Boolean(property?.isReference);
            this.found.push({
                kind: "property",
                element: current,
                property: shown,
                attribute,
                value: value[0],
                owners,
                repointed,
                keys: repointed
                    ? []
                    : [
                          ...heldKeysOf(current, shown, before, after),
                          ...holdingListKeys(current, owners.at(-1)!),
                      ],
            });
            if (repointed) continue;
            for (const owner of owners) {
                if (typeof owner.id === "string") this.touched.add(owner.id);
            }
        }
        return undefined;
    }

    /** Whether a live value names an element that makes way for another one with its key. */
    private namesReplaced(value: unknown): boolean {
        if (!this.replaced) return false;
        if (Array.isArray(value)) return value.some((item) => this.namesReplaced(item));
        if (!isModdleElement(value)) return false;
        const key = keyOf(value);
        if (key !== undefined) return this.twins.get(key) !== value;
        return serializedNames(value).some((name) => this.namesReplaced(stored(value, name)));
    }

    private contentTaken(element: ModdleElement): Record<string, TakenValue> {
        const content: Record<string, TakenValue> = {};
        for (const name of serializedNames(element)) {
            if (name.startsWith(ATTRIBUTE)) continue;
            content[name] = this.taken(element[name], descriptorOf(element, name));
        }
        return content;
    }

    private taken(value: unknown, property: ModdlePropertyDescriptor | undefined): TakenValue {
        if (Array.isArray(value)) return value.map((item) => this.taken(item, property));
        if (!isModdleElement(value)) return value as TakenValue;
        const key = keyOf(value);
        if (key !== undefined) {
            const element = this.twins.get(key);
            if (!element) throw new Untakeable(`names ${key}, which the diagram lacks`);
            return { kind: "live", element, contained: !property?.isReference };
        }
        if (property?.isReference) throw new Untakeable("names an element without an id");
        if (value.$descriptor.isGeneric) {
            throw new Untakeable(`holds ${value.$type}, which no package types`);
        }
        return {
            kind: "copy",
            type: value.$type,
            properties: this.contentTaken(value),
            attrs: { ...value.$attrs },
        };
    }
}

/** Whether another comparison covers the property: the id, the name, a list of elements with keys, a namespace. */
function compared(name: string, listed: ReadonlySet<string>): boolean {
    if (name === "id" || name === "name" || listed.has(name)) return true;
    // The serializer declares the namespaces it writes; the export check sees the rest.
    return name.startsWith(ATTRIBUTE) && isNamespaceDeclaration(name.slice(ATTRIBUTE.length));
}

/** A value the live definitions cannot take as it is; the full import runs instead. */
class Untakeable extends Error {}

function refusingUntakeable<T>(subject: string, take: () => T): T | string {
    try {
        return take();
    } catch (error) {
        if (error instanceof Untakeable) return `${subject} ${error.message}`;
        throw error;
    }
}

const noneOrKeyed = (value: unknown): boolean =>
    value === undefined || (isModdleElement(value) && keyOf(value) !== undefined);

interface DescribedElement {
    readonly $descriptor: { readonly propertiesByName?: Record<string, ModdlePropertyDescriptor> };
}

/** The descriptor's property under one of `propertyNames`; none for an attribute no descriptor types. */
export function descriptorOf(
    element: ModdleElement,
    name: string,
): ModdlePropertyDescriptor | undefined {
    if (name.startsWith(ATTRIBUTE)) return undefined;
    return (element as unknown as DescribedElement).$descriptor.propertiesByName?.[name];
}

/** Whether `element` refers to what it holds as `name`, by its type, and does not contain it. */
export const isReference = (element: unknown, name: string): boolean =>
    isModdleElement(element) && Boolean(descriptorOf(element, name)?.isReference);

/** The ids of the elements `element` itself refers to. */
export function referencedIds(element: ModdleElement): string[] {
    return (element.$descriptor.properties ?? [])
        .filter(({ isReference, isVirtual }) => isReference && !isVirtual)
        .flatMap(({ name }) => idsOf([element[name]].flat()));
}

/** The names the serializer writes of an element: its typed properties, a generic one's content, and its attributes. */
function serializedNames(element: ModdleElement): string[] {
    // moddle defines a resolved reference as a property `Object.keys` does not list.
    const own = element.$descriptor.isGeneric
        ? Object.keys(element).filter((name) => !name.startsWith("$") || GENERIC_CONTENT.has(name))
        : (element.$descriptor.properties ?? [])
              .filter(
                  (property) =>
                      !property.isVirtual &&
                      Object.prototype.hasOwnProperty.call(element, property.name),
              )
              .map((property) => property.name);
    return [...own, ...Object.keys(element.$attrs ?? {}).map((name) => ATTRIBUTE + name)];
}

/** The names the serializer writes of either element. */
export function propertyNames(current: ModdleElement, next: ModdleElement): string[] {
    return [...new Set([...serializedNames(current), ...serializedNames(next)])];
}

/** A value as the serializer writes it: none for an unset, default or empty one. */
export function stored(element: ModdleElement, name: string): unknown {
    if (name.startsWith(ATTRIBUTE)) return element.$attrs?.[name.slice(ATTRIBUTE.length)];
    if (!Object.prototype.hasOwnProperty.call(element, name)) return undefined;
    const value = element[name];
    if (value === descriptorOf(element, name)?.default) return undefined;
    return Array.isArray(value) && value.length === 0 ? undefined : value;
}

/** Equal as written: elements with keys by key, elements without by type and content. */
export function sameValue(left: unknown, right: unknown): boolean {
    if (left === right) return true;
    if (Array.isArray(left) || Array.isArray(right)) {
        return (
            Array.isArray(left) &&
            Array.isArray(right) &&
            left.length === right.length &&
            left.every((item, index) => sameValue(item, right[index]))
        );
    }
    if (!isModdleElement(left) || !isModdleElement(right)) return false;
    const [leftKey, rightKey] = [keyOf(left), keyOf(right)];
    if (leftKey !== undefined || rightKey !== undefined) return leftKey === rightKey;
    return (
        left.$type === right.$type &&
        propertyNames(left, right).every((name) =>
            sameValue(stored(left, name), stored(right, name)),
        )
    );
}

/** Whether the canvas can show the element by itself. BPMN types an event definition as a root element, though an event holds it. */
export const standing = (element: ModdleElement): boolean =>
    STANDING_TYPES.some((type) => isType(element, type)) &&
    !isType(element, "bpmn:EventDefinition");

/** The element and every one with a key above it, up to the first the canvas shows by itself. */
function ownersOf(element: ModdleElement): ModdleElement[] {
    const owners = [element];
    let current = element;
    while (!standing(current) && isModdleElement(current.$parent)) {
        current = current.$parent;
        if (keyOf(current) !== undefined) owners.push(current);
    }
    return owners;
}

/** The nearest element with an id at or above `element`, as an undo step names an owner. */
function keyedOwnerOf(element: ModdleElement): ModdleElement | undefined {
    for (let current: unknown = element; isModdleElement(current); current = current.$parent) {
        if (typeof current.id === "string") return current;
    }
    return undefined;
}

/** `key` of `holder`, as an undo step names it: by type below an element with an id. */
function heldKey(holder: ModdleElement, key: string): HeldKey | undefined {
    const owner = keyedOwnerOf(holder);
    if (!owner) return undefined;
    return {
        owner,
        key: owner === holder ? localName(key) : unkeyedStepKeys(holder.$type, key)[0]!,
    };
}

/** The elements without a key a value holds, through those without a key only. */
function unkeyedWithin(value: unknown, found: ModdleElement[] = []): ModdleElement[] {
    if (Array.isArray(value)) {
        for (const item of value) unkeyedWithin(item, found);
    } else if (isModdleElement(value) && keyOf(value) === undefined) {
        found.push(value);
        for (const name of serializedNames(value)) unkeyedWithin(stored(value, name), found);
    }
    return found;
}

/**
 * The keys an undo step holds a property of an element without an id by,
 * under the nearest element with one: the property by the element's type, and
 * the type alone, which a peer's change that replaces the element names.
 */
export const unkeyedStepKeys = (type: string, key: string): string[] => [
    `${type}.${localName(key)}`,
    type,
];

/**
 * The property itself, and the type of every element without a key it held
 * or holds: the patch puts a copy in place of each, so every step inside one
 * (an attribute a redo would add included) is stale, and the old and new
 * elements cannot be paired.
 */
function heldKeysOf(
    element: ModdleElement,
    name: string,
    before: unknown,
    after: unknown,
): HeldKey[] {
    const keys = [{ owner: element, key: localName(name) }];
    for (const holder of [...unkeyedWithin(before), ...unkeyedWithin(after)]) {
        if (!keys.some(({ key }) => key === holder.$type)) {
            keys.push({ owner: element, key: holder.$type });
        }
    }
    return keys;
}

/** The elements `root` contains, not those it references, each with the nearest element with an id at or above it. */
function* containedIn(
    root: ModdleElement,
    keyed: ModdleElement | undefined = undefined,
): Generator<{ readonly element: ModdleElement; readonly keyed: ModdleElement | undefined }> {
    const owner = typeof root.id === "string" ? root : keyed;
    yield { element: root, keyed: owner };
    for (const name of serializedNames(root)) {
        if (descriptorOf(root, name)?.isReference) continue;
        const value = stored(root, name);
        for (const child of Array.isArray(value) ? value : [value]) {
            if (isModdleElement(child)) yield* containedIn(child, owner);
        }
    }
}

/**
 * The nearest element with an id that holds `target` inside `roots`, found
 * by what each contains: the properties panel and the script editor create
 * elements without a `$parent`, so walking up from one finds no owner.
 */
export function keyedHolderIn(
    roots: readonly ModdleElement[],
    target: unknown,
): ModdleElement | undefined {
    for (const root of roots) {
        for (const { element, keyed } of containedIn(root)) {
            if (element === target) return keyed;
        }
    }
    return undefined;
}

/** The key of each list or property that holds `element`, up to `top`. */
function holdingListKeys(element: ModdleElement, top: ModdleElement): HeldKey[] {
    const keys: HeldKey[] = [];
    for (let child = element; child !== top && isModdleElement(child.$parent);) {
        const parent = child.$parent;
        const name = Object.keys(parent).find((candidate) => {
            const value = parent[candidate];
            return value === child || (Array.isArray(value) && value.includes(child));
        });
        const key = name === undefined ? undefined : heldKey(parent, name);
        if (key) keys.push(key);
        child = parent;
    }
    return keys;
}
