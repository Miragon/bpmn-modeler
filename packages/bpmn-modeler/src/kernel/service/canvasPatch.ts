import { isLabelExternal } from "bpmn-js/lib/util/LabelUtil";
import { is } from "bpmn-js/lib/util/ModelUtil";
import {
    isModdleElement,
    type ModdleElement,
    moddleElements,
} from "@miragon/bpmn-modeler-diff/domain";

import { withoutIds } from "../domain/drawingMarkup";
import {
    type Bounds,
    isTakenList,
    type PeerChange,
    type PeerEdit,
    type Point,
    type Structure,
    type TakenValue,
} from "../domain/peerChange";
import type { PatchCascade } from "../domain/undoAcrossPatch";
import { CanvasRebuild, dropLabel, type RebuildCanvas } from "./canvasRebuild";
import {
    dockAsImported,
    importDrawsLabel,
    importedChildren,
    importedDataStoreParent,
    importedLabel,
    keepingLabelDi,
    type LabelTarget,
    type LabelTextRenderer,
    importedOrder,
} from "./upstreamInternals/canvasPatchInternals";
import type { ImportWalk } from "./upstreamInternals/importInternals";
import {
    type ClaimedIds,
    type DrilldownOverlays,
    markAsDrawn,
    type StructureImporter,
} from "./upstreamInternals/structuralPatchInternals";

interface CanvasElement {
    readonly id: string;
    readonly businessObject?: ModdleElement;
    readonly di?: ModdleElement;
    labelTarget?: CanvasElement;
    parent?: CanvasElement;
    readonly children?: CanvasElement[];
    readonly attachers?: CanvasElement[];
    readonly incoming?: CanvasElement[];
    readonly outgoing?: CanvasElement[];
    source?: CanvasElement;
    target?: CanvasElement;
    host?: CanvasElement;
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
    get(id: string): CanvasElement | undefined;
    getGraphics(element: CanvasElement): SVGElement | undefined;
}

interface PatchGraphicsFactory {
    drawShape(visual: SVGElement, element: CanvasElement): unknown;
    drawConnection(visual: SVGElement, element: CanvasElement): unknown;
}

interface PatchModdle {
    create(type: string, attrs?: object): ModdleElement;
    readonly ids?: ClaimedIds;
}

interface PatchSelection {
    get(): CanvasElement[];
    select(elements: CanvasElement[]): void;
}

interface PatchContextPad {
    isOpen(target: CanvasElement): boolean;
    close(): void;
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
    readonly graphicsFactory: PatchGraphicsFactory;
    readonly canvas: RebuildCanvas<CanvasElement>;
    readonly bpmnImporter: StructureImporter<CanvasElement>;
    readonly drilldownOverlayBehavior?: DrilldownOverlays<CanvasElement>;
    readonly selection?: PatchSelection;
    readonly contextPad?: PatchContextPad;
}

type Patch = Extract<PeerChange, { kind: "patch" }>;

type PropertyEdit = Extract<PeerEdit, { kind: "property" }>;

const WALKED_LISTS = ["attachers", "incoming", "outgoing"] as const;

/** The elements with an id a live value names. */
function referencedBy(value: unknown): ModdleElement[] {
    const values = Array.isArray(value) ? value : [value];
    return values.filter(
        (item): item is ModdleElement => isModdleElement(item) && typeof item.id === "string",
    );
}

/** Why the canvas cannot take the patch; the full import runs instead. */
export type CanvasRefusal = string;

const roundedBounds = ({ x, y, width, height }: Bounds): Bounds => ({
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
});

/** Sets a typed property as moddle does, so a reference stays one the serializer and a walk pass over. */
const setTyped = (element: ModdleElement, property: string, value: unknown): void =>
    (element as unknown as { set(name: string, value: unknown): void }).set(property, value);

/**
 * Writes a peer's change into the live definitions and onto the canvas as
 * bpmn-js's import would draw it, past the command stack. An element the text
 * still holds stays the same object, unless the import would draw it from
 * another one, in another container or between other ends.
 */
export class CanvasPatch {
    private readonly changed = new Set<CanvasElement>();
    private readonly placed = new Set<string>();
    /** The ids of the elements that got or lost their external label. */
    private readonly relabelled = new Set<string>();
    /** The elements whose bounds or route an edit set. */
    private readonly reshaped = new Set<CanvasElement>();
    /** The elements whose drawing a property edit must leave as it is. */
    private readonly rendered = new Set<CanvasElement>();
    private byDi: Map<ModdleElement, CanvasElement> | undefined;
    private byBusinessObject: Map<ModdleElement, CanvasElement[]> | undefined;
    private readonly rebuild: CanvasRebuild<CanvasElement> | undefined;
    /** The elements the peer took the name of, and with it an external label. */
    private readonly unnamed: ReadonlySet<ModdleElement>;

    /** @param walk The import's walk of the incoming text; none when bpmn-js's walk broke. */
    constructor(
        private readonly services: CanvasPatchServices,
        private readonly patch: Patch,
        private readonly walk: ImportWalk | undefined,
    ) {
        this.unnamed = new Set(
            patch.edits.flatMap((edit) =>
                edit.kind === "name" && !edit.name ? [edit.element] : [],
            ),
        );
        if (patch.structure && walk) {
            this.rebuild = new CanvasRebuild(services, patch.structure, walk.steps);
        }
    }

    /** Finds what the patch draws anew, changing nothing; @returns Why the import must run instead. */
    plan(): CanvasRefusal | undefined {
        if (this.walk) return this.rebuild?.plan();
        return this.patch.structure || this.patch.edits.some((edit) => edit.kind === "list")
            ? "the import's walk of the text is unknown"
            : undefined;
    }

    /** The ids of the elements the patch draws anew, and of what they hang on. */
    touched(): ReadonlySet<string> {
        return this.rebuild?.touched() ?? new Set();
    }

    /** Whether the patch takes `element` off the canvas, another one in its place or not. */
    drops(element: unknown): boolean {
        const drawn = element as CanvasElement;
        return (
            Boolean(this.rebuild?.drops(drawn)) ||
            Boolean(drawn.labelTarget && this.unnamed.has(drawn.businessObject!))
        );
    }

    /** Applies the patch and fires its change event; a refusal may leave it half applied. */
    apply(): CanvasRefusal | undefined {
        const { patch, rebuild } = this;
        // By the elements drawn before any of them is dropped.
        if (rebuild) this.indexDrawn();
        const refusal =
            this.takeProperties() ??
            this.redraw(() => {
                for (const edit of patch.edits) {
                    const refused = edit.kind === "property" ? undefined : this.edit(edit);
                    if (refused) return refused;
                }
                return undefined;
            }) ??
            this.dataStoreParents() ??
            this.drawInWalkOrder();
        if (refusal) return refusal;
        for (const { plane, planeElement } of patch.planes) {
            plane.planeElement = [...planeElement];
        }
        this.dockConnections();
        this.placeLabels();
        this.announce();
        for (const { semantic, di } of this.walk?.steps ?? []) {
            const drawn = this.services.elementRegistry.get(String(semantic.id))?.di;
            if (drawn) markAsDrawn(di as unknown as ModdleElement, drawn);
        }
        return undefined;
    }

    /** Before any rename or move, so a changed drawing can only come from the properties. */
    private takeProperties(): CanvasRefusal | undefined {
        for (const { element, content, attrs, parent } of this.patch.structure?.created ?? []) {
            if (parent) element.$parent = parent;
            for (const [name, value] of Object.entries(content)) {
                setTyped(element, name, this.taken(value, element));
            }
            Object.assign((element.$attrs ??= {}), attrs);
        }
        for (const edit of this.patch.edits) {
            const refusal = edit.kind === "property" ? this.property(edit) : undefined;
            if (refusal) return refusal;
        }
        return this.drawingKept();
    }

    /** Runs `edit` between dropping and drawing what the import would draw anew, and selects it as before. */
    private redraw(edit: () => CanvasRefusal | undefined): CanvasRefusal | undefined {
        const { rebuild } = this;
        const { structure } = this.patch;
        if (!rebuild || !structure) return edit();
        const { selection, contextPad, elementRegistry } = this.services;
        const selected = [...(selection?.get() ?? [])];
        // It would reopen on the element that is gone.
        if ([...rebuild.dropped].some((element) => contextPad?.isOpen(element))) {
            contextPad!.close();
        }
        rebuild.drop();
        const refusal = edit() ?? this.rewire(structure) ?? rebuild.draw();
        if (refusal) return refusal;
        for (const element of [...this.changed]) {
            if (this.drops(element)) this.changed.delete(element);
        }
        for (const element of rebuild.changed) this.changed.add(element);
        this.indexDrawn();
        if (selected.some((element) => this.drops(element))) {
            const standing = selected.map(({ id }) => elementRegistry.get(id));
            selection!.select(standing.filter((element) => element !== undefined));
        }
        return undefined;
    }

    /** Links the live definitions to the elements that came, and unlinks those that went. */
    private rewire({ created, removed, moved }: Structure): undefined {
        const { ids } = this.services.moddle;
        for (const { id } of removed) if (id !== undefined) ids?.unclaim(id);
        for (const { element } of created) {
            if (element.id !== undefined) ids?.claim(element.id, element);
        }
        for (const { element, parent } of moved) element.$parent = parent;
        for (const lane of removed) this.rewireLanes(lane, moddleElements(lane.flowNodeRef), []);
        for (const { element: lane } of created) {
            this.rewireLanes(lane, [], moddleElements(lane.flowNodeRef));
        }
    }

    private announce(): void {
        const elements = [...this.changed];
        if (elements.length === 0) return;
        const labelTargets = elements.flatMap((element) =>
            element.labelTarget ? [element.labelTarget as LabelTarget] : [],
        );
        keepingLabelDi(labelTargets, () =>
            this.services.eventBus.fire("elements.changed", { elements }),
        );
    }

    private edit(edit: Exclude<PeerEdit, PropertyEdit>): CanvasRefusal | undefined {
        switch (edit.kind) {
            case "name":
                return this.rename(edit.element, edit.name);
            case "list":
                return this.list(edit.owner, edit.property, edit.members);
            default:
                return this.geometry(edit);
        }
    }

    /** Sets a property the import does not read; its owners' drawing must stay as it is. */
    private property(edit: PropertyEdit): CanvasRefusal | undefined {
        const shown = edit.owners.flatMap((owner) => this.drawnFor(owner));
        // Panels, lint and breadcrumbs that show it would hear of no change.
        if (shown.length === 0 && !edit.repointed) {
            return `${String(edit.element.id)} is drawn nowhere`;
        }
        const element = edit.element;
        const before = edit.attribute ? element.$attrs?.[edit.property] : element[edit.property];
        const value = this.taken(edit.value, element);
        if (!edit.attribute) setTyped(element, edit.property, value);
        else if (value === undefined) delete element.$attrs?.[edit.property];
        else (element.$attrs ??= {})[edit.property] = value as string;
        if (edit.repointed) return undefined;
        for (const drawn of shown) {
            this.changed.add(drawn);
            this.rendered.add(drawn);
        }
        // Another element's drawing may read what this one references: a gateway's default flow.
        for (const referenced of [...referencedBy(before), ...referencedBy(value)]) {
            for (const drawn of this.drawnFor(referenced)) this.rendered.add(drawn);
        }
        return undefined;
    }

    /** The live value of a taken one: its live elements, and copies of the elements without a key. */
    private taken(value: TakenValue, parent: ModdleElement): unknown {
        if (isTakenList(value)) return value.map((item) => this.taken(item, parent));
        if (typeof value !== "object") return value;
        if (value.kind === "live") {
            if (value.contained) value.element.$parent = parent;
            return value.element;
        }
        const copy = this.created(value.type, parent);
        for (const [name, property] of Object.entries(value.properties)) {
            setTyped(copy, name, this.taken(property, copy));
        }
        Object.assign((copy.$attrs ??= {}), value.attrs);
        return copy;
    }

    /** Refuses when a property edit changed how an element is drawn: the import would draw it so, but the full import decides. */
    private drawingKept(): CanvasRefusal | undefined {
        for (const element of this.rendered) {
            // The importer or its change event draws these anew.
            if (this.rebuild && !this.rebuild.leavesAlone(element)) continue;
            const graphics = this.services.elementRegistry.getGraphics(element);
            const visual = [...(graphics?.children ?? [])].find((child) =>
                child.classList.contains("djs-visual"),
            );
            if (!visual) continue;
            const drawn = document.createElementNS("http://www.w3.org/2000/svg", "g");
            if (element.waypoints) this.services.graphicsFactory.drawConnection(drawn, element);
            else this.services.graphicsFactory.drawShape(drawn, element);
            if (withoutIds(drawn.innerHTML) !== withoutIds(visual.innerHTML)) {
                return `${element.id} would be drawn otherwise`;
            }
        }
        return undefined;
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
            if (this.drops(element)) continue;
            this.changed.add(element);
            if (isLabelExternal(element as never)) this.renewLabel(element);
        }
        return undefined;
    }

    /** Draws or drops an element's external label when its name asks for the other. */
    private renewLabel(element: CanvasElement): void {
        const { bpmnImporter, canvas } = this.services;
        if (importDrawsLabel(element) === !!element.label) return;
        this.relabelled.add(String(element.businessObject!.id));
        if (element.label) {
            dropLabel(canvas, element.label);
            return;
        }
        const label = bpmnImporter.addLabel(element.businessObject!, element.di!, element);
        // The import adds a label right after its element.
        const siblings = element.parent!.children!;
        siblings.splice(siblings.indexOf(label), 1);
        siblings.splice(siblings.indexOf(element) + 1, 0, label);
    }

    private list(
        owner: ModdleElement,
        property: string,
        members: readonly ModdleElement[],
    ): CanvasRefusal | undefined {
        const list = moddleElements(owner[property]);
        const same = members.length === list.length && members.every((m) => list.includes(m));
        if (property === "flowNodeRef") {
            this.rewireLanes(owner, list, members);
        } else if (!same) {
            for (const drawn of this.drawnFor(owner)) this.changed.add(drawn);
        } else if (!members.some((member) => this.drawnFor(member).length > 0)) {
            // Like a rename of an undrawn element: no elements.changed would tell the panel.
            return `${String(owner.id)}.${property} lists elements nothing draws`;
        }
        setTyped(owner, property, [...members]);
        return undefined;
    }

    /**
     * Puts every parent's children, and every element's attachers, connections
     * and lanes, in the order the import would add them; diagram-js re-sorts a
     * parent's graphics on the `elements.changed` of one of its children.
     */
    private drawInWalkOrder(): CanvasRefusal | undefined {
        const { walk, patch } = this;
        if (!walk || !(patch.structure || patch.edits.some((edit) => edit.kind === "list"))) {
            return undefined;
        }
        const places = new Map(
            walk.steps.map(({ semantic, di }, index) => [`${semantic.id}#${di.$type}`, index]),
        );
        const indexOf = (element: CanvasElement) =>
            places.get(`${String(element.businessObject?.id)}#${element.di?.$type}`);
        const elements = this.services.elementRegistry.getAll();
        for (const label of elements) {
            // A command may leave a label in another parent; the import adds it beside its element.
            const parent = label.labelTarget?.parent;
            if (!parent || label.parent === parent) continue;
            label.parent = parent;
            this.changed.add(label);
        }
        for (const element of elements) {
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
            const lanes = moddleElements(element.businessObject?.lanes);
            const order = walk.lanes.get(String(element.businessObject?.id));
            if (lanes.length > 1 && order) {
                const laneAt = ({ id }: ModdleElement) => order.indexOf(id!);
                element.businessObject!.lanes = lanes.sort((a, b) => laneAt(a) - laneAt(b));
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
            const lanes = moddleElements(flowNode.lanes).filter((member) => member !== lane);
            // The import leaves a flow node no lane lists without the list.
            setTyped(flowNode, "lanes", lanes.length > 0 ? lanes : undefined);
        }
        for (const flowNode of after.filter((member) => !before.includes(member))) {
            setTyped(flowNode, "lanes", [...moddleElements(flowNode.lanes), lane]);
        }
    }

    private geometry(
        edit: Exclude<PeerEdit, { kind: "name" | "list" | "property" }>,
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
        if (edit.kind !== "label") this.reshaped.add(element);
        this.changed.add(element);
        return undefined;
    }

    /** Docks each reshaped connection and each one that ends at a reshaped or redrawn element, a flow with a note included. */
    private dockConnections(): void {
        const reached = [...this.reshaped].flatMap((element) => [
            ...(element.waypoints ? [element] : []),
            ...(element.incoming ?? []),
            ...(element.outgoing ?? []),
        ]);
        const { rebuild } = this;
        const rewired = rebuild
            ? this.drawn().filter((one) => one.waypoints && !rebuild.leavesAlone(one))
            : [];
        for (const connection of new Set([...reached, ...rewired])) {
            // A dropped one has no ends; the importer docked the one drawn in its place.
            if (!this.drops(connection)) dockAsImported(connection);
        }
    }

    /** Refuses a data store whose centre crossed the border of the shape that holds it. */
    private dataStoreParents(): CanvasRefusal | undefined {
        if (!this.rebuild && !this.patch.edits.some((edit) => edit.kind === "bounds")) return;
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

    /** What the patch changed on the canvas besides its edits. */
    get cascade(): PatchCascade {
        return {
            placed: this.placed,
            redrawn: new Set([...(this.rebuild?.redrawnIds ?? []), ...this.relabelled]),
            joined: this.rebuild?.joinedIds ?? new Set(),
        };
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
        if (!this.byDi) this.indexDrawn();
        return this.byDi!.get(di);
    }

    private drawnFor(businessObject: ModdleElement): readonly CanvasElement[] {
        if (!this.byBusinessObject) this.indexDrawn();
        return this.byBusinessObject!.get(businessObject) ?? [];
    }

    private indexDrawn(): void {
        const byDi = (this.byDi = new Map<ModdleElement, CanvasElement>());
        const byBusinessObject = (this.byBusinessObject = new Map<
            ModdleElement,
            CanvasElement[]
        >());
        for (const element of this.drawn()) {
            if (element.di) byDi.set(element.di, element);
            if (!element.businessObject) continue;
            const shown = byBusinessObject.get(element.businessObject);
            if (shown) shown.push(element);
            else byBusinessObject.set(element.businessObject, [element]);
        }
    }

    // Labels share their target's business object and DI; the patch reaches them through it.
    private drawn(): CanvasElement[] {
        return this.services.elementRegistry.getAll().filter((element) => !element.labelTarget);
    }
}
