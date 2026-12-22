import { getDi } from "bpmn-js/lib/util/ModelUtil";

import { isBareElement } from "../domain/minimalWrites";

interface Box {
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    readonly height?: number;
    readonly waypoints?: readonly { readonly x: number; readonly y: number }[];
}

interface CanvasElement extends Box {
    readonly type?: string;
    readonly label?: CanvasElement;
    readonly labelTarget?: CanvasElement;
}

interface LabelDi {
    bounds?: object;
}

interface TargetDi {
    label?: LabelDi;
    set(property: "label", value: LabelDi | undefined): void;
}

interface OriginEventBus {
    on(
        event: string,
        priority: number,
        listener: (event: {
            readonly context?: {
                readonly shape?: CanvasElement;
                readonly connection?: CanvasElement;
                readonly element?: CanvasElement;
                /** Of a deleted label, which diagram-js detached from it by now. */
                readonly labelTarget?: CanvasElement;
            };
        }) => void,
    ): void;
}

interface Origin {
    readonly place: string;
    /** The file had a label element, such as a coloured one, without bounds. */
    readonly hadLabel: boolean;
}

const DEFAULT_PRIORITY = 1000;

const pointsOf = ({ waypoints, x, y, width, height }: Box) =>
    waypoints ? waypoints.map((point) => [point.x, point.y]) : [x, y, width, height];

/** A label's place against its target, which the import works out from the target alone. */
const placeOf = (label: CanvasElement, target: CanvasElement): string =>
    JSON.stringify([pointsOf(label), pointsOf(target)]);

const labelDiOf = (label: CanvasElement) => getDi(label as never) as unknown as TargetDi;

/**
 * Where the external labels stood that the file gives no bounds. bpmn-js writes
 * a label's bounds on every change of its shape, an undo's too; one that is
 * back at its origin needs none, as the import places it there.
 */
export class LabelOrigins {
    private readonly origins = new WeakMap<CanvasElement, Origin>();
    /** The bounds written for these labels; a delete and its undo keep the object. */
    private readonly written = new WeakSet<object>();
    /** The labels an open step reached: only its first command finds them at their origin. */
    private readonly reached = new Set<CanvasElement>();

    constructor(eventBus: OriginEventBus) {
        eventBus.on("commandStack.execute", DEFAULT_PRIORITY, ({ context }) => {
            const element = context?.shape ?? context?.connection ?? context?.element;
            const label = element?.type === "label" ? element : element?.label;
            if (label) this.reach(label, label.labelTarget ?? context?.labelTarget);
        });
        eventBus.on("commandStack.changed", DEFAULT_PRIORITY, () => this.reached.clear());
    }

    private reach(label: CanvasElement, target: CanvasElement | undefined): void {
        if (this.reached.has(label)) return;
        this.reached.add(label);
        if (!target) return;
        const di = labelDiOf(label);
        if (di.label?.bounds) return;
        this.origins.set(label, {
            place: placeOf(label, target),
            hadLabel: di.label !== undefined,
        });
    }

    /** Leaves `label` without bounds at its origin, else writes them with `write`. */
    settle(label: CanvasElement, write: () => void): void {
        if (this.release(label)) return;
        const bare = this.origins.has(label) && !labelDiOf(label).label?.bounds;
        write();
        const bounds = labelDiOf(label).label?.bounds;
        if (bare && bounds) this.written.add(bounds);
    }

    /** Takes back the bounds written for `label` when it is at its origin; @returns Whether it is. */
    private release(label: CanvasElement): boolean {
        const origin = this.origins.get(label);
        if (!origin || !label.labelTarget) return false;
        if (placeOf(label, label.labelTarget) !== origin.place) return false;
        const di = labelDiOf(label);
        const bounds = di.label?.bounds;
        // Bounds from elsewhere, such as a peer's text, stay.
        if (bounds && !this.written.has(bounds)) return false;
        if (!di.label) return true;
        delete di.label.bounds;
        if (!origin.hadLabel && isBareElement(di.label)) di.set("label", undefined);
        return true;
    }
}
