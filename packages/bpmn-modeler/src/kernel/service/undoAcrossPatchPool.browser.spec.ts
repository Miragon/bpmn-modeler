import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createModeler } from "../../composition/createModeler";
import type { BpmnModelerHandle } from "../../modeler/port/publicApi";
import { afterPaint, mountWithPanel, removeMounts } from "../../testing/surfaceMount";
import { DIAGRAM_RELOADS } from "../domain/diagramReloadsName";
import type { DiagramReloads } from "./diagramReloads";

/*
 * Our edits in a pool with lanes, then a peer's move of the pool, made in
 * bpmn-js or written into the text, then undo all and redo all. A step that
 * stays must put every task back into the pool and into its lane, wherever
 * the pool went, and leave the pool where the peer put it.
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- bpmn-js services, read as the specs read them */
type AnyService = any;

const POOL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Pool_1" name="Pool" processRef="Process_1" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:laneSet id="LaneSet_1">
      <bpmn:lane id="Lane_A" name="A">
        <bpmn:flowNodeRef>Task_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_3</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_B" name="B">
        <bpmn:flowNodeRef>Task_2</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:task id="Task_1" name="One" />
    <bpmn:task id="Task_2" name="Two" />
    <bpmn:task id="Task_3" name="Three" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Collaboration_1">
      <bpmndi:BPMNShape id="Pool_1_di" bpmnElement="Pool_1" isHorizontal="true"><dc:Bounds x="100" y="100" width="600" height="300" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_A_di" bpmnElement="Lane_A" isHorizontal="true"><dc:Bounds x="130" y="100" width="570" height="150" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_B_di" bpmnElement="Lane_B" isHorizontal="true"><dc:Bounds x="130" y="250" width="570" height="150" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="200" y="140" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_3_di" bpmnElement="Task_3"><dc:Bounds x="400" y="140" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2"><dc:Bounds x="200" y="290" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

let local: BpmnModelerHandle;
let peer: BpmnModelerHandle;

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
    peer = await open(-5000);
});

afterAll(async () => {
    await afterPaint();
    for (const modeler of [local, peer]) modeler?.destroy();
    removeMounts();
});

const service = (modeler: BpmnModelerHandle, name: string): AnyService =>
    modeler.getService<AnyService>(name);
const element = (modeler: BpmnModelerHandle, id: string): AnyService =>
    service(modeler, "elementRegistry").get(id) as ReturnType<ElementRegistry["get"]>;
const modeling = (modeler: BpmnModelerHandle) => service(modeler, "modeling");
const commandStack = (modeler: BpmnModelerHandle) => service(modeler, "commandStack");

function stepsOf(modeler: BpmnModelerHandle): { undo: number; redo: number } {
    const { _stack: stack, _stackIdx: index } = commandStack(modeler);
    const count = (actions: { id: unknown }[]) => new Set(actions.map(({ id }) => id)).size;
    return { undo: count(stack.slice(0, index + 1)), redo: count(stack.slice(index + 1)) };
}

const EDITS: Readonly<Record<string, (modeler: BpmnModelerHandle) => void>> = {
    "a delete of a task": (m) => modeling(m).removeElements([element(m, "Task_2")]),
    "a create of a task in a lane": (m) =>
        modeling(m).createShape({ type: "bpmn:Task" }, { x: 500, y: 330 }, element(m, "Pool_1")),
    "a move of a task into another lane": (m) =>
        modeling(m).moveElements([element(m, "Task_3")], { x: 0, y: 130 }),
};

// Far enough that a task put back at its old place lies outside the moved pool.
const SHIFT = { x: 0, y: 300 };

const PEERS: Readonly<Record<string, (xml: string) => Promise<string>>> = {
    "a bpmn-js peer": async (xml) => {
        await peer.loadDiagram(xml);
        modeling(peer).moveElements([element(peer, "Pool_1")], { x: 0, y: 300 });
        return peer.exportDiagram();
    },
    "a text peer": async (xml) => {
        // The pool, its lanes and its tasks, as a hand edit of the text moves them.
        await peer.loadDiagram(xml);
        const ids = element(peer, "Pool_1")
            .children.filter((child: AnyService) => child.type !== "label")
            .map((child: AnyService) => child.id);
        return ["Pool_1", ...ids].reduce(
            (text: string, id: string) =>
                text.replace(
                    new RegExp(
                        `(bpmnElement="${id}"[^>]*>\\s*<dc:Bounds x=")(-?[\\d.]+)(" y=")(-?[\\d.]+)`,
                    ),
                    (_whole, head: string, x: string, between: string, y: string) =>
                        `${head}${Number(x) + SHIFT.x}${between}${Number(y) + SHIFT.y}`,
                ),
            xml,
        );
    },
};

const inside = (shape: AnyService, box: AnyService): boolean =>
    shape.x >= box.x &&
    shape.y >= box.y &&
    shape.x + shape.width <= box.x + box.width &&
    shape.y + shape.height <= box.y + box.height;

const centreInside = (shape: AnyService, box: AnyService): boolean => {
    const [x, y] = [shape.x + shape.width / 2, shape.y + shape.height / 2];
    return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
};

/** Where the canvas breaks the pool's layout, or moved the pool off the peer's place. */
function misplaced(modeler: BpmnModelerHandle, poolAt: readonly number[]): string[] {
    const pool = element(modeler, "Pool_1");
    const tasks = service(modeler, "elementRegistry").filter(
        (shape: AnyService) => shape.type === "bpmn:Task",
    );
    return [
        ...(pool.x === poolAt[0] && pool.y === poolAt[1] ? [] : ["the pool moved"]),
        ...tasks
            .filter((task: AnyService) => !inside(task, pool))
            .map((task: AnyService) => `${task.id} outside the pool`),
        ...["Lane_A", "Lane_B"].flatMap((laneId) => {
            const lane = element(modeler, laneId);
            return (lane.businessObject.flowNodeRef ?? [])
                .map((node: AnyService) => element(modeler, node.id))
                .filter((task: AnyService) => task && !centreInside(task, lane))
                .map((task: AnyService) => `${task.id} outside ${laneId}`);
        }),
    ];
}

describe("a patched peer's move of a pool against our edits in it", () => {
    const cells = Object.keys(EDITS).flatMap((edit) =>
        Object.keys(PEERS).flatMap((peerName) =>
            [0, 1].map((undoBefore) => [edit, peerName, undoBefore] as const),
        ),
    );

    it.each(cells)(
        "%s, then %s's move of the pool (%i undone before): what stays undoes and redoes into the pool",
        async (edit, peerName, undoBefore) => {
            await local.loadDiagram(POOL_XML);
            EDITS[edit](local);
            for (let undo = 0; undo < undoBefore; undo++) commandStack(local).undo();

            await local.reloadDiagram(await PEERS[peerName](await local.exportDiagram()));
            const reload = local.getService<DiagramReloads>(DIAGRAM_RELOADS).lastReload;
            const kept = stepsOf(local);
            const pool = element(local, "Pool_1");
            const poolAt = [pool.x, pool.y];
            const failures: string[] = [];
            while (commandStack(local).canUndo()) commandStack(local).undo();
            failures.push(...misplaced(local, poolAt).map((failure) => `undo: ${failure}`));
            while (commandStack(local).canRedo()) commandStack(local).redo();
            failures.push(...misplaced(local, poolAt).map((failure) => `redo: ${failure}`));
            console.log(
                `UNDO_ACROSS_POOL ${JSON.stringify({ edit, peerName, undoBefore, reload, kept })}`,
            );

            expect(failures).toEqual([]);
        },
    );
});
