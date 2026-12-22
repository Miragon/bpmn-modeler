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

const TASK_2_BOUNDS = '<dc:Bounds x="400" y="380" width="100" height="80" />';

interface Case {
    /** What the peer does in its editor, or what another writer does to the text. */
    readonly peerEdit: Edit | { readonly text: (text: string) => string };
    /** The element we move after the peer's change; none where its route shows no difference. */
    readonly ourMove?: readonly [id: string, x: number, y: number];
}

const moved =
    (id: string, x: number, y: number): Edit =>
    (modeling, element) =>
        modeling.moveElements([element(id)], { x, y });

const bent =
    (id: string, points: readonly (readonly [number, number])[]): Edit =>
    (modeling, element) =>
        modeling.updateWaypoints(
            element(id),
            points.map(([x, y]) => ({ x, y })),
        );

/** Moves Task_2 in the text and leaves its flows' routes, as an agent may. */
const shiftedInText = (text: string) =>
    text.replace(TASK_2_BOUNDS, TASK_2_BOUNDS.replace("400", "390"));

const replacedInText = (text: string) =>
    text.replace(/<bpmn:task (id="Task_2".*?)<\/bpmn:task>/s, "<bpmn:userTask $1</bpmn:userTask>");

const CASES: Readonly<Record<string, Case>> = {
    "a move of a task": { peerEdit: moved("Task_2", 30, -20), ourMove: ["Task_2", 60, 60] },
    "a move of a task with its boundary event": {
        peerEdit: moved("Task_1", -10, 45),
        ourMove: ["Task_1", -30, 0],
    },
    "a move of a gateway whose flows have labels": {
        peerEdit: moved("Gateway_1", 15, 70),
        ourMove: ["Task_1", 0, 30],
    },
    "a move of a sub-process": { peerEdit: moved("Sub_1", 60, 10), ourMove: ["Sub_1", 60, 60] },
    "a move of a pool with a message flow": { peerEdit: moved("Pool_2", 0, 70) },
    "a resize of a task": {
        peerEdit: (modeling, element) =>
            modeling.resizeShape(element("Task_2"), { x: 400, y: 370, width: 140, height: 100 }),
        ourMove: ["Task_2", 30, 0],
    },
    "a bend that leaves a task off its centre": {
        peerEdit: bent("Flow_2", [
            [370, 140],
            [400, 140],
            [400, 160],
            [425, 160],
        ]),
        ourMove: ["Task_1", 60, 60],
    },
    "a bend of a labelled flow into the side of its target": {
        peerEdit: bent("Flow_4", [
            [450, 185],
            [450, 300],
            [540, 300],
            [540, 440],
            [500, 440],
        ]),
        ourMove: ["Task_2", 30, 0],
    },
    "a route between other sides, as after a reconnect": {
        peerEdit: bent("Flow_5", [
            [450, 380],
            [450, 340],
            [640, 340],
            [640, 380],
        ]),
        ourMove: ["Task_2", 0, -30],
    },
    "a slanted route": {
        peerEdit: bent("Flow_5", [
            [500, 390],
            [580, 445],
        ]),
        ourMove: ["Collapsed_1", 0, 30],
    },
    "a bend of a message flow": {
        peerEdit: bent("Message_1", [
            [500, 440],
            [530, 440],
            [530, 600],
        ]),
        ourMove: ["Task_2", 0, -30],
    },
    "a bend of a boundary event's flow": {
        peerEdit: bent("Flow_7", [
            [340, 218],
            [340, 440],
            [400, 440],
        ]),
        ourMove: ["Task_1", 60, 60],
    },
    "a bend of the flow a note hangs on": {
        peerEdit: bent("Flow_6", [
            [680, 420],
            [720, 420],
            [720, 490],
            [790, 490],
            [790, 438],
        ]),
        ourMove: ["Note_1", 0, 30],
    },
    "a move of a task that leaves its flows' routes": {
        peerEdit: { text: shiftedInText },
        ourMove: ["Task_2", -60, -60],
    },
    "a task replaced by one at another place that leaves its flows' routes": {
        peerEdit: { text: (text) => replacedInText(shiftedInText(text)) },
        ourMove: ["Task_2", -60, -60],
    },
};

const MOVED_CASES = Object.entries(CASES).flatMap(([name, { ourMove }]) =>
    ourMove ? [{ name, ourMove }] : [],
);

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

async function peerText({ peerEdit }: Case): Promise<string> {
    if (typeof peerEdit !== "function") return peerEdit.text(start);
    await peer.loadDiagram(start);
    play(peer, peerEdit);
    return peer.exportDiagram();
}

/** Takes the text of `name` into one surface by a patch and into the other by an import. */
async function takeBoth(name: string): Promise<void> {
    const text = await peerText(CASES[name]);
    expect(text).not.toBe(start);
    await local.loadDiagram(start);
    await local.reloadDiagram(text);
    expect(local.getService<DiagramReloads>(DIAGRAM_RELOADS).lastReload).toBe("patched");
    await fresh.loadDiagram(text);
}

describe("a connection a peer's patched change reaches", () => {
    it.each(Object.keys(CASES))("docks as after an import: %s", async (name) => {
        await takeBoth(name);

        expect(canvasDifferences(canvasSnapshot(local), canvasSnapshot(fresh))).toEqual([]);
    });

    it.each(MOVED_CASES)(
        "takes the route of our next move as after an import: $name",
        async ({ name, ourMove }) => {
            await takeBoth(name);

            for (const modeler of [local, fresh]) play(modeler, moved(...ourMove));

            expect(await local.exportDiagram()).toBe(await fresh.exportDiagram());
        },
    );
});
