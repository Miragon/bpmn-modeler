import { idsOf, isModdleElement, type ModdleElement } from "@miragon/bpmn-modeler-diff/domain";

import { keyOf } from "../domain/elementKey";
import type { Structure } from "../domain/peerChange";
import type { ImportStep } from "./upstreamInternals/importInternals";
import {
    type DrilldownOverlays,
    ENDS,
    endsOf,
    isSubProcess,
    renewDrilldown,
    type StructureImporter,
} from "./upstreamInternals/structuralPatchInternals";

/** A drawn element, as far as a rebuild takes it apart and wires it. */
export interface DrawnElement<E = unknown> {
    readonly id: string;
    readonly businessObject?: ModdleElement;
    readonly di?: ModdleElement;
    readonly parent?: E;
    readonly children?: E[];
    readonly waypoints?: unknown;
    label?: E;
    labelTarget?: E;
    source?: E;
    target?: E;
    host?: E;
}

export interface RebuildCanvas<E> {
    getRootElement(): E;
    removeShape(shape: E): unknown;
    removeConnection(connection: E): unknown;
    removeRootElement(root: E): unknown;
}

export interface RebuildServices<E> {
    readonly elementRegistry: { getAll(): E[]; get(id: string): E | undefined };
    readonly canvas: RebuildCanvas<E>;
    readonly bpmnImporter: StructureImporter<E>;
    readonly drilldownOverlayBehavior?: DrilldownOverlays<E>;
}

const isConnection = (element: DrawnElement): boolean => Boolean(element.waypoints);

/** Takes an external label off the canvas and off its element. */
export function dropLabel<E extends { labelTarget?: E }>(
    canvas: { removeShape(shape: E): unknown },
    label: E,
): void {
    canvas.removeShape(label);
    label.labelTarget = undefined;
}

/** The ids of what the import would hang an element on, besides its container. */
function anchorsOf(semantic: ImportStep["semantic"]): unknown[] {
    const { sourceRef, targetRef, attachedToRef, $parent } = semantic as unknown as ModdleElement;
    // A data association hangs on the activity that contains it.
    return [sourceRef, targetRef, attachedToRef, $parent].flat();
}

/**
 * The part of the import that a peer's added, removed or replaced elements
 * need: it drops every drawn element the import of the text would not draw, or
 * would draw from another business object, DI or container, and has bpmn-js's
 * own importer add the missing ones in the order its walk of the text adds
 * them. What stays keeps its shape, and its ends and host move on to the new
 * ones.
 */
export class CanvasRebuild<E extends DrawnElement<E>> {
    readonly dropped = new Set<E>();
    private readonly added: E[] = [];
    /** Kept connections and boundary events whose end or host is drawn anew. */
    private readonly rewired = new Set<E>();
    private readonly missing: ImportStep[] = [];
    private readonly drawnBy = new Map<ImportStep, E>();
    /** What a dropped or drawn element hangs on or in. */
    private readonly joinedElements = new Set<E>();

    constructor(
        private readonly services: RebuildServices<E>,
        private readonly structure: Structure,
        private readonly walk: readonly ImportStep[],
    ) {}

    /** Finds what to drop and what to draw, changing nothing; @returns Why the import must run instead. */
    plan(): string | undefined {
        const { redrawn } = this.structure;
        const created = new Set(this.structure.created.map(({ element }) => element));
        const drawn = this.services.elementRegistry
            .getAll()
            .filter((element) => !element.labelTarget);
        const byDi = new Map(drawn.map((element) => [element.di, element]));
        const kept = new Set<E>();
        for (const step of this.walk) {
            const { semantic, di } = this.twinsOf(step);
            if (!semantic || !di) return `${step.semantic.id} has no twin`;
            const element = byDi.get(di);
            const anew =
                created.has(semantic) ||
                created.has(di) ||
                redrawn.has(keyOf(semantic)!) ||
                redrawn.has(keyOf(di)!) ||
                (step.parent !== undefined && !this.drawnBy.has(step.parent));
            if (anew) {
                this.missing.push(step);
            } else if (element?.businessObject === semantic) {
                kept.add(element);
                this.drawnBy.set(step, element);
            } else {
                return `the canvas does not draw ${step.semantic.id} as the last text did`;
            }
        }
        for (const element of drawn) {
            if (kept.has(element)) continue;
            this.dropped.add(element);
            if (!element.parent && !isSubProcess(element)) {
                return `${element.id} is the diagram's root`;
            }
        }
        if (this.dropsAroundOpenPlane()) return "the open plane or a sub-process around it is gone";
        for (const element of kept) {
            if (ENDS.some((end) => this.drops(element[end]))) this.rewired.add(element);
        }
        return undefined;
    }

    /** Whether the open plane goes, or one of those around it, whose names bpmn-js's breadcrumbs keep. */
    private dropsAroundOpenPlane(): boolean {
        const around = new Set<unknown>();
        let open: unknown = this.services.canvas.getRootElement().businessObject;
        for (; isModdleElement(open); open = open.$parent) around.add(open);
        return [...this.dropped].some(({ businessObject }) => around.has(businessObject));
    }

    /** Whether the plan drops `element`; its label goes with it. */
    drops(element: E | undefined): boolean {
        return element !== undefined && this.dropped.has(element.labelTarget ?? element);
    }

    /** Whether a drawn element comes out of the rebuild as it went in, its ends and host included. */
    leavesAlone(element: E): boolean {
        return !this.dropped.has(element) && !this.rewired.has(element);
    }

    /**
     * The ids of what the plan drops, draws and hangs on a new end or host, of
     * the ends and hosts of the first two, and of their containers.
     */
    touched(): ReadonlySet<string> {
        const dropped = [...this.dropped].flatMap((element) =>
            [element, element.source, element.target, element.host, element.parent].map(
                (touched) => touched?.businessObject,
            ),
        );
        const drawn = this.missing.flatMap(({ semantic, parent }) => [
            semantic,
            ...anchorsOf(semantic),
            parent?.semantic,
        ]);
        const rewired = [...this.rewired].map(({ businessObject }) => businessObject);
        return new Set(idsOf([...dropped, ...drawn, ...rewired]));
    }

    drop(): void {
        const { canvas } = this.services;
        const depth = (element: E): number => (element.parent ? 1 + depth(element.parent) : 0);
        const connections = [...this.dropped].filter(isConnection);
        const deepestFirst = [...this.dropped]
            .filter((element) => !isConnection(element))
            .map((element) => ({ element, depth: depth(element) }))
            .sort((a, b) => b.depth - a.depth)
            .map(({ element }) => element);
        for (const element of [...connections, ...deepestFirst]) {
            this.join(element);
            if (element.label) dropLabel(canvas, element.label);
            if (element.children?.length) throw new Error(`${element.id} still holds children`);
            if (isConnection(element)) {
                canvas.removeConnection(element);
                element.source = undefined;
                element.target = undefined;
            } else if (element.parent) {
                canvas.removeShape(element);
                element.host = undefined;
            } else {
                canvas.removeRootElement(element);
            }
        }
    }

    /** Has bpmn-js's importer draw what is missing; @returns Why the import must run instead. */
    draw(): string | undefined {
        for (const step of this.missing) {
            const { semantic, di } = this.twinsOf(step);
            const parent = step.parent && this.drawnBy.get(step.parent);
            let element: E;
            try {
                element = this.services.bpmnImporter.add(semantic!, di!, parent);
            } catch (error) {
                // The import hands this on as a warning of the text and goes on without the element.
                return `the importer does not draw ${semantic!.id}: ${String(error)}`;
            }
            this.drawnBy.set(step, element);
            this.added.push(element);
            this.join(element);
        }
        const { elementRegistry } = this.services;
        for (const element of this.rewired) {
            for (const end of ENDS) {
                const old = element[end];
                if (!old || !this.dropped.has(old)) continue;
                const next = elementRegistry.get(old.id);
                if (!next) return `${element.id} lost its ${end}`;
                element[end] = next;
            }
        }
        for (const element of [...this.added, ...this.rewired]) {
            const linked = [element, ...endsOf(element).map((end) => element[end])];
            if (linked.some((other) => !other || elementRegistry.get(other.id) !== other)) {
                return `${element.id} hangs on an element the canvas does not hold`;
            }
        }
        this.renewDrilldowns();
        return undefined;
    }

    /**
     * The drawn elements to announce: new, rewired and dropped ones, as bpmn-js
     * names a deleted one, and the shape of each plane that changed, which may
     * show the trigger inside it.
     */
    get changed(): readonly E[] {
        const planes = [...this.joinedElements].filter((element) => !element.parent);
        return [...this.added, ...this.rewired, ...this.dropped, ...this.subProcessesOf(planes)];
    }

    /** The ids of the elements whose shape is gone, new or another one. */
    get redrawnIds(): ReadonlySet<string> {
        const elements = [...this.dropped, ...this.added];
        return new Set(idsOf(elements.map((element) => element.businessObject)));
    }

    /** The ids of what a dropped or drawn element hangs on or in, a root included. */
    get joinedIds(): ReadonlySet<string> {
        return new Set(idsOf([...this.joinedElements].map((element) => element.businessObject)));
    }

    /** bpmn-js adds a collapsed sub-process's button once an import is drawn. */
    private renewDrilldowns(): void {
        const overlays = this.services.drilldownOverlayBehavior;
        if (!overlays) return;
        const elements = [...this.added, ...this.joinedElements, ...this.dropped];
        for (const shape of this.subProcessesOf(elements)) renewDrilldown(overlays, shape);
    }

    /** The shapes the canvas holds now of the sub-processes among `elements`, by a shape or a plane. */
    private subProcessesOf(elements: readonly E[]): ReadonlySet<E> {
        const shapes = elements
            .filter(isSubProcess)
            .map((element) => this.services.elementRegistry.get(element.businessObject!.id!));
        return new Set(shapes.filter((shape): shape is E => Boolean(shape?.parent)));
    }

    private join(element: E): void {
        for (const other of [element.source, element.target, element.host, element.parent]) {
            if (other) this.joinedElements.add(other);
        }
    }

    private twinsOf({ semantic, di }: ImportStep) {
        const { twins } = this.structure;
        return {
            semantic: twins.get(String(semantic.id)),
            di: twins.get(keyOf(di as unknown as ModdleElement) ?? ""),
        };
    }
}
