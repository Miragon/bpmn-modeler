import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createModeler } from "../../composition/createModeler";
import type { BpmnModelerHandle } from "../../modeler/port/publicApi";
import { afterPaint, mountWithPanel, removeMounts } from "../../testing/surfaceMount";

/*
 * Seeded runs of commands against the exported texts: each undo must give back
 * the text from before its step byte for byte, down to the opened one, and each
 * redo the text its step wrote. The order of the `sequenceFlow` elements decides
 * the branch an exclusive gateway takes when two conditions hold.
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- bpmn-js services, read as the specs read them */
type AnyService = any;

const NS = `xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"`;

type Bounds = readonly [x: number, y: number, width: number, height: number];

/** The flow nodes both fixtures hold; Gateway has overlapping conditions and names without a label DI. */
const NODES: Readonly<Record<string, { type: string; at: Bounds; attrs?: string; body?: string }>> =
    {
        Start: { type: "startEvent", at: [180, 122, 36, 36], attrs: 'name="Order in"' },
        Task_A: { type: "userTask", at: [260, 100, 100, 80], attrs: 'name="Check"' },
        Gateway: {
            type: "exclusiveGateway",
            at: [420, 115, 50, 50],
            attrs: 'name="How much?" default="Flow_Else"',
        },
        Task_High: { type: "serviceTask", at: [540, 100, 100, 80], attrs: 'name="High"' },
        Task_Low: { type: "task", at: [540, 220, 100, 80], attrs: 'name="Low"' },
        Task_Else: { type: "task", at: [540, 360, 100, 80] },
        Join: { type: "exclusiveGateway", at: [720, 235, 50, 50], attrs: 'default="Flow_7"' },
        Receive: { type: "receiveTask", at: [820, 220, 100, 80], attrs: 'messageRef="Message_1"' },
        End: { type: "endEvent", at: [980, 242, 36, 36], attrs: 'name="Done"' },
        Timer: {
            type: "boundaryEvent",
            at: [582, 282, 36, 36],
            attrs: 'name="Late" attachedToRef="Task_Low"',
            body: '<bpmn:timerEventDefinition id="TimerDef_1" />',
        },
        Problem: {
            type: "boundaryEvent",
            at: [522, 282, 36, 36],
            attrs: 'name="Wrong" attachedToRef="Task_Low"',
            body: '<bpmn:errorEventDefinition id="ErrorDef_1" />',
        },
    };

const FLOWS: readonly (readonly [id: string, source: string, target: string, body?: string])[] = [
    ["Flow_1", "Start", "Task_A"],
    ["Flow_2", "Task_A", "Gateway"],
    ["Flow_High", "Gateway", "Task_High", "${amount > 100}"],
    ["Flow_Low", "Gateway", "Task_Low", "${amount > 10}"],
    ["Flow_Else", "Gateway", "Task_Else"],
    ["Flow_3", "Task_High", "Join"],
    ["Flow_4", "Task_Low", "Join"],
    ["Flow_5", "Task_Else", "Join"],
    ["Flow_6", "Timer", "Task_Else"],
    ["Flow_7", "Join", "Receive"],
    ["Flow_8", "Receive", "End"],
];

const flowRefs = (id: string) =>
    FLOWS.filter(([, , target]) => target === id)
        .map(([flow]) => `<bpmn:incoming>${flow}</bpmn:incoming>`)
        .join("") +
    FLOWS.filter(([, source]) => source === id)
        .map(([flow]) => `<bpmn:outgoing>${flow}</bpmn:outgoing>`)
        .join("");

/** DataObject_1 has a second reference, inside Sub_Open. */
const DATA = `
    <bpmn:dataObjectReference id="Data_1" name="Order" dataObjectRef="DataObject_1" />
    <bpmn:dataObject id="DataObject_1" />
    <bpmn:dataObjectReference id="Data_2" name="Bill" dataObjectRef="DataObject_2" />
    <bpmn:dataObject id="DataObject_2" />
    <bpmn:dataStoreReference id="Store_1" name="Archive" />`;

const SUB_PROCESSES = `
    <bpmn:subProcess id="Sub_Open" name="Pack">
      <bpmn:task id="Inner_1" name="Fetch"><bpmn:outgoing>Inner_Flow</bpmn:outgoing></bpmn:task>
      <bpmn:task id="Inner_2" name="Wrap"><bpmn:incoming>Inner_Flow</bpmn:incoming></bpmn:task>
      <bpmn:task id="Inner_3" name="Send" />
      <bpmn:dataObjectReference id="Data_3" name="Order, packed" dataObjectRef="DataObject_1" />
      <bpmn:sequenceFlow id="Inner_Flow" sourceRef="Inner_1" targetRef="Inner_2" />
    </bpmn:subProcess>
    <bpmn:subProcess id="Sub_Closed" name="Ship">
      <bpmn:task id="Deep_1" name="Label"><bpmn:outgoing>Deep_Flow</bpmn:outgoing></bpmn:task>
      <bpmn:task id="Deep_2" name="Load"><bpmn:incoming>Deep_Flow</bpmn:incoming></bpmn:task>
      <bpmn:sequenceFlow id="Deep_Flow" sourceRef="Deep_1" targetRef="Deep_2" />
    </bpmn:subProcess>
    <bpmn:subProcess id="Sub_Later" name="Bill"><bpmn:task id="Deep_3" name="Print" /></bpmn:subProcess>`;

const ARTIFACTS = `
    <bpmn:textAnnotation id="Note_1"><bpmn:text>First note</bpmn:text></bpmn:textAnnotation>
    <bpmn:association id="Assoc_1" associationDirection="None" sourceRef="Task_A" targetRef="Note_1" />
    <bpmn:textAnnotation id="Note_2"><bpmn:text>Second note</bpmn:text></bpmn:textAnnotation>
    <bpmn:association id="Assoc_2" associationDirection="None" sourceRef="Task_High" targetRef="Note_2" />
    <bpmn:group id="Group_1" categoryValueRef="CategoryValue_1" />
    <bpmn:group id="Group_2" categoryValueRef="CategoryValue_2" />`;

// The nodes both groups enclose, with their values in the order bpmn-js would not write.
const GROUPED = ["Task_High", "Task_Low"];
const categories = (id: string) =>
    GROUPED.includes(id)
        ? "<bpmn:categoryValueRef>CategoryValue_2</bpmn:categoryValueRef><bpmn:categoryValueRef>CategoryValue_1</bpmn:categoryValueRef>"
        : "";

function nodeXml(id: string): string {
    const { type, attrs = "", body = "" } = NODES[id];
    const data =
        id === "Task_A"
            ? `<bpmn:property id="Property_1" name="__targetRef_placeholder" /><bpmn:property id="Property_2" name="own" /><bpmn:dataInputAssociation id="DataIn_1"><bpmn:sourceRef>Data_1</bpmn:sourceRef><bpmn:targetRef>Property_1</bpmn:targetRef></bpmn:dataInputAssociation><bpmn:dataInputAssociation id="DataIn_2"><bpmn:sourceRef>Store_1</bpmn:sourceRef><bpmn:targetRef>Property_2</bpmn:targetRef></bpmn:dataInputAssociation><bpmn:dataOutputAssociation id="DataOut_1"><bpmn:targetRef>Data_2</bpmn:targetRef></bpmn:dataOutputAssociation>`
            : "";
    return `<bpmn:${type} id="${id}" ${attrs}>${categories(id)}${flowRefs(id)}${data}${body}</bpmn:${type}>`;
}

const flowXml = ([id, source, target, condition]: (typeof FLOWS)[number]) =>
    `<bpmn:sequenceFlow id="${id}" sourceRef="${source}" targetRef="${target}">${
        condition
            ? `<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${condition.replaceAll(">", "&gt;")}</bpmn:conditionExpression>`
            : ""
    }</bpmn:sequenceFlow>`;

const flowElements = () =>
    [...Object.keys(NODES).map(nodeXml), SUB_PROCESSES, DATA, ...FLOWS.map(flowXml)].join("\n");

const shape = (id: string, [x, y, width, height]: Bounds, attrs = "", label = "") =>
    `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}" ${attrs}><dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}" />${label}</bpmndi:BPMNShape>`;

const edge = (id: string, ...points: readonly (readonly [number, number])[]) =>
    `<bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${points.map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`).join("")}</bpmndi:BPMNEdge>`;

const middle = ([x, y, width, height]: Bounds) => [x + width / 2, y + height / 2] as const;

const NODE_DI = [
    ...Object.entries(NODES).map(([id, { type, at }]) =>
        shape(
            id,
            at,
            type === "exclusiveGateway" ? 'isMarkerVisible="true"' : "",
            id === "End" ? "<bpmndi:BPMNLabel />" : "",
        ),
    ),
    shape("Sub_Open", [180, 480, 440, 140], 'isExpanded="true"'),
    shape("Inner_1", [200, 510, 100, 80]),
    shape("Inner_2", [340, 510, 100, 80]),
    shape("Inner_3", [480, 510, 100, 80]),
    shape("Data_3", [585, 560, 30, 40]),
    edge("Inner_Flow", [300, 550], [340, 550]),
    shape("Sub_Closed", [680, 510, 100, 80], 'isExpanded="false"'),
    shape("Sub_Later", [940, 510, 100, 80], 'isExpanded="false"'),
    shape("Data_1", [240, 240, 36, 50]),
    shape("Data_2", [320, 240, 36, 50]),
    shape("Store_1", [840, 520, 50, 50]),
    edge("DataIn_1", [258, 240], [290, 180]),
    edge("DataIn_2", [840, 545], [310, 180]),
    edge("DataOut_1", [330, 180], [338, 240]),
    ...FLOWS.map(([id, source, target]) =>
        edge(id, middle(NODES[source].at), middle(NODES[target].at)),
    ),
    shape("Note_1", [260, 20, 100, 30]),
    shape("Note_2", [660, 20, 100, 30]),
    edge("Assoc_1", [310, 100], [310, 50]),
    edge("Assoc_2", [610, 100], [690, 50]),
    shape("Group_1", [520, 80, 140, 240]),
    shape("Group_2", [510, 85, 160, 230]),
].join("\n");

const CLOSED_PLANES = `
  <bpmndi:BPMNDiagram id="Diagram_Closed">
    <bpmndi:BPMNPlane id="Plane_Closed" bpmnElement="Sub_Closed">
      ${shape("Deep_1", [200, 100, 100, 80])}
      ${shape("Deep_2", [360, 100, 100, 80])}
      ${edge("Deep_Flow", [300, 140], [360, 140])}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="Diagram_Later">
    <bpmndi:BPMNPlane id="Plane_Later" bpmnElement="Sub_Later">${shape("Deep_3", [200, 100, 100, 80])}</bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>`;

const ROOT_ELEMENTS = `
  <bpmn:category id="Category_1"><bpmn:categoryValue id="CategoryValue_1" value="Money" /><bpmn:categoryValue id="CategoryValue_3" value="Time" /></bpmn:category>
  <bpmn:category id="Category_2"><bpmn:categoryValue id="CategoryValue_2" value="Risk" /></bpmn:category>
  <bpmn:message id="Message_1" name="Paid" />`;

const definitions = (semantic: string, plane: string, di: string) =>
    `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  ${semantic}
  ${ROOT_ELEMENTS}
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="${plane}">
      ${di}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
  ${CLOSED_PLANES}
</bpmn:definitions>`;

const PROCESS_XML = definitions(
    `<bpmn:process id="Process_1" isExecutable="true">${flowElements()}${ARTIFACTS}</bpmn:process>`,
    "Process_1",
    NODE_DI,
);

const lane = (id: string, refs: readonly string[], nested = "") =>
    `<bpmn:lane id="${id}" name="${id}">${refs.map((ref) => `<bpmn:flowNodeRef>${ref}</bpmn:flowNodeRef>`).join("")}${nested}</bpmn:lane>`;

const POOLS_XML = definitions(
    `<bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Pool_1" name="Shop" processRef="Process_1" />
    <bpmn:participant id="Pool_2" name="Bank" processRef="Process_2" />
    <bpmn:messageFlow id="Message_Flow_1" sourceRef="Task_Else" targetRef="Bank_1" />
    <bpmn:messageFlow id="Message_Flow_2" sourceRef="Bank_2" targetRef="Receive" />
    ${ARTIFACTS}
  </bpmn:collaboration>
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:laneSet id="LaneSet_1">
      ${lane(
          "Lane_Top",
          [
              "Task_High",
              "Start",
              "Task_A",
              "Gateway",
              "Task_Low",
              "Timer",
              "Problem",
              "Join",
              "Receive",
              "End",
          ],
          `<bpmn:childLaneSet id="LaneSet_2">${lane("Lane_Top_1", ["Task_High", "Start", "Task_A", "Gateway"])}${lane("Lane_Top_2", ["Join", "Task_Low", "Timer", "Problem", "Receive", "End"])}</bpmn:childLaneSet>`,
      )}
      ${lane("Lane_Middle", ["Task_Else"])}
      ${lane("Lane_Bottom", ["Sub_Later", "Sub_Closed", "Sub_Open"])}
    </bpmn:laneSet>
    ${flowElements()}
  </bpmn:process>
  <bpmn:process id="Process_2"><bpmn:dataStoreReference id="Store_2" name="Ledger" /><bpmn:task id="Bank_1" name="Ask" /><bpmn:task id="Bank_2" name="Answer" /></bpmn:process>`,
    "Collaboration_1",
    [
        shape("Pool_1", [100, 60, 960, 580], 'isHorizontal="true"'),
        shape("Lane_Top", [130, 60, 930, 280], 'isHorizontal="true"'),
        shape("Lane_Top_1", [160, 60, 900, 140], 'isHorizontal="true"'),
        shape("Lane_Top_2", [160, 200, 900, 140], 'isHorizontal="true"'),
        shape("Lane_Middle", [130, 340, 930, 120], 'isHorizontal="true"'),
        shape("Lane_Bottom", [130, 460, 930, 180], 'isHorizontal="true"'),
        NODE_DI,
        shape("Pool_2", [100, 700, 960, 160], 'isHorizontal="true"'),
        shape("Bank_1", [540, 740, 100, 80]),
        shape("Bank_2", [820, 740, 100, 80]),
        shape("Store_2", [1100, 760, 50, 50]),
        edge("Message_Flow_1", [590, 440], [590, 740]),
        edge("Message_Flow_2", [870, 740], [870, 300]),
    ].join("\n"),
);

const FIXTURES = { process: PROCESS_XML, pools: POOLS_XML } as const;

function randomFrom(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

let modeler: BpmnModelerHandle;

beforeAll(async () => {
    const { container, panel } = mountWithPanel(1300, 900);
    modeler = await createModeler(container, {
        engine: "c7",
        propertiesPanel: { parent: panel },
        linting: false,
        settings: { alignToOrigin: false, showTransactionBoundaries: false },
    });
});

afterAll(async () => {
    await afterPaint();
    modeler.destroy();
    removeMounts();
});

const service = (name: string): AnyService => modeler.getService<AnyService>(name);
const element = (id: string): AnyService => service("elementRegistry").get(id);
/** The shown plane's elements that pass `test`; a user edits no others. */
function elementsOf(test: (candidate: AnyService) => boolean): AnyService[] {
    const canvas = service("canvas");
    const shown = canvas.getRootElement();
    return service("elementRegistry").filter(
        (candidate: AnyService) =>
            candidate.parent &&
            !candidate.labelTarget &&
            canvas.findRoot(candidate) === shown &&
            test(candidate),
    );
}
const within = (candidate: AnyService, container: AnyService): boolean =>
    candidate === container || Boolean(candidate.parent && within(candidate.parent, container));
const isType = (candidate: AnyService, type: string): boolean =>
    candidate.businessObject.$instanceOf(type);

/** The text a first export of `xml` settles on: a bpmn-js save's formatting. */
async function open(xml: string): Promise<string> {
    await modeler.loadDiagram(xml);
    const settled = await modeler.exportDiagram();
    await modeler.loadDiagram(settled);
    return modeler.exportDiagram();
}

/** What `actual` has otherwise than `expected`: the lines, else the first one out of place. */
function difference(expected: string, actual: string): string[] {
    if (expected === actual) return [];
    const [before, after] = [expected.split("\n"), actual.split("\n")];
    const without = (lines: string[], others: string[]) => {
        const rest = [...others];
        return lines.filter((line) => {
            const at = rest.indexOf(line);
            if (at >= 0) rest.splice(at, 1);
            return at < 0;
        });
    };
    const changed = [
        ...without(before, after).map((line) => `- ${line.trim()}`),
        ...without(after, before).map((line) => `+ ${line.trim()}`),
    ];
    if (changed.length > 0) return changed;
    const at = before.findIndex((line, index) => line !== after[index]);
    return [`${after[at].trim()} stands where ${before[at].trim()} was`];
}

interface Edit {
    readonly name: string;
    readonly run: () => unknown;
}

/** Runs the edits, undoes them step by step, redoes and undoes them again; @returns The steps that gave another text. */
async function roundTrip(edits: readonly Edit[]): Promise<object[]> {
    const commandStack = service("commandStack");
    const texts = [await modeler.exportDiagram()];
    const steps: string[] = [];
    for (const { name, run } of edits) {
        const depth = commandStack._stackIdx;
        run();
        // The panel reads the selected element a task later, when an undo may have removed it.
        service("selection").select(null);
        if (commandStack._stackIdx === depth) continue;
        steps.push(name);
        texts.push(await modeler.exportDiagram());
    }
    const wrong: object[] = [];
    const compare = async (what: string, step: number, expected: string) => {
        service("selection").select(null);
        const lines = difference(expected, await modeler.exportDiagram());
        if (lines.length > 0)
            wrong.push({ [`${what} ${steps.slice(0, step + 1).join(", ")}`]: lines });
    };
    const undoAll = async (what: string) => {
        for (let step = steps.length - 1; step >= 0; step--) {
            commandStack.undo();
            await compare(what, step, texts[step]);
        }
        expect(commandStack.canUndo()).toBe(false);
    };
    await undoAll("undo");
    for (let step = 0; step < steps.length; step++) {
        commandStack.redo();
        await compare("redo", step, texts[step + 1]);
    }
    expect(commandStack.canRedo()).toBe(false);
    await undoAll("second undo");
    return wrong;
}

type Pick = <T>(from: readonly T[]) => T | undefined;

const REPLACEMENTS: Readonly<Record<string, readonly object[]>> = {
    "bpmn:Gateway": [
        { type: "bpmn:InclusiveGateway" },
        { type: "bpmn:ParallelGateway" },
        { type: "bpmn:ExclusiveGateway" },
        { type: "bpmn:EventBasedGateway" },
    ],
    "bpmn:SubProcess": [
        { type: "bpmn:Task" },
        { type: "bpmn:SubProcess", isExpanded: true },
        { type: "bpmn:SubProcess", isExpanded: false },
        { type: "bpmn:Transaction", isExpanded: true },
    ],
    "bpmn:Task": [
        { type: "bpmn:UserTask" },
        { type: "bpmn:ReceiveTask" },
        { type: "bpmn:CallActivity" },
        { type: "bpmn:SubProcess", isExpanded: true },
    ],
    "bpmn:BoundaryEvent": [
        {
            type: "bpmn:BoundaryEvent",
            eventDefinitionType: "bpmn:MessageEventDefinition",
        },
    ],
    "bpmn:EndEvent": [
        { type: "bpmn:EndEvent", eventDefinitionType: "bpmn:ErrorEventDefinition" },
        { type: "bpmn:IntermediateThrowEvent" },
    ],
};

const centre = ({ x, y, width, height }: AnyService) => ({ x: x + width / 2, y: y + height / 2 });

/** Every edit kind that takes an element out of a list, and some that only add or change one. */
const EDITS: Readonly<Record<string, (pick: Pick) => unknown>> = {
    "delete": (pick) => {
        const chosen = pick(elementsOf(() => true));
        return chosen && service("modeling").removeElements([chosen]);
    },
    "delete a flow": (pick) => {
        const chosen = pick(elementsOf((flow) => flow.waypoints));
        return chosen && service("modeling").removeElements([chosen]);
    },
    "delete several": (pick) => {
        const all = elementsOf((candidate) => !isType(candidate, "bpmn:Participant"));
        const chosen = new Set([pick(all), pick(all), pick(all)].filter(Boolean));
        return service("modeling").removeElements([...chosen]);
    },
    "replace": (pick) => {
        const type = pick(Object.keys(REPLACEMENTS))!;
        const chosen = pick(elementsOf((candidate) => isType(candidate, type)));
        return chosen && service("bpmnReplace").replaceElement(chosen, pick(REPLACEMENTS[type]));
    },
    "reconnect": (pick) => {
        const connection = pick(elementsOf((candidate) => candidate.waypoints));
        const end = pick(elementsOf((candidate) => !candidate.waypoints));
        if (!connection || !end) return;
        const atSource = pick([true, false]);
        const [source, target] = atSource ? [end, connection.target] : [connection.source, end];
        const allowed = service("rules").allowed("connection.reconnect", {
            connection,
            source,
            target,
        });
        if (!allowed || source === target) return;
        const method = atSource ? "reconnectStart" : "reconnectEnd";
        return service("modeling")[method](connection, end, centre(end));
    },
    "move": (pick) => {
        const chosen = pick(elementsOf((candidate) => !candidate.waypoints));
        const target = pick(elementsOf((candidate) => candidate.children?.length > 0));
        let parent = pick([target, chosen?.parent, service("canvas").getRootElement()]);
        // The canvas hovers a lane's pool.
        while (parent && isType(parent, "bpmn:Lane")) parent = parent.parent;
        if (!chosen || !parent || within(parent, chosen)) return;
        if (!service("rules").allowed("elements.move", { shapes: [chosen], target: parent }))
            return;
        const delta = { x: pick([-120, 0, 60])!, y: pick([-130, 10, 140])! };
        return service("modeling").moveElements([chosen], delta, parent);
    },
    "append": (pick) => {
        const chosen = pick(elementsOf((candidate) => isType(candidate, "bpmn:Activity")));
        if (!chosen) return;
        const { x, y } = centre(chosen);
        return service("modeling").appendShape(
            chosen,
            { type: pick(["bpmn:Task", "bpmn:EndEvent"]) },
            { x: x + 150, y },
        );
    },
    "connect": (pick) => {
        const [source, target] = [pick(elementsOf(() => true)), pick(elementsOf(() => true))];
        if (!source || !target || source === target) return;
        const attrs = service("rules").allowed("connection.create", { source, target });
        return attrs && service("modeling").connect(source, target, attrs);
    },
    "drop on a flow": (pick) => {
        const flow = pick(elementsOf((candidate) => isType(candidate, "bpmn:SequenceFlow")));
        if (!flow) return;
        const [first, second] = flow.waypoints;
        const at = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
        return service("modeling").createShape({ type: "bpmn:Task" }, at, flow);
    },
    "rename": (pick) => {
        const chosen = pick(elementsOf(() => true));
        return chosen && service("modeling").updateLabel(chosen, `Renamed ${chosen.id}`);
    },
    "clear a name": (pick) => {
        const chosen = pick(elementsOf((candidate) => candidate.businessObject.name));
        return chosen && service("modeling").updateLabel(chosen, "");
    },
    "create a group": (pick) => {
        const at = { x: pick([400, 700])!, y: pick([200, 500])! };
        return service("modeling").createShape(
            { type: "bpmn:Group" },
            at,
            service("canvas").getRootElement(),
        );
    },
    "toggle a sub-process": (pick) => {
        const chosen = pick(elementsOf((candidate) => isType(candidate, "bpmn:SubProcess")));
        return chosen && service("modeling").toggleCollapse(chosen);
    },
    // Not a split or a pool's first lane: bpmn-js leaves the lane set it made for them on an undo.
    "add a lane": (pick) => {
        const chosen = pick(elementsOf((candidate) => isType(candidate, "bpmn:Lane")));
        return chosen && service("modeling").addLane(chosen, pick(["top", "bottom"]));
    },
};

const RUNS = 60;

describe.each(Object.keys(FIXTURES) as (keyof typeof FIXTURES)[])("a %s", (fixture) => {
    it.each(Array.from({ length: RUNS }, (_, seed) => seed))(
        "gives back every text on undo and redo of a run of commands, seed %i",
        async (seed) => {
            await open(FIXTURES[fixture]);
            const random = randomFrom(seed);
            const pick: Pick = (from) => from[Math.floor(random() * from.length)];
            const edits = Array.from({ length: 1 + Math.floor(random() * 6) }, () => {
                const name = pick(Object.keys(EDITS))!;
                const run = () => {
                    const planes = service("canvas").getRootElements();
                    if (random() < 0.3) service("canvas").setRootElement(pick(planes));
                    return EDITS[name](pick);
                };
                return { name, run };
            });

            expect(await roundTrip(edits)).toEqual([]);
        },
    );

    it("gives back every text on undo and redo of the delete of each element", async () => {
        const base = await open(FIXTURES[fixture]);

        const wrong: object[] = [];
        for (const id of elementsOf(() => true).map((candidate) => candidate.id as string)) {
            const edit = {
                name: `delete ${id}`,
                run: () => remove(id),
            };
            wrong.push(...(await roundTrip([edit])));
            await modeler.loadDiagram(base);
        }

        expect(wrong).toEqual([]);
    });
});

const remove = (...ids: string[]) => service("modeling").removeElements(ids.map(element));
const typeChange = (id: string, type: string) =>
    service("bpmnReplace").replaceElement(element(id), { type });
const moveTo = (id: string, delta: { x: number; y: number }, target: string) =>
    service("modeling").moveElements([element(id)], delta, element(target));

describe("a command that takes elements out of their lists by itself", () => {
    it.each<[string, keyof typeof FIXTURES, () => unknown]>([
        [
            "both pools' delete, which draws a process again",
            "pools",
            () => remove("Pool_1", "Pool_2"),
        ],
        [
            "a pool around the process",
            "process",
            () =>
                service("modeling").createShape(
                    { type: "bpmn:Participant", width: 1200, height: 800 },
                    { x: 600, y: 350 },
                    element("Process_1"),
                ),
        ],
        [
            "a move of a data store out of its pool",
            "pools",
            () => moveTo("Store_1", { x: 0, y: 400 }, "Collaboration_1"),
        ],
        [
            "a move of a task into another pool",
            "pools",
            () => moveTo("Task_High", { x: -200, y: 640 }, "Pool_2"),
        ],
        ["a delete of a group", "process", () => remove("Group_1")],
        [
            "a move of a group off its tasks",
            "process",
            () => moveTo("Group_2", { x: 800, y: 0 }, "Process_1"),
        ],
        ["a delete of a lane with lanes in it", "pools", () => remove("Lane_Top")],
        ["a delete of a data input association", "process", () => remove("DataIn_1")],
        [
            "a delete of both data input associations",
            "process",
            () => remove("DataIn_1", "DataIn_2"),
        ],
        ["a delete of a collapsed sub-process", "process", () => remove("Sub_Closed")],
        [
            "a move of tasks into another lane",
            "pools",
            () =>
                service("modeling").moveElements(
                    ["Start", "Task_A", "Task_High"].map(element),
                    { x: 0, y: 250 },
                    element("Pool_1"),
                ),
        ],
        [
            "a move of a data store from beside the pools into one",
            "pools",
            () => moveTo("Store_2", { x: -700, y: -200 }, "Pool_1"),
        ],
        // bpmn-js then moves every data store outside the pools into the first pool's process.
        [
            "a delete of a sub-process beside a data store outside its pool",
            "pools",
            () => remove("Sub_Open"),
        ],
        [
            "a new data input association",
            "process",
            () => service("modeling").connect(element("Data_1"), element("Receive")),
        ],
        [
            "a move of a data input association to another task",
            "process",
            () =>
                service("modeling").reconnectEnd(
                    element("DataIn_1"),
                    element("Task_Low"),
                    centre(element("Task_Low")),
                ),
        ],
        [
            "a resize of a group",
            "process",
            () =>
                service("modeling").resizeShape(element("Group_1"), {
                    x: 520,
                    y: 60,
                    width: 200,
                    height: 260,
                }),
        ],
        [
            "a move of an event with an empty label element",
            "process",
            () => moveTo("End", { x: 40, y: 40 }, "Process_1"),
        ],
    ])("gives back every text on undo and redo of %s", async (name, fixture, run) => {
        await open(FIXTURES[fixture]);

        expect(await roundTrip([{ name, run }])).toEqual([]);
    });

    it.each<[string, keyof typeof FIXTURES, () => unknown]>([
        ["the delete of its sub-process", "process", () => remove("Sub_Open")],
        ["the delete of its sub-process in a pool", "pools", () => remove("Sub_Open")],
        [
            "the type change of its sub-process",
            "process",
            () => typeChange("Sub_Open", "bpmn:Transaction"),
        ],
        [
            "the collapse of its sub-process",
            "process",
            () => service("modeling").toggleCollapse(element("Sub_Open")),
        ],
        [
            "its move out of the sub-process",
            "process",
            () => moveTo("Data_3", { x: 0, y: 200 }, "Process_1"),
        ],
        [
            "its move inside the sub-process",
            "process",
            () => moveTo("Data_3", { x: -20, y: -10 }, "Sub_Open"),
        ],
        ["the delete of both references", "process", () => remove("Data_1", "Data_3")],
        [
            "a pool around the process",
            "process",
            () =>
                service("modeling").createShape(
                    { type: "bpmn:Participant", width: 1200, height: 800 },
                    { x: 600, y: 350 },
                    element("Process_1"),
                ),
        ],
    ])(
        "gives back the container of a data object that two references share on the undo of %s",
        async (name, fixture, run) => {
            await open(FIXTURES[fixture]);
            const container = () => element("Data_1").businessObject.dataObjectRef.$parent.id;
            const before = container();

            expect(await roundTrip([{ name, run }])).toEqual([]);
            expect(container()).toBe(before);
        },
    );

    it("gives back every text on undo and redo of a move of a pasted reference whose data object is gone", async () => {
        await open(PROCESS_XML);

        const wrong = await roundTrip([
            { name: "delete the first reference", run: () => remove("Data_1") },
            {
                name: "paste the other",
                run: () =>
                    service("copyPaste").duplicate([element("Data_3")], {
                        element: element("Process_1"),
                        point: { x: 900, y: 300 },
                    }),
            },
            { name: "move it", run: () => moveTo("Data_3", { x: 0, y: 200 }, "Process_1") },
        ]);

        expect(wrong).toEqual([]);
    });

    it("gives back every text on undo and redo of a naming after the delete of the label", async () => {
        await open(PROCESS_XML);

        const wrong = await roundTrip([
            {
                name: "delete the label",
                run: () => service("modeling").removeElements([element("Start").label]),
            },
            { name: "name", run: () => service("modeling").updateLabel(element("Start"), "In") },
        ]);

        expect(wrong).toEqual([]);
    });

    it("leaves a data object in the container another writer gave it since a move of its reference", async () => {
        await open(PROCESS_XML);
        moveTo("Data_1", { x: 20, y: 0 }, "Process_1");
        const { dataObjectRef } = element("Data_1").businessObject;
        const { $parent: process } = dataObjectRef;
        const { businessObject: other } = element("Sub_Open");
        process.flowElements.splice(process.flowElements.indexOf(dataObjectRef), 1);
        other.flowElements.unshift(dataObjectRef);
        dataObjectRef.$parent = other;

        service("commandStack").undo();

        expect(dataObjectRef.$parent).toBe(other);
        expect(other.flowElements[0]).toBe(dataObjectRef);
        expect(process.flowElements).not.toContain(dataObjectRef);
    });

    it("leaves a data object without a container out of the file again on the undo of its last reference's delete", async () => {
        await open(PROCESS_XML);

        const wrong = await roundTrip([
            { name: "delete the first reference", run: () => remove("Data_1") },
            { name: "delete the last reference", run: () => remove("Data_3") },
        ]);

        expect(wrong).toEqual([]);
    });

    it("gives back every text when a pool is drawn around references whose data object one of them moved", async () => {
        await open(PROCESS_XML);

        const wrong = await roundTrip([
            { name: "move", run: () => moveTo("Data_3", { x: -20, y: -10 }, "Sub_Open") },
            {
                name: "draw a pool",
                run: () =>
                    service("modeling").createShape(
                        { type: "bpmn:Participant", width: 1200, height: 800 },
                        { x: 600, y: 350 },
                        element("Process_1"),
                    ),
            },
        ]);

        expect(wrong).toEqual([]);
    });

    // End has an empty label element, which its first naming fills in.
    const UNNAMED_XML = PROCESS_XML.replace('name="Order in"', "")
        .replace('name="Done"', "")
        .replace('name="How much?"', "")
        .replace('name="Archive"', "")
        .replace("<bpmn:text>Second note</bpmn:text>", "")
        .replace('value="Risk"', "");

    it.each([
        "Flow_1",
        "Start",
        "End",
        "Gateway",
        "Store_1",
        "Task_Else",
        "Note_2",
        "Group_2",
        "Flow_3",
    ])("takes back the first naming of %s, its label and its bounds with it", async (id) => {
        await open(UNNAMED_XML);
        const name = (text: string) => ({
            name: text || "clear",
            run: () => service("modeling").updateLabel(element(id), text),
        });

        const wrong = await roundTrip([name("Yes"), name("No, not at all"), name("")]);

        expect(wrong).toEqual([]);
    });

    it("takes back the first naming through the properties and a move of the label", async () => {
        await open(UNNAMED_XML);

        const wrong = await roundTrip([
            {
                name: "name",
                run: () => service("modeling").updateProperties(element("Flow_1"), { name: "Yes" }),
            },
            {
                name: "move the label",
                run: () =>
                    service("modeling").moveElements([element("Flow_1").label], { x: 10, y: 10 }),
            },
        ]);

        expect(wrong).toEqual([]);
    });

    it("gives back the bounds an unnamed element's label has in the file", async () => {
        await open(
            UNNAMED_XML.replace(
                /(<bpmndi:BPMNShape id="Start_di"[^]*?)(<\/bpmndi:BPMNShape>)/,
                '$1<bpmndi:BPMNLabel><dc:Bounds x="10" y="20" width="30" height="14" /></bpmndi:BPMNLabel>$2',
            ),
        );

        const wrong = await roundTrip([
            {
                name: "name",
                run: () => service("modeling").updateLabel(element("Start"), "Order in"),
            },
        ]);

        expect(wrong).toEqual([]);
    });

    it("keeps a new group's category on the undo of its first naming", async () => {
        await open(PROCESS_XML);
        let group: string;

        const wrong = await roundTrip([
            {
                name: "draw a group",
                run: () => {
                    group = service("modeling").createShape(
                        { type: "bpmn:Group" },
                        { x: 900, y: 400 },
                        element("Process_1"),
                    ).id;
                },
            },
            { name: "name it", run: () => service("modeling").updateLabel(element(group), "New") },
        ]);

        expect(wrong).toEqual([]);
    });

    it("keeps the bounds of a label a command creates on its redo", async () => {
        await open(PROCESS_XML);
        const { businessObject, di } = element("Flow_1");

        const wrong = await roundTrip([
            {
                name: "create a label",
                run: () =>
                    service("modeling").createLabel(
                        element("Flow_1"),
                        { x: 240, y: 60 },
                        { id: "Flow_1_label", businessObject, di, width: 40, height: 14 },
                    ),
            },
        ]);

        expect(wrong).toEqual([]);
    });

    it("gives back a target's own placeholder property on undo and redo of data input associations", async () => {
        await open(
            PROCESS_XML.replace(
                /(<bpmn:task id="Task_Low"[^]*?)(<\/bpmn:task>)/,
                '$1<bpmn:property id="Property_3" name="__targetRef_placeholder" /><bpmn:property id="Property_4" name="own" />$2',
            ),
        );
        const reconnect = (id: string) =>
            service("modeling").reconnectEnd(
                element(id),
                element("Task_Low"),
                centre(element("Task_Low")),
            );

        const wrong = await roundTrip([
            { name: "reconnect the first", run: () => reconnect("DataIn_1") },
            { name: "reconnect the second", run: () => reconnect("DataIn_2") },
            { name: "change the task", run: () => typeChange("Task_Low", "bpmn:UserTask") },
        ]);

        expect(wrong).toEqual([]);
    });

    it.each<[string, () => unknown, () => unknown]>([
        [
            "outgoing flows",
            () => remove("Flow_High"),
            () => typeChange("Gateway", "bpmn:InclusiveGateway"),
        ],
        [
            "incoming flows",
            () => remove("Flow_3"),
            () => typeChange("Join", "bpmn:InclusiveGateway"),
        ],
        ["boundary events", () => remove("Timer"), () => typeChange("Task_Low", "bpmn:UserTask")],
    ])("leaves the canvas its %s in order for the next edit", async (_name, undone, next) => {
        await open(PROCESS_XML);
        next();
        const expected = await modeler.exportDiagram();

        await open(PROCESS_XML);
        undone();
        service("commandStack").undo();
        next();

        const settled = (xml: string) => xml.replace(/(Activity|Gateway)_\w{7}/g, "$1_X");
        expect(difference(settled(expected), settled(await modeler.exportDiagram()))).toEqual([]);
    });

    it("gives a data store beside the pools its process and plane back on undo", async () => {
        await open(POOLS_XML);
        const { businessObject, di } = element("Store_2");
        const [process, plane] = [businessObject.$parent, di.$parent];

        remove("Store_2");
        service("commandStack").undo();

        expect(businessObject.$parent).toBe(process);
        expect(di.$parent).toBe(plane);
        expect(plane.planeElement).toContain(di);
    });

    it("writes the bounds of a label a command creates", async () => {
        await open(PROCESS_XML);
        const { businessObject, di } = element("Flow_1");

        const label = service("modeling").createLabel(
            element("Flow_1"),
            { x: 240, y: 60 },
            { id: "Flow_1_label", businessObject, di, width: 40, height: 14 },
        );

        expect(di.label.bounds).toMatchObject({ x: label.x, y: label.y, width: 40 });
    });

    it("draws the content of a collapsed sub-process again on the undo of its type change", async () => {
        const base = await open(PROCESS_XML);
        const planeOf = (id: string) => service("canvas").findRoot(`${id}_plane`);
        const drawn = planeOf("Sub_Closed").children.map(({ id }: AnyService) => id);

        service("bpmnReplace").replaceElement(element("Sub_Closed"), {
            type: "bpmn:Transaction",
            isExpanded: false,
        });
        service("commandStack").undo();

        const plane = planeOf("Sub_Closed");
        expect(plane.children.map(({ id }: AnyService) => id)).toEqual(drawn);
        service("canvas").setRootElement(plane);
        for (const id of drawn) {
            expect(service("elementRegistry").getGraphics(id).isConnected).toBe(true);
        }
        expect(await modeler.exportDiagram()).toBe(base);
    });
});

/** The gateway's flows in the order an engine evaluates their conditions. */
const branches = (xml: string): string[] =>
    [...xml.matchAll(/<bpmn:sequenceFlow id="(\w+)"[^>]*sourceRef="Gateway"/g)].map(([, id]) => id);

describe("a gateway with overlapping conditions", () => {
    it.each<[string, () => unknown]>([
        ["a delete of its first flow", () => remove("Flow_High")],
        ["its own delete", () => remove("Gateway")],
        ["a delete of a target", () => remove("Task_High")],
        [
            "a type change",
            () =>
                service("bpmnReplace").replaceElement(element("Gateway"), {
                    type: "bpmn:InclusiveGateway",
                }),
        ],
        [
            "a reconnect of its first flow",
            () =>
                service("modeling").reconnectStart(
                    element("Flow_High"),
                    element("Task_A"),
                    centre(element("Task_A")),
                ),
        ],
    ])("asks its conditions in the opened order after the undo of %s", async (_name, edit) => {
        const base = await open(PROCESS_XML);

        edit();
        service("commandStack").undo();
        const undone = await modeler.exportDiagram();

        expect(branches(undone)).toEqual(["Flow_High", "Flow_Low", "Flow_Else"]);
        expect(undone).toBe(base);
    });

    const defaultOf = (id: string) => element(id).businessObject.default?.id;

    it("keeps its default flow on the redo of a type change", async () => {
        await open(PROCESS_XML);
        service("bpmnReplace").replaceElement(element("Gateway"), {
            type: "bpmn:InclusiveGateway",
        });
        const changed = await modeler.exportDiagram();

        service("commandStack").undo();
        service("commandStack").redo();

        expect(defaultOf("Gateway")).toBe("Flow_Else");
        expect(await modeler.exportDiagram()).toBe(changed);
    });

    it("keeps its default flow when another gateway's default is moved to it and back by the undo", async () => {
        const base = await open(PROCESS_XML);

        service("modeling").reconnectStart(
            element("Flow_Else"),
            element("Join"),
            centre(element("Join")),
        );
        service("commandStack").undo();

        expect([defaultOf("Gateway"), defaultOf("Join")]).toEqual(["Flow_Else", "Flow_7"]);
        expect(await modeler.exportDiagram()).toBe(base);
    });
});
