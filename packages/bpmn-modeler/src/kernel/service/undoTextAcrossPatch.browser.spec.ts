import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createModeler } from "../../composition/createModeler";
import type { BpmnModelerHandle } from "../../modeler/port/publicApi";
import { afterPaint, mountWithPanel, removeMounts } from "../../testing/surfaceMount";
import { DIAGRAM_RELOADS } from "../domain/diagramReloadsName";
import type { DiagramReloads } from "./diagramReloads";

/*
 * Our delete, reconnect or type change, then a peer's change of the text, then
 * undo: the element comes back at its place in the peer's text, also when the
 * peer put elements into the list around it, took some out or replaced them.
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- bpmn-js services, read as the specs read them */
type AnyService = any;

const flow = (id: string, target: string, condition: string) =>
    `<bpmn:sequenceFlow id="${id}" sourceRef="Gateway" targetRef="${target}"><bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${condition}</bpmn:conditionExpression></bpmn:sequenceFlow>`;
const task = (id: string, incoming: string) =>
    `<bpmn:task id="${id}" name="${id}"><bpmn:incoming>${incoming}</bpmn:incoming></bpmn:task>`;
const box = (id: string, x: number, y: number, size: number) =>
    `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"><dc:Bounds x="${x}" y="${y}" width="${size}" height="${size}" /></bpmndi:BPMNShape>`;
const line = (id: string, y: number) =>
    `<bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}"><di:waypoint x="250" y="265" /><di:waypoint x="400" y="${y}" /></bpmndi:BPMNEdge>`;

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:exclusiveGateway id="Gateway" name="Which?" default="Flow_C"><bpmn:outgoing>Flow_A</bpmn:outgoing><bpmn:outgoing>Flow_B</bpmn:outgoing><bpmn:outgoing>Flow_C</bpmn:outgoing></bpmn:exclusiveGateway>
    ${task("Task_A", "Flow_A")}${task("Task_B", "Flow_B")}${task("Task_C", "Flow_C")}
    <bpmn:task id="Task_Far" name="Far" />
    <bpmn:startEvent id="Start" name="Order in" />
    ${flow("Flow_A", "Task_A", "${a}")}${flow("Flow_B", "Task_B", "${b}")}
    <bpmn:sequenceFlow id="Flow_C" sourceRef="Gateway" targetRef="Task_C" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      ${box("Gateway", 200, 240, 50)}${box("Task_A", 400, 100, 80)}${box("Task_B", 400, 225, 80)}${box("Task_C", 400, 350, 80)}${box("Task_Far", 700, 500, 80)}${box("Start", 100, 500, 36)}
      ${line("Flow_A", 140)}${line("Flow_B", 265)}${line("Flow_C", 390)}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

let modeler: BpmnModelerHandle;

beforeAll(async () => {
    const { container, panel } = mountWithPanel(1200, 800);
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
const undoAll = () => {
    while (service("commandStack").canUndo()) service("commandStack").undo();
};

async function open(): Promise<string> {
    await modeler.loadDiagram(XML);
    const settled = await modeler.exportDiagram();
    await modeler.loadDiagram(settled);
    return modeler.exportDiagram();
}

const OUR_EDITS: Readonly<Record<string, () => unknown>> = {
    "delete of a flow": () => service("modeling").removeElements([element("Flow_A")]),
    "delete of the gateway": () => service("modeling").removeElements([element("Gateway")]),
    "delete of a task": () => service("modeling").removeElements([element("Task_A")]),
    "reconnect": () =>
        service("modeling").reconnectEnd(element("Flow_A"), element("Task_C"), { x: 440, y: 390 }),
    "type change": () =>
        service("bpmnReplace").replaceElement(element("Gateway"), {
            type: "bpmn:InclusiveGateway",
        }),
};

const PEER_EDITS: Readonly<Record<string, (xml: string) => string>> = {
    "a rename": (xml) => xml.replace('name="Far"', 'name="Far away"'),
    "a move": (xml) => xml.replace('x="700" y="500"', 'x="720" y="540"'),
    "a documentation": (xml) =>
        xml.replace(
            '<bpmn:task id="Task_Far" name="Far" />',
            '<bpmn:task id="Task_Far" name="Far">\n      <bpmn:documentation>Note</bpmn:documentation>\n    </bpmn:task>',
        ),
};

describe("the undo of our edit after a peer's patched change elsewhere", () => {
    const cells = Object.keys(OUR_EDITS).flatMap((ours) =>
        Object.keys(PEER_EDITS).map((peer) => [ours, peer] as const),
    );

    it.each(cells)("gives the peer's text back after our %s and %s", async (ours, peer) => {
        const base = await open();
        OUR_EDITS[ours]();
        const edited = await modeler.exportDiagram();

        await modeler.reloadDiagram(PEER_EDITS[peer](edited));
        expect(modeler.getService<DiagramReloads>(DIAGRAM_RELOADS).lastReload).toBe("patched");
        expect(service("commandStack").canUndo()).toBe(true);
        undoAll();
        expect(await modeler.exportDiagram()).toBe(PEER_EDITS[peer](base));

        while (service("commandStack").canRedo()) service("commandStack").redo();
        expect(await modeler.exportDiagram()).toBe(PEER_EDITS[peer](edited));
    });
});

describe("a label the file gave no bounds", () => {
    const LABEL =
        '<bpmndi:BPMNLabel><dc:Bounds x="0" y="0" width="40" height="14" /></bpmndi:BPMNLabel>';
    const moveStart = () => service("modeling").moveElements([element("Start")], { x: 30, y: 0 });
    const label = () => element("Start").di.label;

    it("keeps the bounds a peer gave it at the place it stands", async () => {
        const base = await open();
        moveStart();
        service("commandStack").undo();
        const { x, y, width, height } = element("Start").label;
        const labelled = base.replace(
            /(<bpmndi:BPMNShape id="Start_di"[\s\S]*?<dc:Bounds [^>]*>)/,
            `$1${LABEL.replace('x="0" y="0" width="40" height="14"', `x="${x}" y="${y}" width="${width}" height="${height}"`)}`,
        );

        await modeler.reloadDiagram(labelled);

        expect(modeler.getService<DiagramReloads>(DIAGRAM_RELOADS).lastReload).toBe("patched");
        expect(label().bounds).toMatchObject({ x, y });
    });

    it("keeps the colour another writer gave it while it was moved", async () => {
        await open();
        moveStart();
        expect(label().bounds).toBeDefined();
        label().set("color:color", "#ff0000");

        service("commandStack").undo();

        expect(label().bounds).toBeUndefined();
        expect(label().get("color:color")).toBe("#ff0000");
    });
});

/** The text without `id`: its element, and its DI in the plane. */
const without = (id: string) => (xml: string) =>
    xml
        .replace(new RegExp(` *<bpmn:(\\w+) id="${id}"[^>]*(?:/>|>[\\s\\S]*?</bpmn:\\1>)\\n`), "")
        .replace(
            new RegExp(` *<bpmndi:BPMNShape id="${id}_di"[\\s\\S]*?</bpmndi:BPMNShape>\\n`),
            "",
        );

/** The text with a task of the peer's before the element `id`, or before every other. */
const withTaskBefore = (id: string) => (xml: string) =>
    xml
        .replace(
            new RegExp(` *<bpmn:\\w+ id="${id}"`),
            (element) => `    <bpmn:task id="Task_Peer" name="Peer" />\n${element}`,
        )
        .replace(
            /( *<bpmndi:BPMNShape id="Gateway_di")/,
            '      <bpmndi:BPMNShape id="Task_Peer_di" bpmnElement="Task_Peer">\n        <dc:Bounds x="700" y="100" width="100" height="80" />\n      </bpmndi:BPMNShape>\n$1',
        );

/** The text with another type of start event, which the canvas draws anew. */
const retyped = (xml: string) =>
    xml.replace(
        '<bpmn:startEvent id="Start" name="Order in" />',
        '<bpmn:intermediateCatchEvent id="Start" name="Order in" />',
    );

/** The text without `Flow_B`. */
const withoutFlow = (xml: string) =>
    xml
        .replace(/ *<bpmn:outgoing>Flow_B<\/bpmn:outgoing>\n/, "")
        .replace(/>\n *<bpmn:incoming>Flow_B<\/bpmn:incoming>\n *<\/bpmn:task>/, " />")
        .replace(/ *<bpmn:sequenceFlow id="Flow_B"[\s\S]*?<\/bpmn:sequenceFlow>\n/, "")
        .replace(/ *<bpmndi:BPMNEdge id="Flow_B_di"[\s\S]*?<\/bpmndi:BPMNEdge>\n/, "");

/** Swaps the lines of `Flow_B` and `Flow_C`. */
const swappedFlows = (xml: string) => {
    const [first, second] = ["Flow_B", "Flow_C"].map(
        (id) =>
            new RegExp(
                ` *<bpmn:sequenceFlow id="${id}"[^>]*(?:/>|>[\\s\\S]*?</bpmn:sequenceFlow>)\\n`,
            ).exec(xml)![0],
    );
    return xml.replace(first + second, second + first);
};

/** The process as written, and the DI in any order: the undo writes a DI where the patch's remembered order leaves it. */
const written = (xml: string) => {
    const DI = / *<bpmndi:(BPMNShape|BPMNEdge) [\s\S]*?<\/bpmndi:\1>\n/g;
    return { process: xml.replace(DI, ""), di: xml.match(DI)!.sort() };
};

describe("a peer's change of the list our undo gives the element back to", () => {
    const flowElements = () => element("Process_1").businessObject.flowElements as AnyService[];

    it.each<[string, (xml: string) => string]>([
        ["a peer's element in front of the list", withTaskBefore("Gateway")],
        ["a peer's element right after the place", withTaskBefore("Flow_B")],
        ["the element before the place gone", without("Start")],
        ["the element before the place replaced", retyped],
        [
            "the element before the place replaced, the one after it gone and one in front",
            (xml) => withTaskBefore("Gateway")(retyped(withoutFlow(xml))),
        ],
        ["every element without a flow gone", (xml) => without("Task_Far")(without("Start")(xml))],
        ["the flows after the place in another order", swappedFlows],
    ])("puts the flow back at its place in the peer's text, with %s", async (_name, change) => {
        const base = await open();
        OUR_EDITS["delete of a flow"]();
        const edited = await modeler.exportDiagram();
        expect(change(edited)).not.toBe(edited);

        await modeler.reloadDiagram(change(edited));
        expect(modeler.getService<DiagramReloads>(DIAGRAM_RELOADS).lastReload).toBe("patched");
        expect(service("commandStack").canUndo()).toBe(true);
        undoAll();
        expect(written(await modeler.exportDiagram())).toEqual(written(change(base)));

        service("commandStack").redo();
        expect(await modeler.exportDiagram()).toBe(change(edited));
    });

    it("leaves a flow where the peer put it on the undo of a command that did not take it out", async () => {
        await open();
        service("modeling").updateLabel(element("Task_Far"), "Ours");
        const incoming = swappedFlows(await modeler.exportDiagram());

        await modeler.reloadDiagram(incoming);
        expect(service("commandStack").canUndo()).toBe(true);
        undoAll();

        expect(flowElements().at(-1).id).toBe("Flow_B");
        expect(await modeler.exportDiagram()).toBe(incoming.replace('name="Ours"', 'name="Far"'));
    });
});
