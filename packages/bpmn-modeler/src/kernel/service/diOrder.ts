import { getDi } from "bpmn-js/lib/util/ModelUtil";
import { selfAndAllChildren } from "diagram-js/lib/util/Elements";

import { diOrderOnExport } from "../domain/diOrder";
import { replacedShapesOf, SHAPE_REPLACED } from "./upstreamInternals/diOrderingInternals";

const DEFAULT_PRIORITY = 1000;
// Where bpmn-js's own ordering listens.
const ORDER_ON_SAVE = 2000;

// A moddle property, not a DI name.
const PLANE_ELEMENT = "planeElement";

interface Plane {
    get(name: typeof PLANE_ELEMENT): readonly object[];
    set(name: typeof PLANE_ELEMENT, value: readonly object[]): void;
}

interface CanvasElement {
    readonly parent?: CanvasElement;
    readonly host?: CanvasElement;
    readonly labelTarget?: unknown;
}

interface DiEventBus {
    on(event: string, priority: number, listener: (event: { context?: unknown }) => void): void;
}

interface DiCanvas {
    getRootElements(): CanvasElement[];
}

const diOf = (element: CanvasElement) => getDi(element as never) as object;

/** A root's DI-bearing elements by their DI: no labels, which share their element's DI. */
function elementsByDi(root: CanvasElement): Map<object, CanvasElement> {
    const elements = (selfAndAllChildren([root as never], false) as CanvasElement[]).filter(
        (element) => element !== root && !element.labelTarget,
    );
    return new Map(elements.map((element) => [diOf(element), element]));
}

/** The DI of the container and the host an element's DI must come after. */
const containerAndHostDi = ({ parent, host }: CanvasElement): readonly object[] =>
    [parent, host].filter((element) => element !== undefined).map(diOf);

/** Writes each plane in the DI order the file had, not in bpmn-js's canvas order. */
export class FileDiOrdering {
    static readonly $inject = ["eventBus", "canvas"];

    private remembered = new WeakMap<object, readonly object[]>();
    private replaced = new WeakMap<object, object>();
    private followedOnOpen = new WeakMap<object, readonly object[]>();

    constructor(
        eventBus: DiEventBus,
        private readonly canvas: DiCanvas,
    ) {
        eventBus.on("import.done", DEFAULT_PRIORITY, () => this.rememberFileOrder());
        // Fires once per replace: a redo puts the same new shape back.
        eventBus.on(SHAPE_REPLACED, DEFAULT_PRIORITY, ({ context }) => {
            const shapes = replacedShapesOf(context);
            if (shapes) this.replaced.set(diOf(shapes.newShape), diOf(shapes.oldShape));
        });
        eventBus.on("saveXML.start", ORDER_ON_SAVE, () => this.order());
    }

    /**
     * Takes each plane's order as the file's, with each DI's container and host:
     * on `import.done`, and from a canvas patch, which put the incoming text's
     * order into the planes and fires no `import.done`.
     */
    rememberFileOrder(): void {
        for (const root of this.canvas.getRootElements()) {
            const plane = diOf(root) as Plane;
            this.remembered.set(plane, [...plane.get(PLANE_ELEMENT)]);
            for (const [di, element] of elementsByDi(root)) {
                this.followedOnOpen.set(di, containerAndHostDi(element));
            }
        }
    }

    private order(): void {
        for (const root of this.canvas.getRootElements()) {
            const plane = diOf(root) as Plane;
            const elementOf = elementsByDi(root);
            const { remembered, written } = diOrderOnExport(this.remembered.get(plane) ?? [], {
                canvasOrder: [...elementOf.keys()],
                mustFollow: (di) => containerAndHostDi(elementOf.get(di)!),
                replaced: (di) => this.replaced.get(di),
                followedOnOpen: (di) => this.followedOnOpen.get(di) ?? [],
            });
            this.remembered.set(plane, remembered);
            plane.set(PLANE_ELEMENT, [...written]);
        }
    }
}
