import { getExternalLabelBounds, getLabel, isLabelExternal } from "bpmn-js/lib/util/LabelUtil";
// @ts-expect-error moddle-xml ships no declarations; the spike needs only `Writer`.
import { Writer } from "moddle-xml";

import {
    isModdleElement,
    type ModdleElement,
    walkContainment,
} from "@miragon/bpmn-modeler-diff/domain";

/*
 * SPIKE #2989 stage 2 (not for merge): patch a peer's rename, move, property
 * change or delete into the live canvas past the command stack, so the local
 * undo stack survives, and tell from the stack which entries the patch makes
 * unsafe.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

export interface Bounds {
    x: number;
    y: number;
    width: number;
    height: number;
}
export interface Point {
    x: number;
    y: number;
}

export interface PatchPlan {
    readonly props: { id: string; key: string; nsName: string; value: unknown; own: boolean }[];
    readonly bounds: { elementId: string; bounds: Bounds }[];
    readonly waypoints: { elementId: string; waypoints: Point[] }[];
    readonly labels: { elementId: string; incomingLabel: ModdleElement | undefined }[];
    /** Sequence flows whose source or target changed, by the new ids. */
    readonly reconnects: { id: string; source: string; target: string }[];
    /** Elements whose unknown attributes ($attrs, namespace declarations included) changed. */
    readonly attrs: { live: ModdleElement; incoming: Record<string, unknown> }[];
    /** Semantic ids with a canvas element that the incoming text no longer has. */
    readonly deleted: string[];
    /** Every semantic element id the peer's change touches. */
    readonly touched: Set<string>;
}

export type Comparison = { kind: "patch"; plan: PatchPlan } | { kind: "fallback"; reason: string };

const SIMPLE_TYPES = new Set(["String", "Boolean", "Integer", "Real"]);
const DI_PREFIX = "bpmndi:";

function indexById(root: ModdleElement): Map<string, ModdleElement> {
    const byId = new Map<string, ModdleElement>();
    walkContainment(root, (element) => {
        if (typeof element.id === "string") byId.set(element.id, element);
    });
    return byId;
}

const own = (element: Any, key: string): boolean =>
    Object.prototype.hasOwnProperty.call(element, key) && element[key] !== undefined;

function boundsOf(value: Any): Bounds | undefined {
    if (!isModdleElement(value)) return undefined;
    const { x, y, width, height } = value as Any;
    return { x, y, width, height };
}
const sameBounds = (left?: Bounds, right?: Bounds): boolean =>
    !left || !right
        ? left === right
        : left.x === right.x &&
          left.y === right.y &&
          left.width === right.width &&
          left.height === right.height;

function pointsOf(value: unknown): Point[] {
    return Array.isArray(value)
        ? value.filter(isModdleElement).map((p: Any) => ({ x: p.x, y: p.y }))
        : [];
}
const samePoints = (left: Point[], right: Point[]): boolean =>
    left.length === right.length && left.every((p, i) => p.x === right[i].x && p.y === right[i].y);

const refId = (value: unknown): string | undefined =>
    isModdleElement(value) ? (value.id as string | undefined) : undefined;

/** Simple, non-reference attributes of a semantic element, by local key. */
function simpleProperties(element: Any): { key: string; nsName: string }[] {
    return (element.$descriptor.properties ?? [])
        .filter(
            (p: Any) => !p.isMany && !p.isReference && SIMPLE_TYPES.has(p.type) && p.name !== "id",
        )
        .map((p: Any) => ({ key: p.name as string, nsName: p.ns.name as string }));
}

/**
 * Compares the live definitions with the parsed incoming tree as far as a
 * rename, a move, a simple property change or a delete goes; everything else
 * falls back. Deliberately incomplete: the export check is the completeness check.
 */
export function comparePeerChange(
    live: ModdleElement,
    incoming: ModdleElement,
    hasCanvasElement: (id: string) => boolean,
): Comparison {
    const liveById = indexById(live);
    const incomingById = indexById(incoming);
    const plan: PatchPlan = {
        props: [],
        bounds: [],
        waypoints: [],
        labels: [],
        reconnects: [],
        attrs: [],
        deleted: [],
        touched: new Set(),
    };
    const sameAttrs = (left: Any, right: Any): boolean =>
        JSON.stringify(Object.entries(left.$attrs ?? {})) ===
        JSON.stringify(Object.entries(right.$attrs ?? {}));
    if (typeof live.id !== "string" && !sameAttrs(live, incoming))
        plan.attrs.push({ live, incoming: { ...incoming.$attrs } });
    for (const id of incomingById.keys()) {
        if (!liveById.has(id)) return { kind: "fallback", reason: `${id} added` };
    }
    for (const [id, current] of liveById) {
        if (incomingById.has(id)) continue;
        if (current.$type.startsWith(DI_PREFIX)) continue;
        if (!hasCanvasElement(id)) return { kind: "fallback", reason: `${id} removed, not drawn` };
        plan.deleted.push(id);
        plan.touched.add(id);
    }
    for (const [id, next] of incomingById) {
        const current: Any = liveById.get(id)!;
        if (current.$type !== next.$type) return { kind: "fallback", reason: `${id} retyped` };
        if (refId(current.$parent) !== refId(next.$parent)) {
            return { kind: "fallback", reason: `${id} reparented` };
        }
        if (!sameAttrs(current, next)) {
            plan.attrs.push({ live: current, incoming: { ...(next as Any).$attrs } });
            const owner = next.$type.startsWith(DI_PREFIX) ? refId((next as Any).bpmnElement) : id;
            // Namespace declarations on the definitions change no element.
            if (owner && next.$type !== "bpmn:Definitions") plan.touched.add(owner);
        }
        if (next.$type === "bpmndi:BPMNShape" || next.$type === "bpmndi:BPMNEdge") {
            const elementId = refId(next.bpmnElement);
            if (!elementId || elementId !== refId(current.bpmnElement)) {
                return { kind: "fallback", reason: `${id} draws another element` };
            }
            if (next.$type === "bpmndi:BPMNShape") {
                const bounds = boundsOf(next.bounds);
                if (!bounds) return { kind: "fallback", reason: `${id} has no bounds` };
                if (!sameBounds(boundsOf(current.bounds), bounds)) {
                    plan.bounds.push({ elementId, bounds });
                    plan.touched.add(elementId);
                }
                if (next.isExpanded !== current.isExpanded) {
                    return { kind: "fallback", reason: `${id} expanded or collapsed` };
                }
            } else {
                const waypoints = pointsOf(next.waypoint);
                if (!samePoints(pointsOf(current.waypoint), waypoints)) {
                    plan.waypoints.push({ elementId, waypoints });
                    plan.touched.add(elementId);
                }
            }
            if (
                isModdleElement(current.label) !== isModdleElement(next.label) ||
                !sameBounds(boundsOf(current.label?.bounds), boundsOf((next as Any).label?.bounds))
            ) {
                plan.labels.push({
                    elementId,
                    incomingLabel: isModdleElement(next.label) ? next.label : undefined,
                });
                plan.touched.add(elementId);
            }
            continue;
        }
        if (next.$type.startsWith(DI_PREFIX)) continue;
        for (const { key, nsName } of simpleProperties(next)) {
            const before = own(current, key) ? current[key] : undefined;
            const after = own(next, key) ? (next as Any)[key] : undefined;
            if (before !== after) {
                plan.props.push({ id, key, nsName, value: after, own: own(next, key) });
                plan.touched.add(id);
            }
        }
        if (
            next.$type === "bpmn:SequenceFlow" &&
            (refId(current.sourceRef) !== refId((next as Any).sourceRef) ||
                refId(current.targetRef) !== refId((next as Any).targetRef))
        ) {
            const source = refId((next as Any).sourceRef);
            const target = refId((next as Any).targetRef);
            if (!source || !target || !hasCanvasElement(source) || !hasCanvasElement(target)) {
                return { kind: "fallback", reason: `${id} reconnected to an undrawn end` };
            }
            plan.reconnects.push({ id, source, target });
            for (const touched of [
                id,
                source,
                target,
                refId(current.sourceRef),
                refId(current.targetRef),
            ]) {
                if (touched) plan.touched.add(touched);
            }
            continue;
        }
        for (const reference of ["sourceRef", "targetRef", "attachedToRef", "default"]) {
            if (refId(current[reference]) !== refId((next as Any)[reference])) {
                return { kind: "fallback", reason: `${id} changed ${reference}` };
            }
        }
    }
    return { kind: "patch", plan };
}

interface Services {
    elementRegistry: Any;
    canvas: Any;
    eventBus: Any;
    moddle: Any;
    textRenderer: Any;
    bpmnUpdater: Any;
    bpmnImporter: Any;
}

function importedLabelBounds(target: Any, textRenderer: Any): Bounds {
    const di = target.di;
    let bounds: Bounds = getExternalLabelBounds(di, target);
    const text = getLabel(target);
    if (text && di.label?.bounds && bounds.width > 0) {
        const dimensions = textRenderer.getDimensions(text, {
            box: bounds,
            style: textRenderer.getExternalStyle(),
        });
        bounds = { ...bounds, height: Math.ceil(dimensions.height) };
    } else if (text) {
        bounds = textRenderer.getExternalLabelBounds(bounds, text);
    }
    return {
        x: Math.round(bounds.x),
        y: Math.round(bounds.y),
        width: Math.round(bounds.width),
        height: Math.round(bounds.height),
    };
}

/** Removes a drawn element the way the delete commands do, past the stack. */
function removeDirectly(element: Any, services: Services): void {
    const { canvas, bpmnUpdater } = services;
    if (!element.parent) return;
    const connections = [...(element.incoming ?? []), ...(element.outgoing ?? [])];
    for (const connection of connections) removeDirectly(connection, services);
    for (const child of [...(element.children ?? [])]) removeDirectly(child, services);
    if (element.label) {
        canvas.removeShape(element.label);
    }
    const oldParent = element.parent;
    if (element.waypoints) {
        canvas.removeConnection(element);
        element.source = null;
        element.target = null;
        bpmnUpdater.updateConnection({ connection: element });
    } else {
        canvas.removeShape(element);
    }
    bpmnUpdater.updateParent(element, oldParent);
}

/**
 * Writes the plan into the live definitions and the canvas without the
 * command stack, keeping every surviving element object. A reason when the
 * plan needs something this prototype cannot draw.
 */
export function applyPlan(plan: PatchPlan, services: Services): string | undefined {
    const { elementRegistry, moddle, textRenderer, eventBus } = services;
    const changed = new Set<Any>();

    for (const { live, incoming } of plan.attrs) {
        const attrs = (live as Any).$attrs;
        for (const key of Object.keys(attrs)) delete attrs[key];
        Object.assign(attrs, incoming);
    }
    for (const { id, source, target } of plan.reconnects) {
        const connection = elementRegistry.get(id);
        if (!connection?.waypoints) return `no connection for ${id}`;
        connection.source = elementRegistry.get(source);
        connection.target = elementRegistry.get(target);
        services.bpmnUpdater.updateConnection({ connection });
        changed.add(connection);
    }
    for (const id of plan.deleted) {
        const element = elementRegistry.get(id);
        if (element) removeDirectly(element, services);
    }
    for (const prop of plan.props) {
        const element = elementRegistry.get(prop.id);
        const businessObject = element?.businessObject;
        if (!businessObject || businessObject.id !== prop.id) {
            return `${prop.id} is not a drawn element`;
        }
        if (prop.own) businessObject.set(prop.nsName, prop.value);
        else delete businessObject[prop.key];
        changed.add(element);
        if (element.label) changed.add(element.label);
    }
    for (const { elementId, bounds } of plan.bounds) {
        const element = elementRegistry.get(elementId);
        if (!element?.di) return `no shape for ${elementId}`;
        Object.assign(element.di.bounds, bounds);
        Object.assign(element, bounds);
        changed.add(element);
    }
    for (const { elementId, waypoints } of plan.waypoints) {
        const element = elementRegistry.get(elementId);
        if (!element?.di) return `no edge for ${elementId}`;
        element.di.waypoint = waypoints.map((point) => {
            const waypoint = moddle.create("dc:Point", { x: point.x, y: point.y });
            waypoint.$parent = element.di;
            return waypoint;
        });
        element.waypoints = waypoints.map(({ x, y }) => ({ x, y }));
        changed.add(element);
    }
    for (const { elementId, incomingLabel } of plan.labels) {
        const element = elementRegistry.get(elementId);
        if (!element?.di) return `no shape for ${elementId}`;
        if (incomingLabel) {
            incomingLabel.$parent = element.di;
            element.di.label = incomingLabel;
        } else {
            delete element.di.label;
        }
        changed.add(element);
    }
    for (const element of [...changed]) {
        if (
            !element.labelTarget &&
            !element.label &&
            isLabelExternal(element.businessObject) &&
            getLabel(element)
        ) {
            // As the importer draws it: a named element with an external label gets a label shape.
            services.bpmnImporter.addLabel(element.businessObject, element.di, element);
            changed.add(element.label);
            continue;
        }
        const label = element.label;
        if (!label || element.labelTarget) continue;
        if (!getLabel(element) && !label.hidden) {
            return `${element.id} lost its label text: needs a label removal`;
        }
        Object.assign(label, importedLabelBounds(element, textRenderer));
        label.hidden = element.hidden || !getLabel(element);
        changed.add(label);
    }
    // BpmnUpdater writes the canvas label's measured bounds into the DI on
    // shape.changed; keep what the incoming text said, as a full import does.
    const labelDi = [...changed]
        .filter((element) => element.labelTarget)
        .map((label) => {
            const di = label.labelTarget.di;
            return { di, label: di.label, bounds: boundsOf(di.label?.bounds) };
        });
    if (changed.size > 0) eventBus.fire("elements.changed", { elements: [...changed] });
    for (const { di, label, bounds } of labelDi) {
        di.label = label;
        if (label && bounds) Object.assign(label.bounds, bounds);
    }
    return undefined;
}

/** `saveXML` without the promise, with the same events. */
export function exportSynchronously(bpmnjs: Any): string {
    let definitions = bpmnjs.getDefinitions();
    definitions = bpmnjs._emit("saveXML.start", { definitions }) ?? definitions;
    let xml: string = new Writer({ format: true, preamble: true }).toXML(definitions).xml;
    xml = bpmnjs._emit("saveXML.serialized", { xml }) ?? xml;
    bpmnjs._emit("saveXML.done", { xml });
    return xml;
}

export const ownSerialization = (root: ModdleElement): string =>
    new Writer({ format: true, preamble: true }).toXML(root).xml;

const normalize = (text: string): string => text.replace(/\r\n/g, "\n");

export interface PatchOutcome {
    readonly result: "patched" | "fallback";
    readonly reason?: string;
    readonly plan?: PatchPlan;
    readonly timings: Record<"parse" | "compare" | "apply" | "export" | "ownSerialize", number>;
    readonly firstDifference?: string;
    readonly texts?: { exported: string; expected: string };
}

export interface PatchTarget {
    getService<T = Any>(name: string): T;
}

/**
 * Parse, compare, patch, then the #2989 safety net: the export must equal our
 * own serialization of the incoming tree. A fallback leaves the full import to
 * the caller; a rejected patch has already changed the canvas.
 */
export async function patchPeerChange(
    target: PatchTarget,
    incomingXml: string,
): Promise<PatchOutcome> {
    const timings = { parse: 0, compare: 0, apply: 0, export: 0, ownSerialize: 0 };
    let mark = performance.now();
    const lap = (): number => {
        const now = performance.now();
        const elapsed = now - mark;
        mark = now;
        return elapsed;
    };
    const moddle = target.getService("moddle");
    const bpmnjs = target.getService("bpmnjs");
    const elementRegistry = target.getService("elementRegistry");
    const parsed = await moddle.fromXML(incomingXml, "bpmn:Definitions");
    timings.parse = lap();
    if (parsed.warnings.length > 0) {
        return { result: "fallback", reason: "parse warnings", timings };
    }
    const comparison = comparePeerChange(bpmnjs.getDefinitions(), parsed.rootElement, (id) =>
        Boolean(elementRegistry.get(id)),
    );
    timings.compare = lap();
    if (comparison.kind === "fallback") {
        return { result: "fallback", reason: comparison.reason, timings };
    }
    const unsupported = applyPlan(comparison.plan, {
        elementRegistry,
        canvas: target.getService("canvas"),
        eventBus: target.getService("eventBus"),
        moddle,
        textRenderer: target.getService("textRenderer"),
        bpmnUpdater: target.getService("bpmnUpdater"),
        bpmnImporter: target.getService("bpmnImporter"),
    });
    timings.apply = lap();
    if (unsupported) {
        return { result: "fallback", reason: unsupported, plan: comparison.plan, timings };
    }
    const exported = normalize(exportSynchronously(bpmnjs));
    timings.export = lap();
    const expected = normalize(ownSerialization(parsed.rootElement));
    timings.ownSerialize = lap();
    if (exported !== expected) {
        let offset = 0;
        while (offset < expected.length && exported[offset] === expected[offset]) offset++;
        return {
            result: "fallback",
            reason: "export differs from our serialization of the incoming text",
            plan: comparison.plan,
            timings,
            texts: { exported, expected },
            firstDifference: `exported «${exported.slice(Math.max(0, offset - 80), offset + 80)}» expected «${expected.slice(Math.max(0, offset - 80), offset + 80)}»`,
        };
    }
    return { result: "patched", plan: comparison.plan, timings };
}

/* ------------------------------------------------------------------------ */
/* The rule: which ids the stack's entries hold.                             */
/* ------------------------------------------------------------------------ */

const PARENT_KEYS = new Set([
    "parent",
    "oldParent",
    "newParent",
    "host",
    "oldHost",
    "newHost",
    "newRoot",
    "oldRoot",
    "rootElement",
]);

const isDiagramElement = (value: Any): boolean =>
    value !== null &&
    typeof value === "object" &&
    typeof value.id === "string" &&
    "businessObject" in value;

const isModdle = (value: Any): boolean =>
    value !== null && typeof value === "object" && typeof value.$type === "string";

function moddleOwnerId(value: Any): string | undefined {
    let current = value;
    while (current) {
        if (current.bpmnElement?.id) return current.bpmnElement.id;
        if (typeof current.id === "string" && !current.$type.startsWith(DI_PREFIX)) {
            return current.id;
        }
        current = current.$parent;
    }
    return undefined;
}

export interface StackReferences {
    /** Element ids an entry holds, parents and hosts left out. */
    readonly direct: Set<string>;
    /** Parents, hosts and roots an entry holds. */
    readonly parents: Set<string>;
    /** Sources and targets of every connection in `direct`. */
    readonly connectionEnds: Set<string>;
    /** Per stack position (undo side 0..idx, redo side after), the direct ids. */
    readonly perEntry: { index: number; command: string; ids: string[] }[];
    /** Where each id was first found: `command.key.path`. */
    readonly paths: Record<string, string>;
}

/**
 * Collects the element ids every action on the stack holds in its context.
 * Walks plain objects and arrays three levels deep; stops at diagram and
 * moddle elements, which it records.
 */
export function stackReferences(commandStack: Any): StackReferences {
    const direct = new Set<string>();
    const parents = new Set<string>();
    const connectionEnds = new Set<string>();
    const perEntry: StackReferences["perEntry"] = [];
    const paths: Record<string, string> = {};
    let path: string[] = [];
    const note = (id: string) => {
        paths[id] ??= path.join(".");
    };
    const visit = (
        value: Any,
        depth: number,
        key: string,
        into: Set<string>,
        entry: Set<string>,
    ) => {
        if (value === null || typeof value !== "object" || depth > 3) return;
        const target = PARENT_KEYS.has(key) ? parents : into;
        if (isDiagramElement(value)) {
            const id = value.labelTarget ? value.labelTarget.id : value.id;
            note(id);
            target.add(id);
            if (target !== parents) entry.add(id);
            if (target !== parents && value.waypoints) {
                if (value.source) connectionEnds.add(value.source.id);
                if (value.target) connectionEnds.add(value.target.id);
            }
            return;
        }
        if (isModdle(value)) {
            const id = moddleOwnerId(value);
            if (id) {
                note(id);
                target.add(id);
                if (target !== parents) entry.add(id);
            }
            return;
        }
        if (Array.isArray(value)) {
            for (const item of value) visit(item, depth + 1, key, into, entry);
            return;
        }
        if (Object.getPrototypeOf(value) !== Object.prototype) return;
        for (const [childKey, child] of Object.entries(value)) {
            path.push(childKey);
            visit(child, depth + 1, childKey, into, entry);
            path.pop();
        }
    };
    (commandStack._stack as Any[]).forEach((action, index) => {
        const entry = new Set<string>();
        path = [action.command];
        visit(action.context, 0, "", direct, entry);
        perEntry.push({ index, command: action.command, ids: [...entry] });
    });
    return { direct, parents, connectionEnds, perEntry, paths };
}

/* ------------------------------------------------------------------------ */
/* The finer rule: per aspect (existence, geometry, property key).           */
/* ------------------------------------------------------------------------ */

const PROPERTY_COMMANDS = new Set([
    "element.updateProperties",
    "element.updateModdleProperties",
    "element.updateLabel",
]);
// Commands that move no geometry and hold elements only to find them.
const BOOKKEEPING_COMMANDS = new Set([
    "id.updateClaim",
    "lane.updateRefs",
    "group.updateRefs",
    "elements.delete",
]);

export interface AspectReferences {
    /** Every id an entry holds (parents left out): a peer's delete or reconnect of one is unsafe. */
    readonly existence: Set<string>;
    /** Ids whose geometry an entry stores absolutely or re-lays out. */
    readonly geometry: Set<string>;
    /** `id#key` an entry stores an old and a new value for. */
    readonly properties: Set<string>;
}

export function aspectReferences(
    commandStack: Any,
    include: (index: number) => boolean = () => true,
): AspectReferences {
    const existence = new Set<string>();
    const geometry = new Set<string>();
    const properties = new Set<string>();
    const { perEntry } = stackReferences(commandStack);
    (commandStack._stack as Any[]).forEach((action, index) => {
        if (!include(index)) return;
        const ids = perEntry[index].ids;
        for (const id of ids) existence.add(id);
        const context = action.context;
        if (PROPERTY_COMMANDS.has(action.command)) {
            const owner =
                action.command === "element.updateModdleProperties"
                    ? moddleOwnerId(context.moddleElement)
                    : context.element?.id;
            const keys =
                action.command === "element.updateLabel"
                    ? ["name", "text"]
                    : Object.keys(context.properties ?? {}).map((key) =>
                          key.replace(/^[^:]+:/, ""),
                      );
            for (const key of keys) properties.add(`${owner}#${key}`);
            // The label DI rides along with a label update; treat it as geometry.
            if (
                action.command === "element.updateModdleProperties" &&
                context.moddleElement?.$type?.startsWith(DI_PREFIX)
            ) {
                if (owner) geometry.add(owner);
            }
            return;
        }
        if (BOOKKEEPING_COMMANDS.has(action.command)) return;
        for (const id of ids) geometry.add(id);
        // A connection's waypoints depend on both ends.
        for (const key of ["connection", "shape", "newShape"]) {
            const element = context[key];
            if (element?.waypoints) {
                if (element.source) geometry.add(element.source.id);
                if (element.target) geometry.add(element.target.id);
            }
        }
    });
    return { existence, geometry, properties };
}

export interface PeerAspects {
    readonly existence: Set<string>;
    readonly geometry: Set<string>;
    readonly properties: Set<string>;
}

export function peerAspects(plan: PatchPlan): PeerAspects {
    const existence = new Set<string>(plan.deleted);
    for (const { id } of plan.reconnects) existence.add(id);
    const geometry = new Set<string>([
        ...plan.bounds.map(({ elementId }) => elementId),
        ...plan.waypoints.map(({ elementId }) => elementId),
        ...plan.labels.map(({ elementId }) => elementId),
    ]);
    const properties = new Set(plan.props.map(({ id, key }) => `${id}#${key}`));
    return { existence, geometry, properties };
}

/** The ids or `id#key`s where the peer's change meets the stack; empty when the stack can stay. */
export function aspectConflicts(stack: AspectReferences, peer: PeerAspects): string[] {
    return [
        ...[...peer.existence].filter((id) => stack.existence.has(id)).map((id) => `exists:${id}`),
        ...[...peer.geometry].filter((id) => stack.geometry.has(id)).map((id) => `geometry:${id}`),
        ...[...peer.properties]
            .filter((key) => stack.properties.has(key))
            .map((key) => `property:${key}`),
    ];
}

/* ------------------------------------------------------------------------ */
/* The policy: trim the stack at the newest conflicting entry.               */
/* ------------------------------------------------------------------------ */

export interface TrimOutcome {
    /** Undoable user steps (action groups) dropped from the bottom of the stack. */
    readonly droppedUndo: number;
    /** Redoable user steps dropped from the top. */
    readonly droppedRedo: number;
    readonly keptUndo: number;
    readonly keptRedo: number;
}

/**
 * Drops the newest undo step whose actions conflict with the peer's change
 * and every older one, and the first conflicting redo step and every later
 * one. What stays is a suffix (undo) and a prefix (redo) of the history that
 * holds nothing the peer changed.
 */
export function trimConflicting(commandStack: Any, plan: PatchPlan): TrimOutcome {
    const stack = commandStack._stack as Any[];
    const peer = peerAspects(plan);
    const groups: { id: number; from: number; to: number }[] = [];
    stack.forEach((action, index) => {
        const last = groups[groups.length - 1];
        if (last && last.id === action.id) last.to = index;
        else groups.push({ id: action.id, from: index, to: index });
    });
    const conflicts = (group: { from: number; to: number }) =>
        aspectConflicts(
            aspectReferences(commandStack, (index) => index >= group.from && index <= group.to),
            peer,
        ).length > 0;
    const undoGroups = groups.filter((group) => group.to <= commandStack._stackIdx);
    const redoGroups = groups.filter((group) => group.from > commandStack._stackIdx);
    let cutUndo = -1;
    undoGroups.forEach((group, index) => {
        if (conflicts(group)) cutUndo = index;
    });
    const cutRedo = redoGroups.findIndex(conflicts);
    if (cutRedo >= 0) stack.length = redoGroups[cutRedo].from;
    if (cutUndo >= 0) {
        const removed = undoGroups[cutUndo].to + 1;
        stack.splice(0, removed);
        commandStack._stackIdx -= removed;
    }
    if (cutUndo >= 0 || cutRedo >= 0) commandStack._fire("changed", { trigger: "clear" });
    return {
        droppedUndo: cutUndo + 1,
        droppedRedo: cutRedo >= 0 ? redoGroups.length - cutRedo : 0,
        keptUndo: undoGroups.length - (cutUndo + 1),
        keptRedo: cutRedo >= 0 ? cutRedo : redoGroups.length,
    };
}
