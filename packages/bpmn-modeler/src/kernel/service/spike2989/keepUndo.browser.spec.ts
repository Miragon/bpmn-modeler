import { afterAll, describe, expect, it } from "vitest";
import { commands } from "vitest/browser";

import { createModeler } from "../../../composition/createModeler";
import type { BpmnModeler } from "../../../composition/presets/bpmnModeler";
import { mountWithPanel, removeMounts } from "../../../testing/surfaceMount";
import {
    aspectConflicts,
    aspectReferences,
    type PatchPlan,
    patchPeerChange,
    peerAspects,
    stackReferences,
    trimConflicting,
} from "./canvasPatch";
import { FIXTURE_XML } from "./fixture";

/*
 * SPIKE #2989 stage 2 (not for merge): does the local undo stack survive a
 * peer's change that is patched into the canvas instead of imported? Our
 * edits run through real bpmn-js commands; the peer's change is made by a
 * second modeler on the same text, patched in, then we undo all and redo
 * all. Every cell prints one `SPIKE2989` JSON line.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const TIMEOUT = 600_000;

let local: BpmnModeler;
let peer: BpmnModeler;
let reference: BpmnModeler;

async function open(): Promise<BpmnModeler> {
    const { container, panel } = mountWithPanel(1200, 800);
    const modeler = await createModeler(container, {
        engine: "c7",
        propertiesPanel: { parent: panel },
    });
    await modeler.loadDiagram(FIXTURE_XML);
    return modeler;
}

const lines: string[] = [];
function record(entry: unknown): void {
    lines.push(JSON.stringify(entry));
}

afterAll(async () => {
    await commands.writeFile("spike-2989-results/keepUndo.jsonl", `${lines.join("\n")}\n`);
    for (const modeler of [local, peer, reference]) modeler?.destroy();
    removeMounts();
});

const svc = (modeler: BpmnModeler, name: string): Any => modeler.getService(name);
const el = (modeler: BpmnModeler, id: string): Any => svc(modeler, "elementRegistry").get(id);

/* --------------------------- our edits ---------------------------------- */

interface OurEdit {
    readonly name: string;
    readonly command: string;
    run(modeler: BpmnModeler): void;
}

const OUR_EDITS: readonly OurEdit[] = [
    {
        name: "renameTask",
        command: "element.updateLabel",
        run: (m) => svc(m, "modeling").updateLabel(el(m, "Task_A"), "Ours A"),
    },
    {
        name: "renameEvent",
        command: "element.updateLabel (external label)",
        run: (m) => svc(m, "modeling").updateLabel(el(m, "End_1"), "Ours end"),
    },
    {
        name: "moveTask",
        command: "elements.move",
        run: (m) => svc(m, "modeling").moveElements([el(m, "Task_B")], { x: 0, y: 40 }),
    },
    {
        name: "updateProperties",
        command: "element.updateProperties",
        run: (m) =>
            svc(m, "modeling").updateProperties(el(m, "Task_C"), { "camunda:jobPriority": "5" }),
    },
    {
        name: "updateModdleProperties",
        command: "element.updateModdleProperties",
        run: (m) => {
            const shape = el(m, "Task_D");
            svc(m, "modeling").updateModdleProperties(shape, shape.businessObject, {
                "camunda:jobPriority": "7",
            });
        },
    },
    {
        name: "append",
        command: "shape.append",
        run: (m) =>
            svc(m, "modeling").appendShape(
                el(m, "Task_E"),
                { type: "bpmn:Task" },
                { x: 1000, y: 300 },
            ),
    },
    {
        name: "delete",
        command: "elements.delete",
        run: (m) => svc(m, "modeling").removeElements([el(m, "Task_G")]),
    },
    {
        name: "replace",
        command: "shape.replace",
        run: (m) =>
            svc(m, "bpmnReplace").replaceElement(el(m, "Task_R"), { type: "bpmn:UserTask" }),
    },
    {
        name: "moveInSub",
        command: "elements.move (child of a sub-process)",
        run: (m) => svc(m, "modeling").moveElements([el(m, "Task_S1")], { x: 0, y: 40 }),
    },
];

/* --------------------------- peer changes ------------------------------- */

type PeerOp = "none" | "rename" | "move" | "propertyOther" | "propertySame" | "delete";

function applyPeerOp(modeler: BpmnModeler, op: PeerOp, id: string): boolean {
    const element = el(modeler, id);
    if (!element) return false;
    const modeling = svc(modeler, "modeling");
    switch (op) {
        case "none":
            break;
        case "rename":
            modeling.updateLabel(element, `Peer ${id}`);
            break;
        case "move":
            modeling.moveElements([element], { x: 0, y: -30 });
            break;
        case "propertyOther":
            modeling.updateProperties(element, { "camunda:asyncAfter": true });
            break;
        case "propertySame":
            modeling.updateProperties(element, { "camunda:jobPriority": "9" });
            break;
        case "delete":
            modeling.removeElements([element]);
            break;
    }
    return true;
}

/* --------------------------- snapshots ---------------------------------- */

interface Snapshot {
    [id: string]: string;
}

/** A per-element fingerprint of a text, label bounds kept apart. */
async function snapshotOf(
    xml: string,
): Promise<{ elements: Snapshot; labels: Snapshot; warnings: number }> {
    const moddle = svc(local, "moddle");
    const { rootElement, warnings } = await moddle.fromXML(xml, "bpmn:Definitions");
    const elements: Snapshot = {};
    const labels: Snapshot = {};
    const visit = (node: Any) => {
        if (!node || typeof node !== "object" || !node.$type) return;
        if (node.$type === "bpmndi:BPMNShape" || node.$type === "bpmndi:BPMNEdge") {
            const id = node.bpmnElement?.id;
            const geometry =
                node.$type === "bpmndi:BPMNShape"
                    ? `bounds ${node.bounds.x},${node.bounds.y},${node.bounds.width},${node.bounds.height}`
                    : `wps ${(node.waypoint ?? []).map((p: Any) => `${p.x},${p.y}`).join(" ")}`;
            elements[`${id}@di`] = geometry;
            if (node.label?.bounds) {
                const b = node.label.bounds;
                labels[`${id}@label`] = `${b.x},${b.y},${b.width},${b.height}`;
            }
        } else if (typeof node.id === "string" && !node.$type.startsWith("bpmndi:")) {
            const attrs = Object.entries(node)
                .filter(
                    ([key, value]) =>
                        !key.startsWith("$") && (typeof value !== "object" || value === null),
                )
                .map(([key, value]) => `${key}=${String(value)}`)
                .sort()
                .join(";");
            const refs = ["sourceRef", "targetRef", "attachedToRef", "default"]
                .filter((key) => node[key])
                .map((key) => `${key}->${node[key].id}`)
                .join(";");
            const many = ["incoming", "outgoing"]
                .filter((key) => Array.isArray(node[key]) && node[key].length)
                .map(
                    (key) =>
                        `${key}[${node[key]
                            .map((r: Any) => r.id)
                            .sort()
                            .join(",")}]`,
                )
                .join(";");
            elements[node.id] = `${node.$type} parent=${node.$parent?.id} ${attrs} ${refs} ${many}`;
        }
        for (const property of node.$descriptor?.properties ?? []) {
            if (property.isReference) continue;
            const value = node[property.name];
            if (Array.isArray(value)) value.forEach(visit);
            else if (value && typeof value === "object" && value.$type) visit(value);
        }
    };
    visit(rootElement);
    return { elements, labels, warnings: warnings.length };
}

function differences(actual: Snapshot, expected: Snapshot): string[] {
    const keys = new Set([...Object.keys(actual), ...Object.keys(expected)]);
    return [...keys]
        .filter((key) => actual[key] !== expected[key])
        .map((key) => `${key}: ${actual[key] ?? "∅"} ≠ ${expected[key] ?? "∅"}`);
}

/** Edges whose first or last point is off its source or target shape. */
function detachedEdges(modeler: BpmnModeler): string[] {
    const near = (point: Any, shape: Any) =>
        point.x >= shape.x - 2 &&
        point.x <= shape.x + shape.width + 2 &&
        point.y >= shape.y - 2 &&
        point.y <= shape.y + shape.height + 2;
    return svc(modeler, "elementRegistry")
        .filter((element: Any) => element.waypoints && element.source && element.target)
        .filter((connection: Any) => {
            const points = connection.waypoints;
            return (
                !near(points[0], connection.source) ||
                !near(points[points.length - 1], connection.target)
            );
        })
        .map((connection: Any) => connection.id);
}

/** What the canvas draws, per element: the patch must draw what a fresh import of the text draws. */
function canvasFingerprint(modeler: BpmnModeler): Snapshot {
    const fingerprint: Snapshot = {};
    for (const element of svc(modeler, "elementRegistry").getAll() as Any[]) {
        if (!element.parent) continue;
        fingerprint[element.id] = [
            element.type,
            element.parent.id,
            element.hidden ? "hidden" : "shown",
            element.waypoints
                ? element.waypoints.map((p: Any) => `${p.x},${p.y}`).join(" ")
                : `${element.x},${element.y},${element.width},${element.height}`,
            element.labelTarget ? getLabelText(element.labelTarget) : getLabelText(element),
            element.source?.id ?? "",
            element.target?.id ?? "",
        ].join("|");
    }
    return fingerprint;
}
const getLabelText = (element: Any): string => element.businessObject?.name ?? "";

/* --------------------------- one cell ----------------------------------- */

interface Cell {
    readonly stack: string;
    readonly relation:
        | "a-unreferenced"
        | "b-referenced"
        | "c-neighbour"
        | "c-parent"
        | "a-redoSide"
        | "b-redoSide";
    readonly op: PeerOp;
    readonly target: string;
    readonly edits: readonly OurEdit[];
    /** Undo this many of our edits before the peer's change (redo side). */
    readonly undoBefore?: number;
}

function undoAll(modeler: BpmnModeler): number {
    const commandStack = svc(modeler, "commandStack");
    let steps = 0;
    while (commandStack.canUndo() && steps < 100) {
        commandStack.undo();
        steps++;
    }
    return steps;
}

function redoAll(modeler: BpmnModeler): number {
    const commandStack = svc(modeler, "commandStack");
    let steps = 0;
    while (commandStack.canRedo() && steps < 100) {
        commandStack.redo();
        steps++;
    }
    return steps;
}

async function runCell(cell: Cell): Promise<Any> {
    await local.loadDiagram(FIXTURE_XML);
    const commandStack = svc(local, "commandStack");
    for (const edit of cell.edits) edit.run(local);
    for (let i = 0; i < (cell.undoBefore ?? 0); i++) commandStack.undo();
    const ours = await local.exportDiagram();

    await peer.loadDiagram(ours);
    if (!applyPeerOp(peer, cell.op, cell.target)) {
        return { ...describeCell(cell), skipped: `${cell.target} not on the peer's canvas` };
    }
    const incoming = await peer.exportDiagram();

    const touchedBefore = stackReferences(commandStack);
    const aspectsBefore = aspectReferences(commandStack);
    const patch = await patchPeerChange(local, incoming);
    const result: Any = {
        ...describeCell(cell),
        patch: patch.result,
        reason: patch.reason,
        firstDifference: patch.firstDifference,
        touched: patch.plan ? [...patch.plan.touched] : undefined,
        stackDepth: commandStack._stack.length,
    };
    if (patch.result !== "patched") return result;

    const touched = patch.plan!.touched;
    const hits = (ids: Set<string>) => [...touched].filter((id) => ids.has(id));
    result.rule = {
        direct: hits(touchedBefore.direct),
        parents: hits(touchedBefore.parents),
        connectionEnds: hits(touchedBefore.connectionEnds),
        paths: Object.fromEntries(
            hits(new Set([...touchedBefore.direct, ...touchedBefore.parents])).map((id) => [
                id,
                touchedBefore.paths[id],
            ]),
        ),
    };

    await reference.loadDiagram(incoming);
    result.canvasDiffAfterPatch = differences(
        canvasFingerprint(local),
        canvasFingerprint(reference),
    );
    const afterPatch = await local.exportDiagram();
    const incomingSnapshot = await snapshotOf(incoming);
    result.aspectConflicts = aspectConflicts(aspectsBefore, peerAspects(patch.plan!));
    result.afterPatchMatchesIncoming =
        differences((await snapshotOf(afterPatch)).elements, incomingSnapshot.elements).length ===
        0;

    // Expected after undo all: the original text plus only the peer's change.
    await reference.loadDiagram(FIXTURE_XML);
    const referenceHasTarget = applyPeerOp(reference, cell.op, cell.target);
    const expectedAfterUndo = referenceHasTarget ? await reference.exportDiagram() : undefined;

    try {
        result.undoSteps = undoAll(local);
    } catch (error) {
        result.undoThrew = String(error).slice(0, 200);
    }
    const afterUndo = await safeExport(local);
    if (afterUndo.error) result.exportAfterUndoThrew = afterUndo.error;
    if (afterUndo.xml) {
        const snapshot = await snapshotOf(afterUndo.xml);
        result.undoWarnings = snapshot.warnings;
        result.detachedAfterUndo = detachedEdges(local);
        if (expectedAfterUndo) {
            result.undoBytesEqual = afterUndo.xml === expectedAfterUndo;
            if (!result.undoBytesEqual)
                result.undoFirstLines = firstLineDifference(afterUndo.xml, expectedAfterUndo);
            const expected = await snapshotOf(expectedAfterUndo);
            result.undoDiff = differences(snapshot.elements, expected.elements);
            result.undoLabelDiff = differences(snapshot.labels, expected.labels);
        } else {
            result.undoDiff = ["(no reference: the peer's target exists only after our edits)"];
        }
    }

    let expectedAfterRedo: string | undefined;
    if (cell.undoBefore) {
        await reference.loadDiagram(incoming);
        try {
            for (const redone of cell.edits.slice(-cell.undoBefore)) redone.run(reference);
            expectedAfterRedo = await reference.exportDiagram();
        } catch (error) {
            result.noRedoReference = String(error).slice(0, 120);
        }
    }

    try {
        result.redoSteps = redoAll(local);
    } catch (error) {
        result.redoThrew = String(error).slice(0, 200);
    }
    const afterRedo = await safeExport(local);
    if (afterRedo.error) result.exportAfterRedoThrew = afterRedo.error;
    if (afterRedo.xml) {
        const snapshot = await snapshotOf(afterRedo.xml);
        result.redoWarnings = snapshot.warnings;
        result.detachedAfterRedo = detachedEdges(local);
        // With an undo side before the peer's change, redo goes past what the peer saw.
        const redoExpected = cell.undoBefore
            ? expectedAfterRedo && (await snapshotOf(expectedAfterRedo))
            : incomingSnapshot;
        result.redoDiff = redoExpected
            ? differences(snapshot.elements, redoExpected.elements)
            : ["(no reference for the redo side)"];
        result.redoLabelDiff = redoExpected
            ? differences(snapshot.labels, redoExpected.labels)
            : [];
        const redoBytesExpected = cell.undoBefore ? expectedAfterRedo : incoming;
        result.redoBytesEqual = afterRedo.xml === redoBytesExpected;
        if (!result.redoBytesEqual && redoBytesExpected) {
            result.redoFirstLines = firstLineDifference(afterRedo.xml, redoBytesExpected);
        }
    }
    result.safe =
        !result.undoThrew &&
        !result.redoThrew &&
        !result.exportAfterUndoThrew &&
        !result.exportAfterRedoThrew &&
        result.undoWarnings === 0 &&
        result.redoWarnings === 0 &&
        result.detachedAfterUndo.length === 0 &&
        result.detachedAfterRedo.length === 0 &&
        (result.undoDiff?.length ?? 0) === 0 &&
        (result.redoDiff?.length ?? 0) === 0 &&
        (result.undoLabelDiff?.length ?? 0) === 0 &&
        (result.redoLabelDiff?.length ?? 0) === 0;
    return result;
}

function firstLineDifference(actual: string, expected: string): string {
    const left = actual.split("\n");
    const right = expected.split("\n");
    const index = left.findIndex((line, i) => line !== right[i]);
    return `line ${index + 1}: «${(left[index] ?? "").trim().slice(0, 160)}» vs «${(right[index] ?? "").trim().slice(0, 160)}»`;
}

async function safeExport(modeler: BpmnModeler): Promise<{ xml?: string; error?: string }> {
    try {
        return { xml: await modeler.exportDiagram() };
    } catch (error) {
        return { error: String(error).slice(0, 200) };
    }
}

function describeCell(cell: Cell) {
    return {
        stack: cell.stack,
        relation: cell.relation,
        op: cell.op,
        target: cell.target,
        undoBefore: cell.undoBefore ?? 0,
    };
}

/** The peer's change, per aspect, is still in `actual` as `incoming` has it. */
function peerKept(actual: Snapshot, incoming: Snapshot, plan: PatchPlan): string[] {
    const lost: string[] = [];
    const geometryIds = [
        ...plan.bounds.map(({ elementId }) => elementId),
        ...plan.waypoints.map(({ elementId }) => elementId),
    ];
    for (const id of geometryIds) {
        if (actual[`${id}@di`] !== incoming[`${id}@di`]) lost.push(`${id}@di`);
    }
    for (const { id, key } of plan.props) {
        const pick = (text = "") => text.split(/[ ;]/).find((part) => part.startsWith(`${key}=`));
        if (pick(actual[id]) !== pick(incoming[id])) lost.push(`${id}#${key}`);
    }
    for (const id of plan.deleted) if (actual[id] !== undefined) lost.push(`${id} back`);
    return lost;
}

/** Our edits, the peer's change patched in, the stack trimmed at the newest conflict, then undo all and redo all. */
async function runTrimmedCell(cell: Cell): Promise<Any> {
    await local.loadDiagram(FIXTURE_XML);
    const commandStack = svc(local, "commandStack");
    for (const edit of cell.edits) edit.run(local);
    for (let i = 0; i < (cell.undoBefore ?? 0); i++) commandStack.undo();
    await peer.loadDiagram(await local.exportDiagram());
    applyPeerOp(peer, cell.op, cell.target);
    const incoming = await peer.exportDiagram();
    const patch = await patchPeerChange(local, incoming);
    const result: Any = { ...describeCell(cell), patch: patch.result };
    if (patch.result !== "patched") return result;
    result.trim = trimConflicting(commandStack, patch.plan!);
    const stateAfterPatch = await snapshotOf(await local.exportDiagram());
    const incomingSnapshot = await snapshotOf(incoming);
    try {
        result.undoSteps = undoAll(local);
    } catch (error) {
        result.undoThrew = String(error).slice(0, 200);
    }
    const afterUndo = await safeExport(local);
    if (afterUndo.xml) {
        const snapshot = await snapshotOf(afterUndo.xml);
        result.undoWarnings = snapshot.warnings;
        result.detachedAfterUndo = detachedEdges(local);
        result.peerLostAfterUndo = peerKept(
            snapshot.elements,
            incomingSnapshot.elements,
            patch.plan!,
        );
    } else {
        result.exportAfterUndoThrew = afterUndo.error;
    }
    try {
        result.redoSteps = redoAll(local);
    } catch (error) {
        result.redoThrew = String(error).slice(0, 200);
    }
    const afterRedo = await safeExport(local);
    if (afterRedo.xml) {
        const snapshot = await snapshotOf(afterRedo.xml);
        result.redoWarnings = snapshot.warnings;
        result.detachedAfterRedo = detachedEdges(local);
        // With redo steps kept from before the peer's change, redo goes past the patched state.
        result.redoDiff = cell.undoBefore
            ? peerKept(snapshot.elements, incomingSnapshot.elements, patch.plan!)
            : [
                  ...differences(snapshot.elements, stateAfterPatch.elements),
                  ...differences(snapshot.labels, stateAfterPatch.labels),
              ];
    } else {
        result.exportAfterRedoThrew = afterRedo.error;
    }
    result.safe =
        !result.undoThrew &&
        !result.redoThrew &&
        !result.exportAfterUndoThrew &&
        !result.exportAfterRedoThrew &&
        result.undoWarnings === 0 &&
        result.redoWarnings === 0 &&
        result.detachedAfterUndo.length === 0 &&
        result.detachedAfterRedo.length === 0 &&
        result.peerLostAfterUndo.length === 0 &&
        result.redoDiff.length === 0;
    return result;
}

/* --------------------------- the matrix --------------------------------- */

const edit = (name: string) => OUR_EDITS.find((candidate) => candidate.name === name)!;

const TARGETS: Record<string, { b: string[]; c: string[]; parent?: string[] }> = {
    renameTask: { b: ["Task_A"], c: ["Task_B"] },
    renameEvent: { b: ["End_1"], c: ["Task_E"] },
    moveTask: { b: ["Task_B"], c: ["Task_C", "Task_A"] },
    updateProperties: { b: ["Task_C"], c: ["Task_D"] },
    updateModdleProperties: { b: ["Task_D"], c: ["Task_C"] },
    append: { b: ["Task_E"], c: ["End_1"] },
    delete: { b: ["Task_D", "End_2"], c: ["Task_C"] },
    replace: { b: ["Task_K"], c: ["Task_H"] },
    moveInSub: { b: ["Task_S1"], c: ["Task_S2"], parent: ["SubProcess_S"] },
};

const OPS: readonly PeerOp[] = ["rename", "move", "propertyOther", "delete"];
const PROPERTY_EDITS = new Set(["updateProperties", "updateModdleProperties"]);

function singleEditCells(): Cell[] {
    const cells: Cell[] = [];
    for (const ourEdit of OUR_EDITS) {
        const targets = TARGETS[ourEdit.name];
        const ops = PROPERTY_EDITS.has(ourEdit.name) ? [...OPS, "propertySame" as const] : OPS;
        cells.push({
            stack: ourEdit.name,
            relation: "a-unreferenced",
            op: "none",
            target: "Task_F",
            edits: [ourEdit],
        });
        const groups: [Cell["relation"], string[]][] = [
            ["a-unreferenced", ["Task_F"]],
            ["b-referenced", targets.b],
            ["c-neighbour", targets.c],
            ["c-parent", targets.parent ?? []],
        ];
        for (const [relation, ids] of groups) {
            for (const target of ids) {
                for (const op of ops) {
                    cells.push({ stack: ourEdit.name, relation, op, target, edits: [ourEdit] });
                }
            }
        }
    }
    return cells;
}

function fullStackCells(): Cell[] {
    const cells: Cell[] = [
        {
            stack: "all9",
            relation: "a-unreferenced",
            op: "none",
            target: "Task_F",
            edits: OUR_EDITS,
        },
    ];
    const targets = [
        "Task_F",
        "Task_A",
        "End_1",
        "Task_B",
        "Task_C",
        "Task_D",
        "Task_E",
        "Task_K",
        "Task_S1",
        "SubProcess_S",
    ];
    for (const target of targets) {
        for (const op of [...OPS, "propertySame" as const]) {
            cells.push({
                stack: "all9",
                relation: target === "Task_F" ? "a-unreferenced" : "b-referenced",
                op,
                target,
                edits: OUR_EDITS,
            });
        }
    }
    // Peer's change while our last three edits sit on the redo side.
    for (const [target, relation] of [
        ["Task_F", "a-redoSide"],
        ["Task_S1", "b-redoSide"],
        ["Task_D", "b-redoSide"],
        ["Task_K", "b-redoSide"],
    ] as const) {
        for (const op of OPS) {
            cells.push({
                stack: "all9-undo3",
                relation,
                op,
                target,
                edits: OUR_EDITS,
                undoBefore: 3,
            });
        }
    }
    return cells;
}

describe("SPIKE #2989 stage 2: keep the undo stack across a patched peer change", () => {
    it(
        "a full import clears the stack (baseline)",
        async () => {
            local = await open();
            peer = await open();
            reference = await open();
            edit("renameTask").run(local);
            const commandStack = svc(local, "commandStack");
            const before = commandStack.canUndo();
            await local.reloadDiagram(await local.exportDiagram());
            record({
                baseline: { canUndoBefore: before, canUndoAfterImport: commandStack.canUndo() },
            });
            expect(commandStack.canUndo()).toBe(false);
        },
        TIMEOUT,
    );

    it(
        "stack contexts of our edits",
        async () => {
            for (const ourEdit of OUR_EDITS) {
                await local.loadDiagram(FIXTURE_XML);
                ourEdit.run(local);
                const commandStack = svc(local, "commandStack");
                const refs = stackReferences(commandStack);
                const actions = (commandStack._stack as Any[]).map((action) => ({
                    id: action.id,
                    command: action.command,
                    keys: Object.keys(action.context).sort(),
                }));
                record({
                    contexts: {
                        edit: ourEdit.name,
                        actions,
                        direct: [...refs.direct],
                        parents: [...refs.parents],
                        connectionEnds: [...refs.connectionEnds],
                        paths: refs.paths,
                    },
                });
            }
        },
        TIMEOUT,
    );

    it(
        "matrix: single-edit stacks",
        async () => {
            const missed: string[] = [];
            for (const cell of singleEditCells()) {
                const result = await runCell(cell);
                record({ cell: result });
                if (
                    result.patch === "patched" &&
                    !result.safe &&
                    result.aspectConflicts.length === 0
                ) {
                    missed.push(`${cell.stack}/${cell.op}/${cell.target}`);
                }
            }
            // The aspect rule flags every cell where keeping the stack went wrong.
            expect(missed).toEqual([]);
        },
        TIMEOUT,
    );

    it(
        "policy: trim at the newest conflicting entry, every cell",
        async () => {
            const unsafe: string[] = [];
            for (const cell of [...singleEditCells(), ...fullStackCells()]) {
                const result = await runTrimmedCell(cell);
                record({ trimmed: result });
                if (result.patch === "patched" && !result.safe) {
                    unsafe.push(`${cell.stack}/${cell.op}/${cell.target}`);
                }
            }
            expect(unsafe).toEqual([]);
        },
        TIMEOUT,
    );

    it(
        "matrix: all nine edits on the stack",
        async () => {
            const missed: string[] = [];
            for (const cell of fullStackCells()) {
                const result = await runCell(cell);
                record({ cell: result });
                if (
                    result.patch === "patched" &&
                    !result.safe &&
                    result.aspectConflicts.length === 0
                ) {
                    missed.push(`${cell.stack}/${cell.op}/${cell.target}`);
                }
            }
            // The aspect rule flags every cell where keeping the stack went wrong.
            expect(missed).toEqual([]);
        },
        TIMEOUT,
    );
});
