import { isLabelExternal } from "bpmn-js/lib/util/LabelUtil";
import { is } from "bpmn-js/lib/util/ModelUtil";
import { type ModdleElement, moddleElements } from "@miragon/bpmn-modeler-diff/domain";

import type { Bounds, PeerChange, PeerEdit, Point } from "../domain/peerChange";
import {
    importDrawsLabel,
    importedChildren,
    importedDataStoreParent,
    importedLabel,
    keepingLabelDi,
    type LabelTarget,
    type LabelTextRenderer,
    importedOrder,
} from "./upstreamInternals/canvasPatchInternals";
import type { ImportStep } from "./upstreamInternals/importInternals";

interface CanvasElement {
    readonly id: string;
    readonly businessObject?: ModdleElement;
    readonly di?: ModdleElement;
    readonly labelTarget?: CanvasElement;
    readonly parent?: CanvasElement;
    readonly children?: CanvasElement[];
    readonly attachers?: CanvasElement[];
    readonly incoming?: CanvasElement[];
    readonly outgoing?: CanvasElement[];
    label?: CanvasElement;
    hidden?: boolean;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    waypoints?: Point[];
}

interface ElementRegistry {
    getAll(): CanvasElement[];
}

interface PatchModdle {
    create(type: string, attrs?: object): ModdleElement;
}

interface PatchEventBus {
    fire(event: string, data?: object): unknown;
}

/** The services of the live diagram a patch writes into. */
export interface CanvasPatchServices {
    readonly elementRegistry: ElementRegistry;
    readonly moddle: PatchModdle;
    readonly textRenderer: LabelTextRenderer;
    readonly eventBus: PatchEventBus;
}

type Patch = Extract<PeerChange, { kind: "patch" }>;

/** Whether a patch reorders a list of drawn elements, so it needs the import's walk of the text. */
export function reordersDrawnLists(patch: Patch): boolean {
    return patch.edits.some((edit) => edit.kind === "list" && edit.property !== "flowNodeRef");
}

const WALKED_LISTS = ["attachers", "incoming", "outgoing"] as const;

/** Why the canvas cannot take the patch; the full import runs instead. */
export type CanvasRefusal = string;

const roundedBounds = ({ x, y, width, height }: Bounds): Bounds => ({
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
});

/**
 * Writes a peer's change into the live definitions and onto the drawn elements
 * as bpmn-js's import would draw them, past the command stack: the elements,
 * their business objects and DI stay the same objects.
 */
export class CanvasPatch {
    private readonly changed = new Set<CanvasElement>();
    private readonly placed = new Set<string>();
    private byDi: Map<ModdleElement, CanvasElement> | undefined;
    private byBusinessObject: Map<ModdleElement, CanvasElement[]> | undefined;
    private reordered = false;

    /** @param walk The import's walk of the incoming text, which a reorder draws in. */
    constructor(
        private readonly services: CanvasPatchServices,
        private readonly walk?: readonly ImportStep[],
    ) {}

    /** Applies `patch` and fires its change event; a refusal may leave it half applied. */
    apply(patch: Patch): CanvasRefusal | undefined {
        for (const edit of patch.edits) {
            const refusal = this.edit(edit);
            if (refusal) return refusal;
        }
        if (patch.edits.some((edit) => edit.kind === "bounds")) {
            const refusal = this.dataStoreParents();
            if (refusal) return refusal;
        }
        if (this.reordered) {
            const refusal = this.drawInWalkOrder();
            if (refusal) return refusal;
        }
        for (const { plane, planeElement } of patch.planes) {
            plane.planeElement = [...planeElement];
        }
        this.placeLabels();
        const elements = [...this.changed];
        const labelTargets = elements.flatMap((element) =>
            element.labelTarget ? [element.labelTarget as LabelTarget] : [],
        );
        if (elements.length > 0) {
            keepingLabelDi(labelTargets, () =>
                this.services.eventBus.fire("elements.changed", { elements }),
            );
        }
        return undefined;
    }

    private edit(edit: PeerEdit): CanvasRefusal | undefined {
        switch (edit.kind) {
            case "name":
                return this.rename(edit.element, edit.name);
            case "list":
                return this.list(edit.owner, edit.property, edit.members);
            default:
                return this.geometry(edit);
        }
    }

    private rename(
        businessObject: ModdleElement,
        name: string | undefined,
    ): CanvasRefusal | undefined {
        const drawn = this.drawnFor(businessObject);
        // Panels, lint and breadcrumbs that show it would hear of no change.
        if (drawn.length === 0) return `${String(businessObject.id)} is drawn nowhere`;
        if (name === undefined) delete businessObject.name;
        else businessObject.name = name;
        for (const element of drawn) {
            if (
                isLabelExternal(element as never) &&
                importDrawsLabel(element) !== !!element.label
            ) {
                return `${element.id} would get or lose its label shape`;
            }
            this.changed.add(element);
        }
        return undefined;
    }

    private list(
        owner: ModdleElement,
        property: string,
        members: readonly ModdleElement[],
    ): CanvasRefusal | undefined {
        const list = (owner[property] ??= []) as ModdleElement[];
        if (property === "flowNodeRef") {
            this.rewireLanes(owner, list, members);
        } else if (members.some((member) => this.drawnFor(member).length > 0)) {
            this.reordered = true;
        } else {
            // Like a rename of an undrawn element: no elements.changed would tell the panel.
            return `${String(owner.id)}.${property} lists elements nothing draws`;
        }
        list.splice(0, list.length, ...members);
        return undefined;
    }

    /**
     * Puts every parent's children, and every element's attachers and
     * connections, in the order the import would add them; diagram-js re-sorts
     * a parent's graphics on the `elements.changed` of one of its children.
     */
    private drawInWalkOrder(): CanvasRefusal | undefined {
        if (!this.walk) return "the import's walk of the text is unknown";
        const places = new Map(
            this.walk.map(({ semantic, di }, index) => [`${semantic.id}#${di.$type}`, index]),
        );
        const indexOf = (element: CanvasElement) =>
            places.get(`${String(element.businessObject?.id)}#${element.di?.$type}`);
        for (const element of this.services.elementRegistry.getAll()) {
            const children = element.children ?? [];
            const ordered = importedChildren(children, indexOf);
            if (!ordered) return `${element.id} has a child the import's walk does not reach`;
            if (ordered.some((child, index) => child !== children[index])) {
                children.splice(0, children.length, ...ordered);
                this.changed.add(ordered[0]);
            }
            for (const property of WALKED_LISTS) {
                const list = element[property] ?? [];
                const sorted = importedOrder(list, indexOf);
                if (!sorted) return `${element.id}.${property} lists what the walk does not reach`;
                list.splice(0, list.length, ...sorted);
            }
        }
        return undefined;
    }

    // bpmn-js keeps each flow node's virtual `lanes` as the inverse of `flowNodeRef`.
    private rewireLanes(
        lane: ModdleElement,
        before: readonly ModdleElement[],
        after: readonly ModdleElement[],
    ): void {
        for (const flowNode of before.filter((member) => !after.includes(member))) {
            const lanes = (flowNode.lanes ?? []) as ModdleElement[];
            flowNode.lanes = lanes.filter((member) => member !== lane);
        }
        for (const flowNode of after.filter((member) => !before.includes(member))) {
            ((flowNode.lanes ??= []) as ModdleElement[]).push(lane);
        }
    }

    private geometry(
        edit: Exclude<PeerEdit, { kind: "name" | "list" }>,
    ): CanvasRefusal | undefined {
        const element = this.drawnByDi(edit.di);
        if (!element) return `${String(edit.di.id)} is not drawn`;
        const di = edit.di;
        if (edit.kind === "bounds") {
            Object.assign(di.bounds as object, edit.bounds);
            Object.assign(element, roundedBounds(edit.bounds));
        } else if (edit.kind === "waypoints") {
            const points = moddleElements(di.waypoint);
            if (points.length === edit.waypoints.length) {
                points.forEach((point, index) => Object.assign(point, edit.waypoints[index]));
            } else {
                di.waypoint = edit.waypoints.map((point) => this.created("dc:Point", di, point));
            }
            element.waypoints = edit.waypoints.map(({ x, y }) => ({ x, y }));
        } else if (!edit.label) {
            delete di.label;
        } else {
            const label = (di.label ??= this.created("bpmndi:BPMNLabel", di)) as ModdleElement;
            const bounds = edit.label.bounds;
            if (!bounds) delete label.bounds;
            else if (label.bounds) Object.assign(label.bounds, bounds);
            else label.bounds = this.created("dc:Bounds", label, bounds);
        }
        this.changed.add(element);
        return undefined;
    }

    /** Refuses a data store whose centre crossed the border of the shape that holds it. */
    private dataStoreParents(): CanvasRefusal | undefined {
        for (const store of this.drawn()) {
            if (!is(store as never, "bpmn:DataStoreReference")) continue;
            const container = this.containerOf(store.businessObject!.$parent as ModdleElement);
            if (!container) return `${store.id} has no drawn container`;
            const bounds = store.di!.bounds as Bounds;
            if (importedDataStoreParent(container, bounds) !== store.parent) {
                return `${store.id} would be drawn in another parent`;
            }
        }
        return undefined;
    }

    // A collapsed sub-process draws its content on its own plane, the root without a parent.
    private containerOf(process: ModdleElement): CanvasElement | undefined {
        const shapes = [
            ...this.drawnFor(process),
            ...this.drawn().filter(
                (element) =>
                    is(element as never, "bpmn:Participant") &&
                    element.businessObject?.processRef === process,
            ),
        ];
        return shapes.find((shape) => !shape.parent) ?? shapes[0];
    }

    private created(type: string, parent: ModdleElement, attrs?: object): ModdleElement {
        const element = this.services.moddle.create(type, attrs && { ...attrs });
        element.$parent = parent;
        return element;
    }

    /** The elements, by id, whose external label the patch placed anew besides its edits. */
    get placedLabels(): ReadonlySet<string> {
        return this.placed;
    }

    /** Places the external label of every changed element as the import would. */
    private placeLabels(): void {
        for (const element of [...this.changed]) {
            const label = element.label;
            if (!label) continue;
            const { hidden, ...bounds } = importedLabel(
                element as unknown as LabelTarget,
                this.services.textRenderer,
            );
            const before = [label.x, label.y, label.width, label.height, Boolean(label.hidden)];
            Object.assign(label, bounds);
            label.hidden = hidden;
            const after = [label.x, label.y, label.width, label.height, hidden];
            if (after.some((value, index) => value !== before[index])) this.placed.add(element.id);
            this.changed.add(label);
        }
    }

    private drawnByDi(di: ModdleElement): CanvasElement | undefined {
        this.byDi ??= new Map(
            this.drawn().flatMap((element) => (element.di ? [[element.di, element]] : [])),
        );
        return this.byDi.get(di);
    }

    private drawnFor(businessObject: ModdleElement): readonly CanvasElement[] {
        if (!this.byBusinessObject) {
            this.byBusinessObject = new Map();
            for (const element of this.drawn()) {
                if (!element.businessObject) continue;
                const list = this.byBusinessObject.get(element.businessObject) ?? [];
                list.push(element);
                this.byBusinessObject.set(element.businessObject, list);
            }
        }
        return this.byBusinessObject.get(businessObject) ?? [];
    }

    // Labels share their target's business object and DI; the patch reaches them through it.
    private drawn(): CanvasElement[] {
        return this.services.elementRegistry.getAll().filter((element) => !element.labelTarget);
    }
}
