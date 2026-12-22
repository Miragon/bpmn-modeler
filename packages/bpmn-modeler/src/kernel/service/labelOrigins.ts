import { getDi } from "bpmn-js/lib/util/ModelUtil";

import { isBareElement } from "../domain/minimalWrites";
import { labelReachedBy } from "./upstreamInternals/bpmnUpdaterInternals";

interface Box {
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    readonly height?: number;
    readonly waypoints?: readonly { readonly x: number; readonly y: number }[];
}

interface CanvasElement extends Box {
    readonly parent?: object | null;
    readonly labelTarget?: CanvasElement | null;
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
        listener: (event: { readonly context?: Parameters<typeof labelReachedBy>[0] }) => void,
    ): void;
}

interface Origin {
    readonly place: string;
    /** The file had a label element, such as a coloured one, without bounds. */
    readonly hadLabel: boolean;
}

/** An element without label bounds, before a command creates its label. */
interface Unlabelled {
    readonly di: TargetDi;
    readonly hadLabel: boolean;
}

const DEFAULT_PRIORITY = 1000;

const pointsOf = ({ waypoints, x, y, width, height }: Box) =>
    waypoints ? waypoints.map((point) => [point.x, point.y]) : [x, y, width, height];

/** A label's place against its target, which the import works out from the target alone. */
const placeOf = (label: CanvasElement, target: CanvasElement): string =>
    JSON.stringify([pointsOf(label), pointsOf(target)]);

const labelDiOf = (label: CanvasElement) => getDi(label as never) as unknown as TargetDi;

/** Takes the bounds off the label element, and the element with them where the file had none. */
function clearBounds(di: TargetDi, hadLabel: boolean): void {
    if (!di.label) return;
    delete di.label.bounds;
    if (!hadLabel && isBareElement(di.label)) di.set("label", undefined);
}

/**
 * Where the external labels stood that the file gives no bounds. bpmn-js writes
 * a label's bounds on every change of its shape, an undo's too; one that is
 * back at its origin needs none, as the import places it there. The undo of a
 * label's creation leaves its element the bounds bpmn-js never takes back.
 */
export class LabelOrigins {
    static readonly $inject = ["eventBus"];

    private readonly origins = new WeakMap<CanvasElement, Origin>();
    /** The bounds written for these labels; a delete and its undo keep the object. */
    private readonly written = new WeakSet<object>();
    /** The labels an open step reached: only its first command finds them at their origin. */
    private readonly reached = new Set<CanvasElement>();
    private readonly unlabelled = new WeakMap<object, Unlabelled>();

    constructor(eventBus: OriginEventBus) {
        eventBus.on("commandStack.execute", DEFAULT_PRIORITY, ({ context }) => {
            const found = context && labelReachedBy(context);
            if (found) this.reach(found.label, found.target);
        });
        eventBus.on("commandStack.label.create.execute", DEFAULT_PRIORITY, ({ context }) => {
            const di = labelDiOf(labelReachedBy(context!)!.label);
            if (di.label?.bounds) return;
            this.unlabelled.set(context!, { di, hadLabel: di.label !== undefined });
        });
        eventBus.on("commandStack.label.create.reverted", DEFAULT_PRIORITY, ({ context }) => {
            const found = this.unlabelled.get(context!);
            if (found) clearBounds(found.di, found.hadLabel);
        });
        eventBus.on("commandStack.changed", DEFAULT_PRIORITY, () => this.reached.clear());
    }

    private reach(label: CanvasElement, target: CanvasElement | undefined): void {
        if (this.reached.has(label)) return;
        this.reached.add(label);
        // One that is not drawn yet has no place the file gave it.
        if (!target || !label.parent) return;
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
        clearBounds(di, origin.hadLabel);
        return true;
    }
}
