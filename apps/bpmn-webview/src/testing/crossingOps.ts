import { appendedTaskId, type OpKind, type PlannedOp } from "./crossingSchedule";
import { type ElementFacts, elementFacts, type FactName } from "./modelFacts";
import { type GraphFlow, modelGraph } from "./modelGraph";
import {
    addBendpoint,
    appendTask,
    attributesDropped,
    moveShapeWithEdges,
    nameIn,
    removeAppendedTask,
    renameElement,
    replaceTaskType,
    setDocumentation,
} from "./peerEdits";
import type { SurfaceInjector } from "./surfaceServices";

/**
 * One edit of a crossing run, made in the editor through bpmn-js or, for a
 * peer, as the text it writes, and what it must leave in the model if kept.
 */

/** The stepped runs' kinds, and edits only the editor makes: a delete and its undo, a job header, retries. */
export type EditKind = OpKind | "removeAndUndo" | "header" | "retries";

export interface Edit extends Omit<PlannedOp, "kind"> {
    readonly kind: EditKind;
}

/** A fact the edit must leave: equal to a value, holding a marker, or the element gone. */
export type Expectation =
    | { readonly id: string; readonly fact: FactName; readonly equals: string }
    | { readonly id: string; readonly fact: FactName; readonly includes: string }
    | { readonly id: string; readonly fact: "tag"; readonly absent: true };

/** A fact an edit may change; `*` any fact of the element. */
export interface FactWrite {
    readonly id: string;
    readonly fact: FactName | "*";
}

export interface OpEffect {
    readonly edit: Edit;
    readonly expects: readonly Expectation[];
    readonly writes: readonly FactWrite[];
}

/** An edit the element does not take, or an element no longer there. */
export interface Skipped {
    readonly skipped: string;
}

export type OpOutcome<T> = T | Skipped;

export interface EditOptions {
    /** An appended task becomes a service task of this job type. */
    readonly appendedJobType?: string;
}

const MODEL_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";

const REPLACEMENT: Readonly<Record<string, string>> = {
    task: "userTask",
    userTask: "manualTask",
    manualTask: "userTask",
    serviceTask: "sendTask",
    sendTask: "serviceTask",
};

/** The task kind a `replace` turns a task of `kind` into. */
function replacementOf(kind: string): string | undefined {
    return REPLACEMENT[kind];
}

/** The marker a rename, a documentation or an append writes. */
function markerOf(tag: string): string {
    return `[${tag}]`;
}

export function isSkipped<T extends object>(outcome: OpOutcome<T>): outcome is Skipped {
    return "skipped" in outcome;
}

/**
 * Runs `run` with `Math.random` drawn from `random`, so the ids bpmn-js
 * generates for new flows and drawings follow the seed.
 */
export function withSeededRandom<T>(random: () => number, run: () => T): T {
    const original = Math.random;
    Math.random = random;
    try {
        return run();
    } finally {
        Math.random = original;
    }
}

interface Bo {
    readonly id: string;
    readonly name?: string;
    readonly $type: string;
    readonly $attrs?: Readonly<Record<string, unknown>>;
    readonly $descriptor?: {
        readonly properties: ReadonlyArray<{
            readonly name: string;
            readonly isAttr?: boolean;
            readonly ns: { readonly prefix: string; readonly localName: string };
        }>;
    };
    readonly extensionElements?: { readonly values?: Bo[] };
    readonly values?: Bo[];
    $instanceOf(type: string): boolean;
}

interface Shape {
    readonly id: string;
    readonly type: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly businessObject: Bo;
    readonly parent?: { readonly businessObject?: Bo };
    readonly incoming?: Connection[];
    readonly outgoing?: Connection[];
}

interface Point {
    readonly x: number;
    readonly y: number;
}

interface Connection extends Shape {
    readonly waypoints: Point[];
    readonly source: Shape;
    readonly target: Shape;
}

interface Modeling {
    updateLabel(element: Shape, label: string): void;
    moveElements(elements: Shape[], delta: Point): void;
    removeElements(elements: Shape[]): void;
    appendShape(source: Shape, shape: Shape, position: Point): Shape;
    updateProperties(element: Shape, properties: Record<string, unknown>): void;
    updateModdleProperties(
        element: Shape,
        moddleElement: Bo,
        properties: Record<string, unknown>,
    ): void;
    updateWaypoints(connection: Shape, waypoints: Point[]): void;
}

interface Moddle {
    create(type: string, properties?: Record<string, unknown>): Bo;
}

/** Makes `edit` in the editor through bpmn-js, as a person would. */
export function applyLocalEdit(
    surface: SurfaceInjector,
    edit: Edit,
    random: () => number,
    options: EditOptions = {},
): OpOutcome<OpEffect> {
    const element = surface
        .get<{ get(id: string): Shape | undefined }>("elementRegistry")
        .get(edit.target);
    if (!element) return { skipped: `${edit.target} is not on the canvas` };
    const modeling = surface.get<Modeling>("modeling");
    const moddle = surface.get<Moddle>("moddle");
    const marker = markerOf(edit.tag);
    const flowOf = (connection: Connection): GraphFlow => ({
        id: connection.id,
        source: connection.source.id,
        target: connection.target.id,
    });
    const flowsAt = (shape: Shape): GraphFlow[] =>
        "waypoints" in shape
            ? [flowOf(shape as Connection)]
            : [...(shape.incoming ?? []), ...(shape.outgoing ?? [])].map(flowOf);
    // Read before the edit: a delete takes the element's flows with it.
    const flows = flowsAt(element);
    const effect = (
        expects: Expectation[],
        created: string[] = [],
        changed: FactWrite[] = [],
    ): OpEffect => ({
        edit,
        expects,
        writes: writesOf(edit, flows, created, changed),
    });
    try {
        return withSeededRandom(random, () => {
            switch (edit.kind) {
                case "rename": {
                    modeling.updateLabel(
                        element,
                        `${element.businessObject.name ?? ""} ${marker}`.trim(),
                    );
                    return effect([{ id: edit.target, fact: "attr:name", includes: marker }]);
                }
                case "move": {
                    modeling.moveElements([element], { x: 0, y: edit.dy });
                    return effect([
                        { id: edit.target, fact: "di.bounds", equals: boundsFact(element) },
                    ]);
                }
                case "documentation": {
                    modeling.updateProperties(element, {
                        documentation: [moddle.create("bpmn:Documentation", { text: marker })],
                    });
                    return effect([
                        { id: edit.target, fact: "child:documentation", includes: marker },
                    ]);
                }
                case "waypoint": {
                    const connection = element as Connection;
                    const [first, ...rest] = connection.waypoints;
                    modeling.updateWaypoints(connection, [
                        first,
                        bendOf(first, rest.at(-1) ?? first, edit.dy),
                        ...rest,
                    ]);
                    return effect([
                        {
                            id: edit.target,
                            fact: "di.waypoints",
                            equals: waypointsFact(connection.waypoints),
                        },
                    ]);
                }
                case "replace": {
                    const kind = replacementOf(kindOf(element.type));
                    if (!kind) return { skipped: `${element.type} has no replacement` };
                    const replaced = surface
                        .get<{ replaceElement(element: Shape, target: { type: string }): Shape }>(
                            "bpmnReplace",
                        )
                        .replaceElement(element, { type: typeOf(kind) });
                    return effect(
                        [{ id: edit.target, fact: "tag", equals: `{${MODEL_NS}}${kind}` }],
                        [],
                        attributesChanged(element.businessObject, replaced.businessObject),
                    );
                }
                case "append": {
                    const id = appendedTaskId(edit.tag);
                    const type = options.appendedJobType ? "bpmn:ServiceTask" : "bpmn:Task";
                    const businessObject = surface
                        .get<{ create(type: string, properties: Record<string, unknown>): Bo }>(
                            "bpmnFactory",
                        )
                        .create(type, { id });
                    const shape = surface
                        .get<{ createShape(attrs: Record<string, unknown>): Shape }>(
                            "elementFactory",
                        )
                        .createShape({ type, businessObject });
                    const appended = modeling.appendShape(element, shape, {
                        x: element.x + element.width / 2,
                        y: element.y + element.height / 2 + 3 * edit.dy,
                    });
                    modeling.updateLabel(appended, marker);
                    if (options.appendedJobType) {
                        modeling.updateProperties(appended, {
                            extensionElements: taskDefinition(moddle, options.appendedJobType),
                        });
                    }
                    const flow = appended.incoming?.[0]?.id ?? "";
                    return effect(
                        [
                            { id: appended.id, fact: "attr:name", includes: marker },
                            {
                                id: appended.id,
                                fact: "parent",
                                equals: element.parent?.businessObject?.id ?? "",
                            },
                            { id: flow, fact: "attr:sourceRef", equals: edit.target },
                            { id: flow, fact: "attr:targetRef", equals: appended.id },
                        ],
                        [appended.id, flow],
                    );
                }
                case "remove":
                case "removeAndUndo": {
                    modeling.removeElements([element]);
                    if (edit.kind === "removeAndUndo") {
                        surface.get<{ undo(): void }>("commandStack").undo();
                        return effect([]);
                    }
                    return effect([{ id: edit.target, fact: "tag", absent: true }]);
                }
                case "header": {
                    const headers = extensionOf(element, "zeebe:TaskHeaders");
                    if (!headers) return { skipped: `${edit.target} has no task headers` };
                    modeling.updateModdleProperties(element, headers, {
                        values: [
                            ...(headers.values ?? []),
                            moddle.create("zeebe:Header", { key: "cc", value: marker }),
                        ],
                    });
                    return effect([
                        { id: edit.target, fact: "child:extensionElements", includes: marker },
                    ]);
                }
                case "retries": {
                    const definition = extensionOf(element, "zeebe:TaskDefinition");
                    if (!definition) return { skipped: `${edit.target} has no task definition` };
                    const retries = String(3 + Math.abs(edit.dy));
                    modeling.updateModdleProperties(element, definition, { retries });
                    return effect([
                        {
                            id: edit.target,
                            fact: "child:extensionElements",
                            includes: `"${retries}"`,
                        },
                    ]);
                }
            }
        });
    } catch (error) {
        return { skipped: `${edit.kind} ${edit.target} threw: ${String(error).slice(0, 120)}` };
    }
}

/**
 * The text a peer writes for `edit`, changed only where it must, as
 * `peerEdits` does. A peer reads its own text; ids are the tag's.
 */
export function applyPeerEdit(
    text: string,
    edit: Edit,
): OpOutcome<{ text: string; effect: OpEffect }> {
    const graph = modelGraph(text);
    const node = graph.nodes.find((candidate) => candidate.id === edit.target);
    const flow = graph.flows.find((candidate) => candidate.id === edit.target);
    if (!node && !flow) return { skipped: `${edit.target} is not in the text` };
    const flowsAt = flow
        ? [flow]
        : graph.flows.filter(
              (candidate) => candidate.source === edit.target || candidate.target === edit.target,
          );
    const marker = markerOf(edit.tag);
    const done = (
        next: string,
        expects: Expectation[],
        created: string[] = [],
        changed: FactWrite[] = [],
    ) => ({
        text: next,
        effect: { edit, expects, writes: writesOf(edit, flowsAt, created, changed) },
    });
    switch (edit.kind) {
        case "rename": {
            const name = `${nameIn(text, edit.target) ?? ""} ${marker}`.trim();
            return done(renameElement(text, edit.target, name), [
                { id: edit.target, fact: "attr:name", includes: marker },
            ]);
        }
        case "move": {
            const next = moveShapeWithEdges(text, edit.target, 0, edit.dy);
            return done(next, [
                {
                    id: edit.target,
                    fact: "di.bounds",
                    equals: factIn(next, edit.target, "di.bounds"),
                },
            ]);
        }
        case "documentation":
            return done(setDocumentation(text, edit.target, marker), [
                { id: edit.target, fact: "child:documentation", includes: marker },
            ]);
        case "waypoint": {
            const next = addBendpoint(text, edit.target, edit.dy);
            return done(next, [
                {
                    id: edit.target,
                    fact: "di.waypoints",
                    equals: factIn(next, edit.target, "di.waypoints"),
                },
            ]);
        }
        case "replace": {
            const kind = node && replacementOf(node.kind);
            if (!kind) return { skipped: `${edit.target} has no replacement` };
            return done(
                replaceTaskType(text, edit.target, kind, `Activity_${edit.tag}_di`),
                [{ id: edit.target, fact: "tag", equals: `{${MODEL_NS}}${kind}` }],
                [],
                attributesDropped(text, edit.target, kind).map((name) => ({
                    id: edit.target,
                    fact: `attr:${name}`,
                })),
            );
        }
        case "append": {
            const ids = { task: appendedTaskId(edit.tag), flow: `Flow_${edit.tag}` };
            return done(
                appendTask(text, edit.target, ids, marker, 3 * edit.dy),
                [
                    { id: ids.task, fact: "attr:name", includes: marker },
                    { id: ids.task, fact: "parent", equals: factIn(text, edit.target, "parent") },
                    { id: ids.flow, fact: "attr:sourceRef", equals: edit.target },
                    { id: ids.flow, fact: "attr:targetRef", equals: ids.task },
                ],
                [ids.task, ids.flow],
            );
        }
        case "remove":
            return done(removeAppendedTask(text, edit.target), [
                { id: edit.target, fact: "tag", absent: true },
            ]);
        default:
            return { skipped: `a peer does not write ${edit.kind}` };
    }
}

export function holds(facts: ReadonlyMap<string, ElementFacts>, expectation: Expectation): boolean {
    const value = facts.get(expectation.id)?.get(expectation.fact);
    if ("absent" in expectation) return value === undefined;
    if ("equals" in expectation) return value === expectation.equals;
    return value?.includes(expectation.includes) ?? false;
}

// bpmn-js lays an element's external label out again on any change of it.
function writesOf(
    edit: Edit,
    flowsAt: readonly GraphFlow[],
    created: readonly string[],
    changed: readonly FactWrite[] = [],
): FactWrite[] {
    const writes: FactWrite[] = [
        { id: edit.target, fact: "di.label" },
        ...ownWritesOf(edit, flowsAt, created),
        ...changed,
    ];
    return writes.filter(
        (write, index) =>
            writes.findIndex((other) => other.id === write.id && other.fact === write.fact) ===
            index,
    );
}

// `flowsAt` holds a flow target itself, or a node target's flows.
function ownWritesOf(
    edit: Edit,
    flowsAt: readonly GraphFlow[],
    created: readonly string[],
): FactWrite[] {
    const target = edit.target;
    // bpmn-js moves the external label of a laid-out flow's end off the flow.
    const endLabels = flowsAt.flatMap((flow) => [
        { id: flow.source, fact: "di.label" },
        { id: flow.target, fact: "di.label" },
    ]);
    const flowGeometry = [
        ...flowsAt.flatMap((flow) => [
            { id: flow.id, fact: "di.waypoints" },
            { id: flow.id, fact: "di.label" },
        ]),
        ...endLabels,
    ];
    switch (edit.kind) {
        case "rename":
            return [{ id: target, fact: "attr:name" }];
        case "move":
            return [{ id: target, fact: "di.bounds" }, ...flowGeometry];
        case "documentation":
            return [{ id: target, fact: "child:documentation" }];
        case "waypoint":
            return [{ id: target, fact: "di.waypoints" }, ...endLabels];
        // bpmn-js docks the flows at the new shape again.
        case "replace":
            return [{ id: target, fact: "tag" }, { id: target, fact: "di.id" }, ...flowGeometry];
        case "removeAndUndo":
            return [];
        case "append":
            return [
                { id: target, fact: "child:outgoing" },
                ...created.map((id) => ({ id, fact: "*" })),
            ];
        case "remove":
            return [
                { id: target, fact: "*" },
                ...flowsAt.flatMap((flow) => [
                    { id: flow.id, fact: "*" },
                    { id: flow.source, fact: "child:outgoing" },
                    { id: flow.target, fact: "child:incoming" },
                ]),
                ...endLabels,
            ];
        case "header":
        case "retries":
            return [{ id: target, fact: "child:extensionElements" }];
    }
}

// An attribute the new kind does not define, such as a user task's assignee, does not carry over.
function attributesChanged(before: Bo, after: Bo): FactWrite[] {
    const [was, is] = [attributesOf(before), attributesOf(after)];
    return [...new Set([...was.keys(), ...is.keys()])]
        .filter((name) => was.get(name) !== is.get(name))
        .map((name) => ({ id: before.id, fact: `attr:${name}` }));
}

function attributesOf(bo: Bo): Map<string, unknown> {
    const attributes = new Map<string, unknown>(Object.entries(bo.$attrs ?? {}));
    for (const property of bo.$descriptor?.properties ?? []) {
        if (!property.isAttr || !Object.hasOwn(bo, property.name)) continue;
        const { prefix, localName } = property.ns;
        attributes.set(
            prefix === "bpmn" ? localName : `${prefix}:${localName}`,
            (bo as unknown as Record<string, unknown>)[property.name],
        );
    }
    return attributes;
}

function bendOf(first: Point, last: Point, dy: number): Point {
    return { x: Math.round((first.x + last.x) / 2), y: Math.round((first.y + last.y) / 2) + dy };
}

function boundsFact(shape: Shape): string {
    return [shape.x, shape.y, shape.width, shape.height].join(",");
}

function waypointsFact(points: readonly Point[]): string {
    return points.map((point) => `${point.x},${point.y}`).join(" ");
}

// `bpmn:UserTask` names the kind `userTask`, as the text does.
function kindOf(type: string): string {
    const name = type.slice(type.indexOf(":") + 1);
    return name.charAt(0).toLowerCase() + name.slice(1);
}

function typeOf(kind: string): string {
    return `bpmn:${kind.charAt(0).toUpperCase()}${kind.slice(1)}`;
}

function extensionOf(element: Shape, type: string): Bo | undefined {
    return element.businessObject.extensionElements?.values?.find((value) => value.$type === type);
}

function taskDefinition(moddle: Moddle, type: string): Bo {
    return moddle.create("bpmn:ExtensionElements", {
        values: [moddle.create("zeebe:TaskDefinition", { type })],
    });
}

function factIn(text: string, id: string, fact: FactName): string {
    return elementFacts(text)?.get(id)?.get(fact) ?? "";
}
