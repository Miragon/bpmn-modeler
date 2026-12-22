import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { NESTED_POOL_XML } from "../../__fixtures__/peerPatchXml";
import { createModeler } from "../../composition/createModeler";
import type { BpmnModelerHandle } from "../../modeler/port/publicApi";
import { canvasDifferences, canvasSnapshot } from "../../testing/canvasSnapshot";
import { afterPaint, mountWithPanel, removeMounts } from "../../testing/surfaceMount";
import { DIAGRAM_RELOADS } from "../domain/diagramReloadsName";
import type { DiagramReloads } from "./diagramReloads";

/*
 * bpmn-js docks each connection on import, usually at the centre of its ends,
 * and its next layout starts there. The docking point is not in the text, so
 * only a move after the patch shows whether the patch set it: each case plays
 * the same move of ours after a patch and after a fresh import of one text.
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- bpmn-js services, read as the specs read them */
type AnyService = any;

type Edit = (modeling: AnyService, element: (id: string) => AnyService) => void;

const edge = (id: string, points: readonly (readonly [number, number])[]) =>
    `<bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${points
        .map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`)
        .join("")}</bpmndi:BPMNEdge>`;

/** NESTED_POOL_XML with a boundary event's flow, a message flow and a note on a sequence flow. */
const CONNECTED_XML = NESTED_POOL_XML.replace(
    "</bpmn:collaboration>",
    `<bpmn:participant id="Pool_2" name="Partner" />
     <bpmn:messageFlow id="Message_1" name="Order" sourceRef="Task_2" targetRef="Pool_2" />
     <bpmn:textAnnotation id="Note_1"><bpmn:text>Why</bpmn:text></bpmn:textAnnotation>
     <bpmn:association id="Association_1" sourceRef="Flow_6" targetRef="Note_1" />
     </bpmn:collaboration>`,
)
    .replace(
        "</bpmn:process>",
        '<bpmn:sequenceFlow id="Flow_7" sourceRef="Boundary_1" targetRef="Task_2" /></bpmn:process>',
    )
    .replace(
        "</bpmndi:BPMNPlane>",
        `<bpmndi:BPMNShape id="Pool_2_di" bpmnElement="Pool_2" isHorizontal="true"><dc:Bounds x="100" y="600" width="1000" height="60" /></bpmndi:BPMNShape>
         <bpmndi:BPMNShape id="Note_1_di" bpmnElement="Note_1"><dc:Bounds x="800" y="330" width="100" height="30" /></bpmndi:BPMNShape>
         ${edge("Flow_7", [
             [340, 218],
             [340, 420],
             [400, 420],
         ])}
         ${edge("Message_1", [
             [450, 460],
             [450, 600],
         ])}
         ${edge("Association_1", [
             [726, 420],
             [815, 360],
         ])}
         </bpmndi:BPMNPlane>`,
    );

const PEER_EDITS: Readonly<Record<string, Edit>> = {
    "a move of a task": (modeling, element) =>
        modeling.moveElements([element("Task_2")], { x: 30, y: -20 }),
    "a move of a task with its boundary event": (modeling, element) =>
        modeling.moveElements([element("Task_1")], { x: -10, y: 45 }),
    "a move of a gateway whose flows have labels": (modeling, element) =>
        modeling.moveElements([element("Gateway_1")], { x: 15, y: 70 }),
    "a move of a sub-process": (modeling, element) =>
        modeling.moveElements([element("Sub_1")], { x: 60, y: 10 }),
    "a move of the partner pool": (modeling, element) =>
        modeling.moveElements([element("Pool_2")], { x: 0, y: 70 }),
    "a resize of a task": (modeling, element) =>
        modeling.resizeShape(element("Task_2"), { x: 400, y: 370, width: 140, height: 100 }),
    "a bend that leaves a task off its centre": (modeling, element) =>
        modeling.updateWaypoints(element("Flow_2"), [
            { x: 370, y: 140 },
            { x: 400, y: 140 },
            { x: 400, y: 160 },
            { x: 425, y: 160 },
        ]),
    "a bend of a labelled flow into the side of its target": (modeling, element) =>
        modeling.updateWaypoints(element("Flow_4"), [
            { x: 450, y: 185 },
            { x: 450, y: 300 },
            { x: 540, y: 300 },
            { x: 540, y: 440 },
            { x: 500, y: 440 },
        ]),
    "a route into another side, as after a reconnect": (modeling, element) =>
        modeling.updateWaypoints(element("Flow_5"), [
            { x: 450, y: 380 },
            { x: 450, y: 340 },
            { x: 640, y: 340 },
            { x: 640, y: 380 },
        ]),
    "a slanted route": (modeling, element) =>
        modeling.updateWaypoints(element("Flow_5"), [
            { x: 500, y: 390 },
            { x: 580, y: 445 },
        ]),
    "a bend of the message flow": (modeling, element) =>
        modeling.updateWaypoints(element("Message_1"), [
            { x: 420, y: 460 },
            { x: 420, y: 530 },
            { x: 700, y: 530 },
            { x: 700, y: 600 },
        ]),
    "a bend of the boundary event's flow": (modeling, element) =>
        modeling.updateWaypoints(element("Flow_7"), [
            { x: 340, y: 218 },
            { x: 340, y: 440 },
            { x: 400, y: 440 },
        ]),
    "a bend of the flow a note hangs on": (modeling, element) =>
        modeling.updateWaypoints(element("Flow_6"), [
            { x: 680, y: 420 },
            { x: 720, y: 420 },
            { x: 720, y: 490 },
            { x: 790, y: 490 },
            { x: 790, y: 438 },
        ]),
};

/** What a writer that keeps the routes of a shape it moves leaves in the text. */
const HAND_EDITS: Readonly<Record<string, readonly [string, string]>> = {
    "a task moved without its flows": [
        '<dc:Bounds x="400" y="380" width="100" height="80" />',
        '<dc:Bounds x="390" y="372" width="100" height="80" />',
    ],
};

const OUR_MOVES: Readonly<Record<string, Edit>> = {
    "Task_1 away from its centre line": (modeling, element) =>
        modeling.moveElements([element("Task_1")], { x: 5, y: 65 }),
    "Task_2 up": (modeling, element) =>
        modeling.moveElements([element("Task_2")], { x: 20, y: -90 }),
    "the gateway down": (modeling, element) =>
        modeling.moveElements([element("Gateway_1")], { x: 10, y: 60 }),
    "both ends of the last flow": (modeling, element) => {
        modeling.moveElements([element("Collapsed_1")], { x: -15, y: 30 });
        modeling.moveElements([element("End_1")], { x: 40, y: -25 });
    },
    "the sub-process, the note and the partner pool": (modeling, element) => {
        modeling.moveElements([element("Sub_1")], { x: 20, y: 25 });
        modeling.moveElements([element("Note_1")], { x: 35, y: 0 });
        modeling.moveElements([element("Pool_2")], { x: 40, y: 50 });
    },
};

let local: BpmnModelerHandle;
let fresh: BpmnModelerHandle;
let peer: BpmnModelerHandle;
let start: string;

async function open(left: number): Promise<BpmnModelerHandle> {
    const { container, panel } = mountWithPanel(1300, 800);
    container.style.left = `${left}px`;
    panel.style.cssText = `position:absolute;left:${left}px;top:820px;width:1300px`;
    return createModeler(container, {
        engine: "c7",
        propertiesPanel: { parent: panel },
        linting: false,
    });
}

beforeAll(async () => {
    local = await open(0);
    fresh = await open(-5000);
    peer = await open(-10000);
    await peer.loadDiagram(CONNECTED_XML);
    start = await peer.exportDiagram();
});

afterAll(async () => {
    await afterPaint();
    for (const modeler of [local, fresh, peer]) modeler?.destroy();
    removeMounts();
});

function play(modeler: BpmnModelerHandle, edit: Edit): void {
    const registry = modeler.getService<AnyService>("elementRegistry");
    edit(modeler.getService("modeling"), (id) => registry.get(id));
}

async function peerText(edit: Edit): Promise<string> {
    await peer.loadDiagram(start);
    play(peer, edit);
    return peer.exportDiagram();
}

/** The canvas after a patch to `text`, and after an import of it. */
async function takeBoth(text: string): Promise<void> {
    await local.loadDiagram(start);
    await local.reloadDiagram(text);
    expect(local.getService<DiagramReloads>(DIAGRAM_RELOADS).lastReload).toBe("patched");
    await fresh.loadDiagram(text);
}

const INCOMING: Readonly<Record<string, () => Promise<string>>> = {
    ...Object.fromEntries(
        Object.entries(PEER_EDITS).map(([name, edit]) => [name, () => peerText(edit)]),
    ),
    ...Object.fromEntries(
        Object.entries(HAND_EDITS).map(([name, [from, to]]) => [
            name,
            () => Promise.resolve(start.replace(from, to)),
        ]),
    ),
};

describe("a connection a peer's change reaches is docked as the import docks it", () => {
    it.each(Object.keys(INCOMING))("after %s", async (name) => {
        const text = await INCOMING[name]();
        expect(text).not.toBe(start);

        await takeBoth(text);

        expect(canvasDifferences(canvasSnapshot(local), canvasSnapshot(fresh))).toEqual([]);
    });

    it.each(
        Object.keys(INCOMING).flatMap((peerChange) =>
            Object.keys(OUR_MOVES).map((ourMove) => ({ peerChange, ourMove })),
        ),
    )("lays our move of $ourMove as after an import, after $peerChange", async (names) => {
        await takeBoth(await INCOMING[names.peerChange]());

        for (const modeler of [local, fresh]) play(modeler, OUR_MOVES[names.ourMove]);

        expect(await local.exportDiagram()).toBe(await fresh.exportDiagram());
    });
});
