import { getExternalLabelBounds, getLabel, isLabelExternal } from "bpmn-js/lib/util/LabelUtil";
import { selfAndAllChildren } from "diagram-js/lib/util/Elements";
// @ts-expect-error moddle-xml ships no declarations; the spike needs only `Writer`.
import { Writer } from "moddle-xml";

import type { ModdleElement } from "@miragon/bpmn-modeler-diff/domain";

import { type Bounds, comparePeerChange, type PeerChange } from "../domain/peerChange";

/*
 * SPIKE #2983 (not for merge): an incremental import for a peer's rename or
 * move. Parse the incoming text with the instance's moddle, compare it with the
 * live definitions, apply only the difference to the canvas, export
 * synchronously and keep the patch only when the export is byte-identical to
 * the incoming text; otherwise fall back to the full import.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyElement = any;

export interface IncrementalImportTarget {
    getService<T = unknown>(name: string): T;
    reloadDiagram(xml: string): Promise<unknown>;
}

export type ApplyStrategy = "direct" | "modeling";

export interface PatchTimings {
    parse: number;
    compare: number;
    apply: number;
    export: number;
    byteCompare: number;
    /** ownSerializerCheck: our Writer over the parsed incoming tree. */
    ownSerialize: number;
    /** The full import after a rejected patch; 0 when the patch held. */
    fallback: number;
    total: number;
}

export interface PatchOutcome {
    readonly result: "patched" | "fallback";
    readonly reason?: string;
    readonly timings: PatchTimings;
    readonly items: number;
    /** Where export and incoming text first differ, for a byte mismatch. */
    readonly firstDifference?: { offset: number; exported: string; incoming: string };
    /** The rejected patch's export, for a byte mismatch (chain spike: classifies the cause). */
    readonly rejectedExport?: string;
    /** What the export was compared with, when that is not the incoming text (ownSerializerCheck). */
    readonly expectedText?: string;
}

interface ModdleService {
    fromXML(
        xml: string,
        typeName: string,
    ): Promise<{ rootElement: ModdleElement; warnings: unknown[] }>;
    create(type: string, attrs?: Record<string, unknown>): AnyElement;
}

interface BpmnJsInstance {
    getDefinitions(): ModdleElement;
    _emit(type: string, event: unknown): unknown;
}

interface EventBusService {
    fire(type: string, event?: unknown): unknown;
}

interface ElementRegistryService {
    get(id: string): AnyElement;
}

interface CanvasService {
    getRootElements(): AnyElement[];
}

interface TextRendererService {
    getDimensions(text: string, options: unknown): { width: number; height: number };
    getExternalStyle(): unknown;
    getExternalLabelBounds(bounds: Bounds, text: string): Bounds;
}

interface ModelingService {
    updateLabel(element: AnyElement, text: string | undefined): void;
    moveElements(elements: AnyElement[], delta: { x: number; y: number }): void;
    resizeShape(shape: AnyElement, bounds: Bounds): void;
    updateWaypoints(connection: AnyElement, waypoints: { x: number; y: number }[]): void;
}

/**
 * `BaseViewer.saveXML` without the promise: the same `saveXML.*` events around
 * moddle-xml's synchronous `Writer`, so nothing can interleave between the
 * patch and the comparison.
 */
export function exportSynchronously(bpmnjs: BpmnJsInstance): string {
    let definitions = bpmnjs.getDefinitions();
    definitions =
        (bpmnjs._emit("saveXML.start", { definitions }) as ModdleElement | undefined) ??
        definitions;
    let xml: string = new Writer({ format: true, preamble: true }).toXML(definitions);
    xml = (bpmnjs._emit("saveXML.serialized", { xml }) as string | undefined) ?? xml;
    bpmnjs._emit("saveXML.done", { xml });
    return xml;
}

function firstDifference(exported: string, incoming: string): PatchOutcome["firstDifference"] {
    const length = Math.min(exported.length, incoming.length);
    let offset = 0;
    while (offset < length && exported.charCodeAt(offset) === incoming.charCodeAt(offset)) {
        offset++;
    }
    const from = Math.max(0, offset - 60);
    return {
        offset,
        exported: exported.slice(from, offset + 100),
        incoming: incoming.slice(from, offset + 100),
    };
}

function roundedBounds(bounds: Bounds): Bounds {
    return {
        x: Math.round(bounds.x),
        y: Math.round(bounds.y),
        width: Math.round(bounds.width),
        height: Math.round(bounds.height),
    };
}

/** The label shape's bounds as `BpmnImporter.addLabel` computes them on a full import. */
function importedLabelBounds(target: AnyElement, textRenderer: TextRendererService): Bounds {
    const di = target.di;
    let bounds: Bounds = getExternalLabelBounds(di, target);
    const text = getLabel(target);
    if (text && di.label && di.label.bounds && bounds.width > 0) {
        const dimensions = textRenderer.getDimensions(text, {
            box: bounds,
            style: textRenderer.getExternalStyle(),
        });
        bounds = { ...bounds, height: Math.ceil(dimensions.height) };
    } else if (text) {
        bounds = textRenderer.getExternalLabelBounds(bounds, text);
    }
    return roundedBounds(bounds);
}

function canvasDiOrder(root: AnyElement): string[] {
    return (selfAndAllChildren([root], false) as AnyElement[])
        .filter((element) => element !== root && !element.labelTarget)
        .map((element) => element.id);
}

/** Sorts every container's children like the incoming plane, each label right behind its target. */
function reorderLikePlane(
    root: AnyElement,
    order: readonly string[],
    changed: Set<AnyElement>,
): void {
    const position = new Map(order.map((id, index) => [id, index]));
    const visit = (parent: AnyElement) => {
        const children: AnyElement[] = parent.children ?? [];
        if (children.length === 0) return;
        const shapes = children.filter((child) => !child.labelTarget);
        const labels = children.filter((child) => child.labelTarget);
        shapes.sort(
            (left, right) =>
                (position.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
                (position.get(right.id) ?? Number.MAX_SAFE_INTEGER),
        );
        const sorted: AnyElement[] = [];
        const placed = new Set<AnyElement>();
        for (const shape of shapes) {
            sorted.push(shape);
            if (shape.label && labels.includes(shape.label)) {
                sorted.push(shape.label);
                placed.add(shape.label);
            }
        }
        for (const label of labels) if (!placed.has(label)) sorted.push(label);
        children.splice(0, children.length, ...sorted);
        if (sorted.length > 0) changed.add(sorted[0]);
        for (const shape of shapes) visit(shape);
    };
    visit(root);
}

interface LabelDiSnapshot {
    readonly di: AnyElement;
    readonly hadLabel: boolean;
    readonly bounds: Bounds | undefined;
}

function snapshotLabelDi(labels: AnyElement[]): LabelDiSnapshot[] {
    return labels.map((label) => {
        const di = label.labelTarget.di;
        const bounds = di.label?.bounds;
        return {
            di,
            hadLabel: Boolean(di.label),
            bounds: bounds
                ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
                : undefined,
        };
    });
}

/**
 * BpmnUpdater rewrites a label's DI bounds from the canvas label on every
 * `shape.changed` (BpmnUpdater.js:188-192), and the canvas label height is our
 * own text measurement. Put back what the incoming text said, as a full import keeps it.
 */
function restoreLabelDi(snapshots: LabelDiSnapshot[]): void {
    for (const { di, hadLabel, bounds } of snapshots) {
        if (!hadLabel) {
            di.label = undefined;
        } else if (bounds) {
            Object.assign(di.label.bounds, bounds);
        } else if (di.label) {
            di.label.bounds = undefined;
        }
    }
}

/** Writes the difference into the live definitions and canvas, past the command stack. */
function applyDirectly(
    target: IncrementalImportTarget,
    change: Extract<PeerChange, { kind: "patch" }>,
    preserveLabelDi: boolean,
): string | undefined {
    const elementRegistry = target.getService<ElementRegistryService>("elementRegistry");
    const moddle = target.getService<ModdleService>("moddle");
    const textRenderer = target.getService<TextRendererService>("textRenderer");
    const canvas = target.getService<CanvasService>("canvas");
    const eventBus = target.getService<EventBusService>("eventBus");
    const changed = new Set<AnyElement>();

    for (const item of change.items) {
        if (item.kind === "order") {
            const list = item.container[item.property] as AnyElement[];
            const byId = new Map(list.map((member) => [member.id, member]));
            list.splice(0, list.length, ...item.ids.map((id) => byId.get(id)));
            continue;
        }
        if (item.kind === "name") {
            const element = elementRegistry.get(item.id);
            if (!element) return `no canvas element for ${item.id}`;
            const businessObject = element.businessObject;
            if (isLabelExternal(businessObject) && !element.label && item.name) {
                return `${item.id} needs a new label shape`;
            }
            businessObject.name = item.name;
            changed.add(element);
            continue;
        }
        const element = elementRegistry.get(item.elementId);
        if (!element?.di) return `no canvas element for ${item.elementId}`;
        const di = element.di;
        if (item.kind === "bounds") {
            Object.assign(di.bounds, item.bounds);
            Object.assign(element, item.bounds);
            changed.add(element);
        } else if (item.kind === "waypoints") {
            di.waypoint = item.waypoints.map((point) => {
                const waypoint = moddle.create("dc:Point", { x: point.x, y: point.y });
                waypoint.$parent = di;
                return waypoint;
            });
            element.waypoints = item.waypoints.map(({ x, y }) => ({ x, y }));
            changed.add(element);
        } else {
            if (item.incomingLabel) {
                item.incomingLabel.$parent = di;
                di.label = item.incomingLabel;
            } else {
                delete di.label;
            }
            changed.add(element);
        }
    }

    for (const element of [...changed]) {
        const label = element.label;
        if (!label) continue;
        Object.assign(label, importedLabelBounds(element, textRenderer));
        label.hidden = element.hidden || !getLabel(element);
        changed.add(label);
    }

    for (const root of canvas.getRootElements()) {
        const order = change.planeOrders.get(root.businessObject?.id);
        if (!order) continue;
        const current = canvasDiOrder(root);
        if (current.length !== order.length) return `plane ${root.id} draws other elements`;
        if (current.some((id, index) => id !== order[index])) {
            reorderLikePlane(root, order, changed);
        }
    }

    const labelDi = preserveLabelDi
        ? snapshotLabelDi([...changed].filter((element) => element.labelTarget))
        : [];
    if (changed.size > 0) eventBus.fire("elements.changed", { elements: [...changed] });
    restoreLabelDi(labelDi);
    return undefined;
}

/** Replays the difference through modeling, so it lands on the command stack. */
function applyThroughModeling(
    target: IncrementalImportTarget,
    change: Extract<PeerChange, { kind: "patch" }>,
): string | undefined {
    const elementRegistry = target.getService<ElementRegistryService>("elementRegistry");
    const modeling = target.getService<ModelingService>("modeling");
    const moved = new Set<AnyElement>();
    const deltas = new Map<string, AnyElement[]>();

    for (const item of change.items) {
        if (item.kind === "order") return "an order change is not replayed through modeling";
        if (item.kind === "name") {
            const element = elementRegistry.get(item.id);
            if (!element) return `no canvas element for ${item.id}`;
            modeling.updateLabel(element, item.name);
        } else if (item.kind === "bounds") {
            const shape = elementRegistry.get(item.elementId);
            if (!shape) return `no canvas element for ${item.elementId}`;
            const { before, bounds } = item;
            if (before.width !== bounds.width || before.height !== bounds.height) {
                modeling.resizeShape(shape, bounds);
                continue;
            }
            const key = `${bounds.x - before.x},${bounds.y - before.y}`;
            deltas.set(key, [...(deltas.get(key) ?? []), shape]);
            moved.add(shape);
        }
    }
    for (const [key, shapes] of deltas) {
        const [x, y] = key.split(",").map(Number);
        modeling.moveElements(shapes, { x, y });
    }
    for (const item of change.items) {
        if (item.kind !== "waypoints") continue;
        const connection = elementRegistry.get(item.elementId);
        if (!connection) return `no canvas element for ${item.elementId}`;
        // Modeling lays out a moved shape's connections itself; the byte check judges it.
        if (moved.has(connection.source) || moved.has(connection.target)) continue;
        modeling.updateWaypoints(
            connection,
            item.waypoints.map(({ x, y }) => ({ x, y })),
        );
    }
    return undefined;
}

export interface IncrementalImportOptions {
    readonly strategy?: ApplyStrategy;
    /** Skip the full import on a rejected patch (for measurements that do it themselves). */
    readonly skipFallback?: boolean;
    /**
     * Chain spike variant: keep the incoming label DI bounds instead of our
     * measured ones, and apply an order change of flowElements/artifacts/flowNodeRef.
     */
    readonly chainFixes?: boolean;
    /**
     * Chain spike variant: compare the patched export with our own serialization
     * of the parsed incoming tree instead of the incoming bytes, so a foreign
     * serializer's attribute or namespace order does not reject the patch.
     */
    readonly ownSerializerCheck?: boolean;
}

export async function importIncrementally(
    target: IncrementalImportTarget,
    incomingXml: string,
    {
        strategy = "direct",
        skipFallback = false,
        chainFixes = false,
        ownSerializerCheck = false,
    }: IncrementalImportOptions = {},
): Promise<PatchOutcome> {
    const timings: PatchTimings = {
        parse: 0,
        compare: 0,
        apply: 0,
        export: 0,
        byteCompare: 0,
        ownSerialize: 0,
        fallback: 0,
        total: 0,
    };
    const started = performance.now();
    let mark = started;
    const lap = (): number => {
        const now = performance.now();
        const elapsed = now - mark;
        mark = now;
        return elapsed;
    };

    const fallback = async (
        reason: string,
        items: number,
        difference?: PatchOutcome["firstDifference"],
        rejectedExport?: string,
        expectedText?: string,
    ): Promise<PatchOutcome> => {
        lap();
        if (!skipFallback) await target.reloadDiagram(incomingXml);
        timings.fallback = lap();
        timings.total = performance.now() - started;
        return {
            result: "fallback",
            reason,
            timings,
            items,
            firstDifference: difference,
            rejectedExport,
            expectedText,
        };
    };

    const moddle = target.getService<ModdleService>("moddle");
    const bpmnjs = target.getService<BpmnJsInstance>("bpmnjs");
    let parsed: { rootElement: ModdleElement; warnings: unknown[] };
    try {
        parsed = await moddle.fromXML(incomingXml, "bpmn:Definitions");
    } catch (error) {
        timings.parse = lap();
        return fallback(`not well-formed: ${String(error)}`, 0);
    }
    timings.parse = lap();
    if (parsed.warnings.length > 0) {
        return fallback(`parse warnings: ${parsed.warnings.length}`, 0);
    }

    const change = comparePeerChange(bpmnjs.getDefinitions(), parsed.rootElement, {
        containmentOrder: chainFixes,
    });
    timings.compare = lap();
    if (change.kind === "structural") return fallback(change.reason, 0);

    const unsupported =
        strategy === "direct"
            ? applyDirectly(target, change, chainFixes)
            : applyThroughModeling(target, change);
    timings.apply = lap();
    if (unsupported) return fallback(unsupported, change.items.length);

    const exported = exportSynchronously(bpmnjs);
    timings.export = lap();
    const expected = ownSerializerCheck
        ? (new Writer({ format: true, preamble: true }).toXML(parsed.rootElement) as string)
        : incomingXml;
    timings.ownSerialize = lap();
    const identical = exported === expected;
    timings.byteCompare = lap();
    if (!identical) {
        return fallback(
            "export differs from the incoming text",
            change.items.length,
            firstDifference(exported, expected),
            exported,
            ownSerializerCheck ? expected : undefined,
        );
    }
    timings.total = performance.now() - started;
    return { result: "patched", timings, items: change.items.length };
}
