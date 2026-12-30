import {
    isDerivedReference,
    isModdleElement,
    isType,
    type ModdleElement,
    moddleElements,
    ownAttributeEntries,
    walkContainment,
} from "@miragon/bpmn-modeler-diff/domain";

import { drawnElementOf, isDiType } from "./elementKey";
import { descriptorOf, propertyNames, sameValue, standing, stored } from "./heldProperties";

/*
 * Which drawn elements an outside text creates, changes or removes against the
 * shown diagram, for the user to see. `comparePeerChange` answers another
 * question, how to write the change into the live model, and gives up where
 * the full import must run; this one tells every text apart.
 */

/** Where a removed element was drawn. */
interface RemovedDrawing {
    readonly id: string;
    /** The id of the element whose plane showed it. */
    readonly plane: string;
    readonly bounds: { x: number; y: number; width: number; height: number };
}

/** The ids of drawn elements; an external label counts as its element. */
export interface OutsideChange {
    readonly created: readonly string[];
    readonly changed: readonly string[];
    /** Removed shapes; a removed connection leaves nothing worth pointing at. */
    readonly removed: readonly RemovedDrawing[];
}

export const NOTHING_CHANGED: OutsideChange = { created: [], changed: [], removed: [] };

interface Drawing {
    readonly di: ModdleElement;
    readonly plane: string;
}

interface Indexed {
    readonly elements: ReadonlyMap<string, ModdleElement>;
    /** By the id of the drawn element. */
    readonly drawings: ReadonlyMap<string, Drawing>;
    /** The element that shows one without a drawing: a pool its process, a group its category value. */
    readonly shownThrough: ReadonlyMap<string, string>;
}

function indexed(definitions: ModdleElement): Indexed {
    const elements = new Map<string, ModdleElement>();
    const drawings = new Map<string, Drawing>();
    const shownThrough = new Map<string, string>();
    walkContainment(definitions, (element) => {
        if (isDiType(element.$type)) {
            if (element.$type !== "bpmndi:BPMNPlane") return;
            const plane = drawnElementOf(element)?.id;
            if (typeof plane !== "string") return;
            for (const di of moddleElements(element.planeElement)) {
                const id = drawnElementOf(di)?.id;
                if (typeof id === "string") drawings.set(id, { di, plane });
            }
            return;
        }
        if (typeof element.id !== "string") return;
        elements.set(element.id, element);
        const shows = element.processRef ?? element.categoryValueRef;
        if (isModdleElement(shows) && typeof shows.id === "string") {
            shownThrough.set(shows.id, element.id);
        }
    });
    return { elements, drawings, shownThrough };
}

/** Nothing for a root element: the definitions' own id is no container the user sees. */
const parentIdOf = (element: ModdleElement): unknown =>
    isModdleElement(element.$parent) && element.$parent.$type !== "bpmn:Definitions"
        ? element.$parent.id
        : undefined;

/** An element the comparison meets by itself, so a list that gains or loses it did not change its owner. */
const comparedByItself = (item: unknown, { drawings }: Indexed): boolean =>
    isModdleElement(item) &&
    (standing(item) ||
        isType(item, "bpmn:LaneSet") ||
        (typeof item.id === "string" && drawings.has(item.id)));

function ownValue(element: ModdleElement, name: string, side: Indexed): unknown {
    const value = stored(element, name);
    if (!value || typeof value !== "object" || descriptorOf(element, name)?.isReference) {
        return value;
    }
    if (!Array.isArray(value)) return comparedByItself(value, side) ? undefined : value;
    const own = value.filter((item) => !comparedByItself(item, side));
    return own.length === 0 ? undefined : own;
}

function propertiesDiffer(
    current: ModdleElement,
    next: ModdleElement,
    before: Indexed,
    after: Indexed,
): boolean {
    return propertyNames(current, next).some((name) => {
        const property = descriptorOf(current, name);
        // Connecting an element, or moving it to another lane, changes the connection and the element.
        if (property && isDerivedReference(property)) return false;
        return !sameValue(ownValue(current, name, before), ownValue(next, name, after));
    });
}

// bpmn-js adds the marker attribute, and another writer names its DI otherwise.
const UNSEEN: ReadonlySet<string> = new Set(["id", "isMarkerVisible"]);

/** The DI's own attributes the user sees. */
function drawnAttributes(di: ModdleElement): ReadonlyMap<string, string> {
    return new Map(
        [...ownAttributeEntries(di)]
            .filter(({ property }) => !property?.isReference)
            .filter(({ property, name }) => !UNSEEN.has(property?.ns?.localName ?? name))
            .map(({ name, value }) => [name, value]),
    );
}

/** Colours only the shown diagram has can be a running token simulation's own. */
function takesOtherAttributes(current: ModdleElement, next: ModdleElement): boolean {
    const shown = drawnAttributes(current);
    return [...drawnAttributes(next)].some(([name, value]) => shown.get(name) !== value);
}

type AttributesDiffer = (current: ModdleElement, next: ModdleElement) => boolean;

const drawingDiffers = (
    current: ModdleElement,
    next: ModdleElement,
    attributesDiffer: AttributesDiffer,
): boolean =>
    ["bounds", "waypoint", "label"].some(
        (name) => !sameGeometry(stored(current, name), stored(next, name)),
    ) ||
    Boolean(current.isExpanded) !== Boolean(next.isExpanded) ||
    attributesDiffer(current, next);

/** Equal in place and size; a label has a place only with bounds. */
function sameGeometry(left: unknown, right: unknown): boolean {
    if (Array.isArray(left) && Array.isArray(right)) {
        return (
            left.length === right.length &&
            left.every((point, index) => sameGeometry(point, right[index]))
        );
    }
    if (!isModdleElement(left) || !isModdleElement(right)) return !left === !right;
    if (left.$type === "bpmndi:BPMNLabel") return sameGeometry(left.bounds, right.bounds);
    return ["x", "y", "width", "height"].every((name) => left[name] === right[name]);
}

/** The drawn element that shows `element`: itself, the nearest one above it, or the pool or group it is shown through. */
function shownBy(element: ModdleElement, side: Indexed): string | undefined {
    for (let current: unknown = element; isModdleElement(current); current = current.$parent) {
        if (typeof current.id !== "string") continue;
        if (side.drawings.has(current.id)) return current.id;
        const through = side.shownThrough.get(current.id);
        if (through !== undefined || standing(current)) return through;
    }
    return undefined;
}

interface Difference {
    readonly created: ReadonlySet<string>;
    readonly changed: ReadonlySet<string>;
    /** Every drawing of the first side that the other lacks, a connection's too. */
    readonly gone: ReadonlyMap<string, Drawing>;
}

function differenceBetween(
    shown: ModdleElement,
    incoming: ModdleElement,
    attributesDiffer: AttributesDiffer,
): Difference {
    const [before, after] = [indexed(shown), indexed(incoming)];
    const created = new Set<string>();
    const changed = new Set<string>();
    for (const [id, next] of after.elements) {
        const current = before.elements.get(id);
        const drawing = after.drawings.get(id);
        const drawn = before.drawings.get(id);
        if (drawing && !(current && drawn)) {
            created.add(id);
        } else if (
            current &&
            (current.$type !== next.$type ||
                parentIdOf(current) !== parentIdOf(next) ||
                propertiesDiffer(current, next, before, after) ||
                (drawn && drawing && drawingDiffers(drawn.di, drawing.di, attributesDiffer)))
        ) {
            const owner = shownBy(next, after);
            if (owner !== undefined) changed.add(owner);
        }
    }
    const gone = new Map([...before.drawings].filter(([id]) => !after.drawings.has(id)));
    return { created, changed, gone };
}

/** What `incoming` changes against the definitions the canvas shows; reads both, changes neither. */
export function outsideChangeBetween(shown: ModdleElement, incoming: ModdleElement): OutsideChange {
    const { created, changed, gone } = differenceBetween(shown, incoming, takesOtherAttributes);
    const removed: RemovedDrawing[] = [];
    for (const [id, { di, plane }] of gone) {
        if (!isModdleElement(di.bounds)) continue;
        const { x, y, width, height } = di.bounds as unknown as RemovedDrawing["bounds"];
        removed.push({ id, plane, bounds: { x, y, width, height } });
    }
    return {
        created: [...created],
        changed: [...changed].filter((id) => !created.has(id)),
        removed,
    };
}

/** The drawn elements in which two texts, neither a live diagram, differ, a removed connection included. */
export function differingElements(
    before: ModdleElement,
    after: ModdleElement,
): ReadonlySet<string> {
    const { created, changed, gone } = differenceBetween(
        before,
        after,
        (one, other) => takesOtherAttributes(one, other) || takesOtherAttributes(other, one),
    );
    return new Set([...created, ...changed, ...gone.keys()]);
}
