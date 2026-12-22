import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";

import type { BpmnModelerHandle } from "../modeler/port/publicApi";
import type { AnyService, Point } from "./peerPair";

/** Numbers in [0, 1) that `seed` alone decides (mulberry32). */
export function randomOf(seed: number): () => number {
    let state = seed * 7919;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

/** An edit drawn once, which does the same on every modeler that holds the same text. */
export interface RandomEdit {
    readonly name: EditName;
    readonly draws: readonly [number, number, number, number];
}

/** What an edit picks from: the drawn elements by id, so the order they were drawn in does not matter. */
class Stage {
    readonly all: AnyService[];
    readonly nodes: AnyService[];
    readonly modeling: AnyService;

    constructor(
        private readonly modeler: BpmnModelerHandle,
        readonly draws: RandomEdit["draws"],
    ) {
        this.all = modeler
            .getService<ElementRegistry>("elementRegistry")
            .getAll()
            .filter((element: AnyService) => !element.labelTarget)
            .sort((a, b) => (a.id < b.id ? -1 : 1));
        this.nodes = this.of("bpmn:FlowNode").filter((node) => node.parent);
        this.modeling = this.service("modeling");
    }

    service(name: string): AnyService {
        return this.modeler.getService(name);
    }

    of(...types: string[]): AnyService[] {
        return this.all.filter((element) => types.some((type) => isA(element, type)));
    }

    pick<T>(from: readonly T[], draw = this.draws[0]): T | undefined {
        return from[Math.floor(draw * from.length)];
    }

    /** What holds flow nodes and is open. */
    get containers(): AnyService[] {
        return this.all.filter(
            (element) =>
                isA(element, "bpmn:Process") ||
                hasProcess(element) ||
                (isA(element, "bpmn:SubProcess") && !(element.parent && element.collapsed)),
        );
    }

    inside(container: AnyService): Point {
        const [, right, down] = this.draws;
        const { x, y, width, height } = container.parent
            ? container
            : { x: 40, y: 30, width: 1020, height: 700 };
        return {
            x: Math.round(x + 60 + right * (width - 120)),
            y: Math.round(y + 50 + down * (height - 100)),
        };
    }

    get newShape(): { type: string; isExpanded?: boolean } {
        const type = this.pick(NEW_TYPES, this.draws[3])!;
        return type === "bpmn:SubProcess" ? { type, isExpanded: false } : { type };
    }

    connect(source: AnyService, target: AnyService, only?: string): unknown {
        if (!source || !target || source === target || rootOf(source) !== rootOf(target)) return;
        const allowed = this.service("bpmnRules").canConnect(source, target, null);
        if (!allowed || (only && allowed.type !== only)) return;
        return this.modeling.connect(source, target, allowed);
    }
}

const NEW_TYPES = [
    "bpmn:Task",
    "bpmn:UserTask",
    "bpmn:ExclusiveGateway",
    "bpmn:EndEvent",
    "bpmn:IntermediateThrowEvent",
    "bpmn:SubProcess",
];

const isA = (element: AnyService, type: string): boolean =>
    Boolean(element?.businessObject?.$instanceOf(type));

const hasProcess = (element: AnyService): boolean =>
    isA(element, "bpmn:Participant") && Boolean(element.businessObject.processRef);

const rootOf = (element: AnyService): AnyService =>
    element.parent ? rootOf(element.parent) : element;

const isWithin = (element: AnyService, ancestor: AnyService): boolean =>
    element === ancestor || Boolean(element.parent && isWithin(element.parent, ancestor));

function replacementFor(node: AnyService, draw: number): Record<string, unknown> | undefined {
    if (isA(node, "bpmn:BoundaryEvent")) {
        const kind = draw < 0.5 ? "Error" : "Signal";
        return { type: "bpmn:BoundaryEvent", eventDefinitionType: `bpmn:${kind}EventDefinition` };
    }
    if (isA(node, "bpmn:Gateway")) {
        return { type: draw < 0.5 ? "bpmn:ParallelGateway" : "bpmn:InclusiveGateway" };
    }
    if (isA(node, "bpmn:StartEvent")) {
        return { type: "bpmn:StartEvent", eventDefinitionType: "bpmn:TimerEventDefinition" };
    }
    if (isA(node, "bpmn:Event")) {
        return { type: "bpmn:EndEvent", eventDefinitionType: "bpmn:MessageEventDefinition" };
    }
    if (isA(node, "bpmn:SubProcess")) {
        const type = draw < 0.5 ? "bpmn:Transaction" : "bpmn:SubProcess";
        return type === node.type ? undefined : { type, isExpanded: !node.collapsed };
    }
    const types = ["bpmn:ServiceTask", "bpmn:CallActivity", "bpmn:ScriptTask"];
    return { type: types[Math.floor(draw * types.length)] };
}

/** Each does nothing and returns nothing when the diagram has no element for it. */
const EDITS = {
    create(stage) {
        const container = stage.pick(stage.containers);
        return (
            container &&
            stage.modeling.createShape(stage.newShape, stage.inside(container), container)
        );
    },
    append(stage) {
        const node = stage.pick(stage.nodes);
        if (!node || isA(node, "bpmn:EndEvent")) return;
        const [, right, down] = stage.draws;
        return stage.modeling.appendShape(node, stage.newShape, {
            x: Math.round(node.x + 100 + right * 120),
            y: Math.round(node.y + down * 160),
        });
    },
    remove(stage) {
        const element = stage.pick(stage.all.filter(({ parent }) => parent));
        if (element) stage.modeling.removeElements([element]);
        return element;
    },
    replace(stage) {
        const node = stage.pick(stage.nodes);
        const replacement = node && replacementFor(node, stage.draws[1]);
        return replacement && stage.service("bpmnReplace").replaceElement(node, replacement);
    },
    move(stage) {
        const element = stage.pick(
            stage.all.filter((one) => one.parent && !one.waypoints && !isA(one, "bpmn:Lane")),
        );
        const [, right, down] = stage.draws;
        const delta = { x: Math.round(right * 80 - 40), y: Math.round(down * 80 - 40) };
        if (element) stage.modeling.moveElements([element], delta);
        return element;
    },
    moveInto(stage) {
        const node = stage.pick(stage.nodes);
        const container = stage.pick(stage.containers, stage.draws[3]);
        if (!node || !container || node.parent === container) return;
        if (isA(node, "bpmn:BoundaryEvent") || isWithin(container, node)) return;
        if (rootOf(container) !== rootOf(node)) return;
        const to = stage.inside(container);
        const delta = {
            x: Math.round(to.x - node.x - node.width / 2),
            y: Math.round(to.y - node.y - node.height / 2),
        };
        stage.modeling.moveElements([node], delta, container);
        return node;
    },
    connect: (stage) =>
        stage.connect(stage.pick(stage.nodes), stage.pick(stage.nodes, stage.draws[1])),
    messageFlow(stage) {
        const ends = stage.of("bpmn:FlowNode", "bpmn:Participant").filter(({ parent }) => parent);
        return stage.connect(
            stage.pick(ends),
            stage.pick(ends, stage.draws[1]),
            "bpmn:MessageFlow",
        );
    },
    reconnect(stage) {
        const flow = stage.pick(stage.all.filter(({ waypoints }) => waypoints));
        const to = stage.pick(stage.nodes, stage.draws[1]);
        if (!flow || !to || rootOf(flow) !== rootOf(to)) return;
        if (flow.source === to || flow.target === to) return;
        const end = stage.draws[2] < 0.5;
        const [source, target] = end ? [flow.source, to] : [to, flow.target];
        const allowed = stage.service("bpmnRules").canConnect(source, target, flow);
        if (!allowed || allowed.type !== flow.type) return;
        const middle = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
        stage.modeling[end ? "reconnectEnd" : "reconnectStart"](flow, to, middle);
        return flow;
    },
    boundary(stage) {
        const host = stage.pick(stage.of("bpmn:Activity").filter(({ parent }) => parent));
        if (!host) return;
        const at = { x: Math.round(host.x + 20 + stage.draws[1] * 40), y: host.y + host.height };
        const shape = { type: "bpmn:BoundaryEvent" };
        return stage.modeling.createShape(shape, at, host, { attach: true });
    },
    slide(stage) {
        const event = stage.pick(attached(stage));
        const delta = { x: Math.round(stage.draws[1] * 30 - 15), y: 0 };
        if (event) stage.modeling.moveElements([event], delta, event.host, { attach: true });
        return event;
    },
    rehost(stage) {
        const event = stage.pick(attached(stage));
        const hosts = stage.of("bpmn:Activity").filter(({ parent }) => parent);
        const host = stage.pick(hosts, stage.draws[1]);
        if (!event || !host || host === event.host || rootOf(host) !== rootOf(event)) return;
        if (isWithin(host, event.host)) return;
        const delta = { x: host.x + 20 - event.x, y: host.y + host.height - 18 - event.y };
        stage.modeling.moveElements([event], delta, host, { attach: true });
        return event;
    },
    rename: (stage) => rename(stage, `N${Math.floor(stage.draws[1] * 1e6)}`),
    unname: (stage) => rename(stage, ""),
    moveLabel(stage) {
        const element = stage.pick(stage.all.filter(({ label }) => label));
        const [, right, down] = stage.draws;
        const delta = { x: Math.round(right * 60 - 30), y: Math.round(down * 60 - 30) };
        if (element) stage.modeling.moveElements([element.label], delta);
        return element;
    },
    toggle(stage) {
        const subProcess = stage.pick(stage.of("bpmn:SubProcess").filter(({ parent }) => parent));
        if (subProcess) stage.modeling.toggleCollapse(subProcess);
        return subProcess;
    },
    addLane(stage) {
        const holder = stage.pick(laneHolders(stage));
        if (holder) stage.modeling.addLane(holder, stage.draws[1] < 0.5 ? "top" : "bottom");
        return holder;
    },
    splitLane(stage) {
        const count = stage.draws[1] < 0.5 ? 2 : 3;
        const lanes = ({ children }: AnyService) =>
            children.filter((child: AnyService) => isA(child, "bpmn:Lane")).length;
        const holder = stage.pick(laneHolders(stage).filter((one) => lanes(one) <= count));
        if (holder) stage.modeling.splitLane(holder, count);
        return holder;
    },
    pool(stage) {
        const root = stage.of("bpmn:Collaboration").find(({ parent }) => !parent);
        if (!root) return;
        const [, right, down, kind] = stage.draws;
        const isExpanded = kind >= 0.3;
        const pool = stage.modeling.createShape(
            stage.service("elementFactory").createParticipantShape({ isExpanded }),
            { x: Math.round(400 + right * 300), y: Math.round(900 + down * 600) },
            root,
        );
        if (!isExpanded) return pool;
        const at = { x: pool.x + 150, y: pool.y + 100 };
        const task = stage.modeling.createShape({ type: "bpmn:Task" }, at, pool);
        const event = { type: "bpmn:IntermediateThrowEvent" };
        stage.modeling.appendShape(task, event, { x: pool.x + 320, y: at.y });
        const other = stage.pick(stage.nodes.filter((node) => isA(node, "bpmn:Activity")));
        const flow = stage.connect(task, other, "bpmn:MessageFlow");
        if (flow && right < 0.5) stage.modeling.updateLabel(flow, "Msg");
        return pool;
    },
    newSub: (stage) => createFilledSub(stage, stage.containers),
    nestedSub: (stage) =>
        createFilledSub(
            stage,
            stage.containers.filter((container) => isA(container, "bpmn:SubProcess")),
        ),
    eventSub(stage) {
        const container = stage.pick(stage.containers);
        if (!container) return;
        const { x, y } = stage.inside(container);
        const shape = stage.service("elementFactory").createShape({
            type: "bpmn:SubProcess",
            triggeredByEvent: true,
            isExpanded: true,
        });
        const subProcess = stage.modeling.createShape(shape, { x, y }, container);
        const trigger = {
            type: "bpmn:StartEvent",
            eventDefinitionType: "bpmn:ErrorEventDefinition",
        };
        stage.modeling.createShape(trigger, { x: x - 100, y }, subProcess);
        if (stage.draws[3] < 0.5) stage.modeling.toggleCollapse(subProcess);
        return subProcess;
    },
    compensate(stage) {
        const activity = stage.pick(stage.of("bpmn:Activity").filter(({ parent }) => parent));
        if (!activity) return;
        const event = stage.modeling.appendShape(
            activity,
            {
                type: "bpmn:IntermediateThrowEvent",
                eventDefinitionType: "bpmn:CompensateEventDefinition",
            },
            { x: activity.x + activity.width + 80, y: activity.y + 120 },
        );
        const [definition] = event.businessObject.eventDefinitions;
        stage.modeling.updateModdleProperties(event, definition, {
            activityRef: activity.businessObject,
        });
        return event;
    },
    dataObject(stage) {
        const container = stage.pick(stage.containers);
        if (!container) return;
        const [, name, , kind] = stage.draws;
        const type = kind < 0.5 ? "bpmn:DataObjectReference" : "bpmn:DataStoreReference";
        const data = stage.modeling.createShape({ type }, stage.inside(container), container);
        if (name < 0.5) stage.modeling.updateLabel(data, "Data");
        const tasks = stage.of("bpmn:Activity").filter(({ parent }) => parent === container);
        const task = stage.pick(tasks, kind);
        if (task) stage.modeling.connect(task, data);
        return data;
    },
    group(stage) {
        const root = stage.pick(stage.all.filter(({ parent }) => !parent));
        const group = stage.modeling.createShape({ type: "bpmn:Group" }, stage.inside(root), root);
        if (stage.draws[3] < 0.7) stage.modeling.updateLabel(group, "Crew");
        return group;
    },
    annotation(stage) {
        const node = stage.pick(stage.nodes);
        if (!node) return;
        const at = { x: node.x + 150, y: node.y - 80 };
        const note = stage.modeling.createShape({ type: "bpmn:TextAnnotation" }, at, node.parent);
        stage.modeling.updateLabel(note, "Note");
        const association = { type: "bpmn:Association", associationDirection: "None" };
        stage.modeling.connect(node, note, association);
        return note;
    },
    property: (stage) =>
        update(stage, {
            "camunda:asyncBefore": stage.draws[1] < 0.5,
            "camunda:jobPriority": String(Math.floor(stage.draws[2] * 9)),
        }),
    documentation: (stage) =>
        update(stage, {
            documentation: [
                stage.service("moddle").create("bpmn:Documentation", {
                    text: `D${Math.floor(stage.draws[1] * 1e5)}`,
                }),
            ],
        }),
    resize(stage) {
        const shape = stage.pick(
            stage.of("bpmn:Task", "bpmn:TextAnnotation").filter(({ parent }) => parent),
        );
        if (!shape) return;
        const { x, y, width, height } = shape;
        const wider = width + 10 + Math.floor(stage.draws[1] * 30);
        stage.modeling.resizeShape(shape, { x, y, width: wider, height: height + 10 });
        return shape;
    },
    changeId: (stage) => update(stage, { id: `Renamed_${Math.floor(stage.draws[1] * 1e6)}` }),
    duplicate(stage) {
        const node = stage.pick(stage.nodes);
        if (!node || isA(node, "bpmn:BoundaryEvent")) return;
        const copyPaste = stage.service("copyPaste");
        if (!copyPaste.copy([node])) return;
        const point = { x: node.x + 220, y: node.y + 120 };
        return copyPaste.paste({ element: node.parent, point, hints: {} });
    },
    bend(stage) {
        const flow = stage.pick(stage.all.filter(({ waypoints }) => waypoints));
        if (!flow) return;
        const [first, last] = [flow.waypoints[0], flow.waypoints.at(-1)] as Point[];
        stage.modeling.updateWaypoints(flow, [
            { x: first.x, y: first.y },
            {
                x: Math.round((first.x + last.x) / 2 + 20),
                y: Math.round((first.y + last.y) / 2 + 15),
            },
            { x: last.x, y: last.y },
        ]);
        return flow;
    },
    colour(stage) {
        const node = stage.pick(stage.nodes);
        if (node) stage.modeling.setColor([node], { fill: "#ffe0b2", stroke: "#6b3c00" });
        return node;
    },
} satisfies Record<string, (stage: Stage) => unknown>;

type EditName = keyof typeof EDITS;

const attached = (stage: Stage): AnyService[] =>
    stage.of("bpmn:BoundaryEvent").filter(({ host }) => host);

const laneHolders = (stage: Stage): AnyService[] =>
    stage.all.filter((element) => isA(element, "bpmn:Lane") || hasProcess(element));

function rename(stage: Stage, name: string): unknown {
    const element = stage.pick(
        stage.all.filter(({ parent, type }) => parent && type !== "bpmn:DataObjectReference"),
    );
    if (!element) return;
    if (isA(element, "bpmn:Group") && !element.businessObject.categoryValueRef) return;
    stage.modeling.updateLabel(element, name);
    return element;
}

function update(stage: Stage, properties: Record<string, unknown>): unknown {
    const node = stage.pick(stage.nodes);
    if (node) stage.modeling.updateProperties(node, properties);
    return node;
}

function createFilledSub(stage: Stage, containers: readonly AnyService[]): unknown {
    const container = stage.pick(containers);
    if (!container) return;
    const { x, y } = stage.inside(container);
    const shape = { type: "bpmn:SubProcess", isExpanded: true };
    const subProcess = stage.modeling.createShape(shape, { x, y }, container);
    const first = stage.modeling.createShape({ type: "bpmn:Task" }, { x: x - 60, y }, subProcess);
    stage.modeling.appendShape(first, { type: "bpmn:Task" }, { x: x + 90, y });
    if (stage.draws[3] < 0.5) stage.modeling.toggleCollapse(subProcess);
    return subProcess;
}

// What adds, removes and replaces comes up more often: that is what the patch draws anew.
const FREQUENT = [
    "append",
    "append",
    "remove",
    "replace",
    "connect",
    "messageFlow",
    "rename",
    "pool",
    "pool",
] as const satisfies readonly EditName[];

/** Every kind of edit, drawn by `next`. */
export function randomEdit(next: () => number): RandomEdit {
    const names = [...(Object.keys(EDITS) as EditName[]), ...FREQUENT];
    return {
        name: names[Math.floor(next() * names.length)]!,
        draws: [next(), next(), next(), next()],
    };
}

/** @returns What it did, `undefined` when the diagram has nothing for it. */
export function play(modeler: BpmnModelerHandle, { name, draws }: RandomEdit): string | undefined {
    const done = EDITS[name](new Stage(modeler, draws)) as AnyService;
    return done ? `${name} ${done.id ?? ""}`.trim() : undefined;
}
