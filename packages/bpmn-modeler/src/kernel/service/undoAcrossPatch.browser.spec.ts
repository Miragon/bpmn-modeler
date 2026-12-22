import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Connection, Element, Shape } from "diagram-js/lib/model/Types";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createModeler } from "../../composition/createModeler";
import type { BpmnModelerHandle } from "../../modeler/port/publicApi";
import { KEEP_UNDO_XML } from "../../__fixtures__/keepUndoXml";
import { canvasDifferences, canvasSnapshot, withoutOrder } from "../../testing/canvasSnapshot";
import { afterPaint, mountWithPanel, removeMounts } from "../../testing/surfaceMount";
import { DIAGRAM_RELOADS } from "../domain/diagramReloadsName";
import type { DiagramReloads } from "./diagramReloads";

/*
 * Our edits run through real bpmn-js commands, a peer's rename, move, resize,
 * changed waypoints, or added, removed or replaced element is made by a second
 * modeler on our text and patched in, or
 * a move or a rename is written into the text by hand (`textMove`: the bounds
 * of the element and of what it holds or hosts, not its flows or its label;
 * `textRename`: a name long enough to wrap an external label, whose DI stays,
 * so the patch places the label anew); then we undo all and redo all. After each, our canvas must equal a fresh
 * import of the text a modeler without the patch reaches by the same undos
 * and redos with the peer's change made on top, and our export that text.
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- bpmn-js services, read as the specs read them */
type AnyService = any;

interface Point {
    readonly x: number;
    readonly y: number;
}

interface Modeling {
    updateLabel(element: Element, text: string): void;
    moveElements(elements: Element[], delta: Point, target?: Element): void;
    resizeShape(
        shape: Shape,
        bounds: { x: number; y: number; width: number; height: number },
    ): void;
    updateWaypoints(connection: Connection, waypoints: Point[]): void;
    updateProperties(element: Element, properties: Record<string, unknown>): void;
    updateModdleProperties(element: Element, moddle: unknown, properties: object): void;
    appendShape(source: Shape, attrs: { type: string }, position: Point): Shape;
    createShape(
        attrs: { type: string },
        position: Point,
        parent: Element,
        hints?: { attach?: boolean },
    ): Shape;
    removeElements(elements: Element[]): void;
}

interface CommandStack {
    undo(): void;
    redo(): void;
    canUndo(): boolean;
    canRedo(): boolean;
    _stack: { id: unknown }[];
    _stackIdx: number;
}

const TIMEOUT = 600_000;

let local: BpmnModelerHandle;
let peer: BpmnModelerHandle;
let reference: BpmnModelerHandle;
let fresh: BpmnModelerHandle;
const resets = new Map<BpmnModelerHandle, () => void>();

/** Ids the same edits draw from on every modeler, so a replay names what it creates alike. */
function seedIds(modeler: BpmnModelerHandle, side: string): () => void {
    const ids = modeler.getService<AnyService>("moddle").ids;
    let next = 0;
    ids.nextPrefixed = (prefix: string, element: unknown) => {
        let id: string;
        do id = `${prefix}${side}${++next}`;
        while (ids.assigned(id));
        ids.claim(id, element);
        return id;
    };
    return () => {
        next = 0;
    };
}

async function open(left: number, side = ""): Promise<BpmnModelerHandle> {
    const { container, panel } = mountWithPanel(1300, 800);
    container.style.left = `${left}px`;
    panel.style.cssText = `position:absolute;left:${left}px;top:820px;width:1300px`;
    const modeler = await createModeler(container, {
        engine: "c7",
        propertiesPanel: { parent: panel },
        linting: false,
    });
    resets.set(modeler, seedIds(modeler, side));
    return modeler;
}

/** In every id the peer's modelers create. */
const PEER = "Peer_";

/** Loads `xml` with the ids counted from the start. */
async function load(modeler: BpmnModelerHandle, xml: string): Promise<void> {
    await modeler.loadDiagram(xml);
    resets.get(modeler)!();
}

beforeAll(async () => {
    local = await open(0);
    peer = await open(-5000, PEER);
    reference = await open(-10000);
    fresh = await open(-15000, PEER);
});

afterAll(async () => {
    await afterPaint();
    for (const modeler of [local, peer, reference, fresh]) modeler?.destroy();
    removeMounts();
}, TIMEOUT);

const service = <S = AnyService>(modeler: BpmnModelerHandle, name: string): S =>
    modeler.getService<S>(name);
const element = (modeler: BpmnModelerHandle, id: string): AnyService =>
    service<ElementRegistry>(modeler, "elementRegistry").get(id);
const modeling = (modeler: BpmnModelerHandle) => service<Modeling>(modeler, "modeling");
const commandStack = (modeler: BpmnModelerHandle) => service<CommandStack>(modeler, "commandStack");

/* ------------------------------- our edits ------------------------------- */

interface OurEdit {
    readonly name: string;
    /** @returns The id of the element it created, if any. */
    run(modeler: BpmnModelerHandle): string | void;
}

const OUR_EDITS: readonly OurEdit[] = [
    { name: "renameTask", run: (m) => modeling(m).updateLabel(element(m, "Task_A"), "Ours A") },
    { name: "renameEvent", run: (m) => modeling(m).updateLabel(element(m, "End_1"), "Our end") },
    // Before `emptyName` in the full stack, which takes the label away.
    {
        name: "moveLabel",
        run: (m) => modeling(m).moveElements([element(m, "End_1").label], { x: 0, y: 20 }),
    },
    {
        name: "moveTask",
        run: (m) => modeling(m).moveElements([element(m, "Task_B")], { x: 0, y: 40 }),
    },
    {
        name: "resizeTask",
        run: (m) =>
            modeling(m).resizeShape(element(m, "Task_Z"), {
                x: 1080,
                y: 380,
                width: 140,
                height: 80,
            }),
    },
    {
        name: "bend",
        run: (m) =>
            modeling(m).updateWaypoints(element(m, "Flow_WX"), [
                { x: 880, y: 420 },
                { x: 905, y: 420 },
                { x: 905, y: 440 },
                { x: 930, y: 440 },
            ]),
    },
    {
        name: "updateProperties",
        run: (m) =>
            modeling(m).updateProperties(element(m, "Task_C"), { "camunda:jobPriority": "5" }),
    },
    {
        name: "updateModdleProperties",
        run: (m) => {
            const shape = element(m, "Task_D");
            modeling(m).updateModdleProperties(shape, shape.businessObject, {
                "camunda:jobPriority": "7",
            });
        },
    },
    {
        name: "append",
        run: (m) =>
            modeling(m).appendShape(
                element(m, "Task_E"),
                { type: "bpmn:Task" },
                { x: 1010, y: 290 },
            ).id,
    },
    { name: "delete", run: (m) => modeling(m).removeElements([element(m, "Task_G")]) },
    {
        name: "replace",
        run: (m) => {
            service(m, "bpmnReplace").replaceElement(element(m, "Task_R"), {
                type: "bpmn:UserTask",
            });
        },
    },
    {
        name: "moveInSub",
        run: (m) => modeling(m).moveElements([element(m, "Task_S1")], { x: 0, y: 40 }),
    },
    {
        name: "create",
        run: (m) =>
            modeling(m).createShape(
                { type: "bpmn:Task" },
                { x: 1180, y: 620 },
                element(m, "Process_1"),
            ).id,
    },
    { name: "renameGroup", run: (m) => modeling(m).updateLabel(element(m, "Group_1"), "Crew") },
    {
        name: "moveOutOfSub",
        run: (m) =>
            modeling(m).moveElements(
                [element(m, "Task_S3")],
                { x: 0, y: 200 },
                element(m, "Process_1"),
            ),
    },
    {
        name: "moveIntoSub",
        run: (m) =>
            modeling(m).moveElements(
                [element(m, "Task_V")],
                { x: -770, y: 110 },
                element(m, "SubProcess_S"),
            ),
    },
    {
        name: "createInSub",
        run: (m) =>
            modeling(m).createShape(
                { type: "bpmn:Task" },
                { x: 450, y: 680 },
                element(m, "SubProcess_S"),
            ).id,
    },
    { name: "deleteInSub", run: (m) => modeling(m).removeElements([element(m, "Task_S3")]) },
    {
        name: "createBoundary",
        run: (m) => {
            const host = element(m, "Task_Z");
            return modeling(m).createShape(
                { type: "bpmn:BoundaryEvent" },
                { x: host.x + 20, y: host.y + host.height },
                host,
                { attach: true },
            ).id;
        },
    },
    { name: "deleteBoundary", run: (m) => modeling(m).removeElements([element(m, "Boundary_Z")]) },
    { name: "emptyName", run: (m) => modeling(m).updateLabel(element(m, "End_1"), "") },
    { name: "nameEvent", run: (m) => modeling(m).updateLabel(element(m, "Start_1"), "Go") },
];

/* ------------------------------ peer changes ----------------------------- */

type PeerOp =
    | "rename"
    | "move"
    | "resize"
    | "waypoints"
    | "textMove"
    | "textRename"
    | "documentation"
    | "attribute"
    | "extension"
    | "append"
    | "remove"
    | "replace"
    | "boundary";

const SHAPE_OPS: readonly PeerOp[] = ["rename", "move", "resize", "textMove", "textRename"];

/** The peer's ops on shapes and on flows. */
interface PeerOps {
    readonly shapes: readonly PeerOp[];
    readonly flows: readonly PeerOp[];
}

const DRAWN_OPS: PeerOps = { shapes: SHAPE_OPS, flows: ["waypoints"] };

// What an element holds but the canvas does not draw.
const HOLDING_OPS: PeerOps = {
    shapes: ["documentation", "attribute", "extension"],
    flows: ["documentation"],
};

const STRUCTURAL_OPS: PeerOps = {
    shapes: ["append", "remove", "replace", "boundary"],
    flows: ["remove"],
};

/** Whether `op` can be made on `target`, as our edits of `stack` left it. */
const possible = ({ stack, op, target }: Cell): boolean =>
    op === "remove" ||
    target.startsWith("Task") ||
    (target === CREATED && !(op === "boundary" && ["createBoundary", "all"].includes(stack)));

const TEXT_NAME = "A peer's name long enough to wrap";

const TEXT_SHIFT = { x: 40, y: 30 };

/** The element, what it holds and what it hosts, by id; labels and flows stay. */
function heldShapes(target: AnyService): string[] {
    const nested = [...(target.children ?? []), ...(target.attachers ?? [])].filter(
        (child: AnyService) => child.type !== "label" && !child.waypoints,
    );
    return [target.id, ...nested.flatMap(heldShapes)];
}

/** Shifts the DI bounds of `ids` in `xml`, as a peer's text editor would. */
function shiftBounds(xml: string, ids: readonly string[]): string {
    return ids.reduce(
        (text, id) =>
            text.replace(
                new RegExp(
                    `(bpmnElement="${id}"[^>]*>\\s*<dc:Bounds x=")(-?[\\d.]+)(" y=")(-?[\\d.]+)`,
                ),
                (_whole, head: string, x: string, between: string, y: string) =>
                    `${head}${Number(x) + TEXT_SHIFT.x}${between}${Number(y) + TEXT_SHIFT.y}`,
            ),
        xml,
    );
}

/** The peer's text after its change of `id` on `modeler`, which holds our text; none when `id` is not drawn there. */
async function peerTextOf(
    modeler: BpmnModelerHandle,
    op: PeerOp,
    id: string,
): Promise<string | undefined> {
    if (op === "textMove" || op === "textRename") {
        const target = element(modeler, id);
        if (!target) return undefined;
        const ours = await modeler.exportDiagram();
        const theirs =
            op === "textMove"
                ? shiftBounds(ours, heldShapes(target))
                : ours.replace(
                      new RegExp(`(id="${id}")( name="[^"]*")?`),
                      `$1 name="${TEXT_NAME}"`,
                  );
        await modeler.loadDiagram(theirs);
        return theirs;
    }
    return makePeerChange(modeler, op, id) ? modeler.exportDiagram() : undefined;
}

/** Makes the peer's change on `modeler`; `false` when the target is not drawn there. */
function makePeerChange(modeler: BpmnModelerHandle, op: PeerOp, id: string): boolean {
    const target = element(modeler, id);
    if (!target) return false;
    switch (op) {
        case "rename":
            modeling(modeler).updateLabel(target, id === "Group_1" ? "Crow" : `Peer ${id}`);
            break;
        case "move":
            modeling(modeler).moveElements([target], { x: 0, y: -30 });
            break;
        case "resize":
            modeling(modeler).resizeShape(target, {
                x: target.x,
                y: target.y,
                width: target.width + 20,
                height: target.height,
            });
            break;
        case "textMove":
        case "textRename":
            throw new Error("A text change is written into the text, not made on the canvas");
        case "documentation":
            modeling(modeler).updateProperties(target, {
                documentation: [
                    service(modeler, "moddle").create("bpmn:Documentation", { text: `Peer ${id}` }),
                ],
            });
            break;
        case "attribute":
            // Not the value our edit sets: the same value on both sides is no change of the peer's.
            modeling(modeler).updateProperties(target, {
                "camunda:asyncBefore": !target.businessObject.asyncBefore,
            });
            break;
        case "extension": {
            const property = target.businessObject.extensionElements?.values?.[0]?.values?.[0];
            if (property) {
                modeling(modeler).updateModdleProperties(target, property, { value: `Peer ${id}` });
                break;
            }
            const moddle = service(modeler, "moddle");
            modeling(modeler).updateProperties(target, {
                extensionElements: moddle.create("bpmn:ExtensionElements", {
                    values: [
                        moddle.create("camunda:Properties", {
                            values: [
                                moddle.create("camunda:Property", { name: "peer", value: id }),
                            ],
                        }),
                    ],
                }),
            });
            break;
        }
        case "waypoints": {
            const [first, second, ...rest] = target.waypoints as Point[];
            const middle = {
                x: Math.round((first.x + second.x) / 2),
                y: Math.round((first.y + second.y) / 2),
            };
            modeling(modeler).updateWaypoints(target, [first, middle, second, ...rest]);
            break;
        }
        case "append": {
            const at = { x: target.x + 210, y: target.y + 170 };
            modeling(modeler).appendShape(target, { type: "bpmn:Task" }, at);
            break;
        }
        case "remove":
            modeling(modeler).removeElements([target]);
            break;
        case "replace":
            service(modeler, "bpmnReplace").replaceElement(target, { type: "bpmn:ServiceTask" });
            break;
        case "boundary":
            modeling(modeler).createShape(
                { type: "bpmn:BoundaryEvent" },
                { x: target.x + 10, y: target.y },
                target,
                { attach: true },
            );
            break;
    }
    return true;
}

/* --------------------------------- cells --------------------------------- */

type Relation = "unheld" | "held" | "neighbour";

/** Who a peer's change hits, per kind of target; `created` is the element our edit made. */
interface Targets {
    readonly shapes: Partial<Record<Relation, readonly string[]>>;
    readonly flows: Partial<Record<Relation, readonly string[]>>;
}

const CREATED = "$created";

const TARGETS: Readonly<Record<string, Targets>> = {
    renameTask: {
        shapes: { held: ["Task_A"], neighbour: ["Task_B"] },
        flows: { neighbour: ["Flow_AB"] },
    },
    renameEvent: {
        shapes: { held: ["End_1"], neighbour: ["Task_E"] },
        flows: { neighbour: ["Flow_EEnd"] },
    },
    moveTask: {
        shapes: { held: ["Task_B"], neighbour: ["Task_A", "Task_C"] },
        flows: { held: ["Flow_AB", "Flow_BC"], neighbour: ["Flow_CD"] },
    },
    resizeTask: {
        shapes: { held: ["Task_Z"], neighbour: ["Task_X"] },
        flows: { neighbour: ["Flow_WX"] },
    },
    bend: { shapes: { neighbour: ["Task_W", "Task_X"] }, flows: { held: ["Flow_WX"] } },
    updateProperties: {
        shapes: { held: ["Task_C"], neighbour: ["Task_D"] },
        flows: { neighbour: ["Flow_CD"] },
    },
    updateModdleProperties: {
        shapes: { held: ["Task_D"], neighbour: ["Task_C"] },
        flows: { neighbour: ["Flow_DE"] },
    },
    append: {
        shapes: { held: [CREATED], neighbour: ["Task_E", "End_1"] },
        flows: { neighbour: ["Flow_DE"] },
    },
    delete: { shapes: { neighbour: ["Task_D", "End_2"] }, flows: { neighbour: ["Flow_DE"] } },
    replace: { shapes: { held: ["Task_R"], neighbour: ["Task_K"] }, flows: { held: ["Flow_KR"] } },
    moveInSub: {
        shapes: { held: ["Task_S1"], neighbour: ["Task_S2", "SubProcess_S"] },
        flows: { held: ["Flow_S12"] },
    },
    create: { shapes: { held: [CREATED], neighbour: ["Task_Z"] }, flows: {} },
    renameGroup: { shapes: { held: ["Group_1"], neighbour: ["Task_X"] }, flows: {} },
    moveOutOfSub: {
        shapes: { held: ["Task_S3", "SubProcess_S"], neighbour: ["Task_S1"] },
        flows: { neighbour: ["Flow_S12"] },
    },
    moveIntoSub: { shapes: { held: ["Task_V", "SubProcess_S"], neighbour: ["Task_Z"] }, flows: {} },
    createInSub: {
        shapes: { held: [CREATED, "SubProcess_S"], neighbour: ["Task_S2"] },
        flows: { neighbour: ["Flow_S12"] },
    },
    deleteInSub: { shapes: { held: ["SubProcess_S"], neighbour: ["Task_S2"] }, flows: {} },
    createBoundary: { shapes: { held: [CREATED, "Task_Z"], neighbour: ["Task_X"] }, flows: {} },
    deleteBoundary: { shapes: { held: ["Task_Z"], neighbour: ["Task_X"] }, flows: {} },
    emptyName: {
        shapes: { held: ["End_1"], neighbour: ["Task_E"] },
        flows: { neighbour: ["Flow_EEnd"] },
    },
    moveLabel: {
        shapes: { held: ["End_1"], neighbour: ["Task_E"] },
        flows: { neighbour: ["Flow_EEnd"] },
    },
    nameEvent: {
        shapes: { held: ["Start_1"], neighbour: ["Task_A"] },
        flows: { neighbour: ["Flow_SA"] },
    },
};

const UNHELD: Targets = { shapes: { unheld: ["Task_F"] }, flows: { unheld: ["Flow_FH"] } };

interface Cell {
    readonly stack: string;
    readonly edits: readonly OurEdit[];
    /** Our edits undone before the peer's change, so they wait on the redo side. */
    readonly undoBefore: number;
    readonly relation: Relation;
    readonly op: PeerOp;
    readonly target: string;
}

const label = (cell: Cell) =>
    `${cell.stack}${cell.undoBefore ? `-undo${cell.undoBefore}` : ""}/${cell.relation}/${cell.op} ${cell.target}`;

function cellsOf(
    stack: string,
    edits: readonly OurEdit[],
    undoBefore: number,
    targets: readonly Targets[],
    peerOps: PeerOps = DRAWN_OPS,
): Cell[] {
    const cells: Cell[] = [];
    for (const { shapes, flows } of targets) {
        for (const [ops, byRelation] of [
            [peerOps.shapes, shapes],
            [peerOps.flows, flows],
        ] as const) {
            for (const [relation, ids] of Object.entries(byRelation) as [Relation, string[]][]) {
                for (const target of ids) {
                    for (const op of ops)
                        cells.push({ stack, edits, undoBefore, relation, op, target });
                }
            }
        }
    }
    return cells;
}

const singleEditCells = (peerOps?: PeerOps): Cell[] =>
    OUR_EDITS.flatMap((edit) => [
        ...cellsOf(edit.name, [edit], 0, [UNHELD, TARGETS[edit.name]], peerOps),
        // A created element is gone on the redo side, so the peer cannot change it.
        ...cellsOf(edit.name, [edit], 1, [UNHELD, TARGETS[edit.name]], peerOps).filter(
            (cell) => cell.target !== CREATED,
        ),
    ]);

const ALL_HELD: Targets = {
    shapes: {
        held: [
            "Task_A",
            "End_1",
            "Task_B",
            "Task_C",
            "Task_D",
            "Task_E",
            "Task_R",
            "Task_S1",
            "Task_Z",
            "Group_1",
            "SubProcess_S",
            "Task_V",
            "Start_1",
            CREATED,
        ],
    },
    flows: { held: ["Flow_AB", "Flow_WX", "Flow_KR", "Flow_S12"] },
};

const fullStackCells = (peerOps?: PeerOps): Cell[] => [
    ...cellsOf("all", OUR_EDITS, 0, [UNHELD, ALL_HELD], peerOps),
    ...cellsOf("all", OUR_EDITS, 3, [UNHELD, ALL_HELD], peerOps).filter(
        (cell) => cell.target !== CREATED,
    ),
];

/* ------------------------------- one cell -------------------------------- */

interface Outcome {
    readonly cell: string;
    readonly relation: Relation;
    readonly reload: DiagramReloads["lastReload"];
    readonly before?: { readonly undo: number; readonly redo: number };
    readonly kept?: { readonly undo: number; readonly redo: number };
    readonly failures: readonly string[];
}

/** Undo steps on each side: one undo takes every action of one id. */
function stepsOf(modeler: BpmnModelerHandle): { undo: number; redo: number } {
    const { _stack: stack, _stackIdx: index } = commandStack(modeler);
    const count = (actions: { id: unknown }[]) => new Set(actions.map(({ id }) => id)).size;
    return { undo: count(stack.slice(0, index + 1)), redo: count(stack.slice(index + 1)) };
}

/** The definitions as moddle writes them, without the export's `saveXML.start`, which orders the DI and is part of what a cell checks. */
async function written(modeler: BpmnModelerHandle): Promise<string> {
    const { xml } = await service(modeler, "moddle").toXML(
        service(modeler, "bpmnjs").getDefinitions(),
    );
    return xml as string;
}

/** Takes every step; @returns The steps that changed nothing, as one kept on an element the patch replaced would. */
async function takeAll(modeler: BpmnModelerHandle, step: "undo" | "redo"): Promise<number[]> {
    const stack = commandStack(modeler);
    const can = step === "undo" ? () => stack.canUndo() : () => stack.canRedo();
    const idle: number[] = [];
    let steps = 0;
    while (can() && steps < 100) {
        const before = await written(modeler);
        stack[step]();
        steps++;
        if ((await written(modeler)) === before) idle.push(steps);
    }
    return idle;
}

/** The ids of those the peer created: our own beside them come and go with our steps. */
const peersOf = (elements: readonly AnyService[] = []): string[] =>
    elements.map(({ id }) => id as string).filter((id) => id.includes(PEER));

/** What the peer's change set on its target. */
function aspectOf(modeler: BpmnModelerHandle, op: PeerOp, id: string): string | undefined {
    const target = element(modeler, id);
    if (!target) return undefined;
    const { name, categoryValueRef, documentation, asyncBefore, extensionElements } =
        target.businessObject;
    const { x, y, width, height, waypoints } = target;
    const aspects: Record<PeerOp, unknown> = {
        documentation: documentation?.map((entry: AnyService) => entry.text),
        attribute: asyncBefore,
        extension: extensionElements?.values?.map((extension: AnyService) =>
            extension.values?.map((property: AnyService) => [property.name, property.value]),
        ),
        rename: name ?? categoryValueRef?.value,
        move: [x, y],
        textMove: [x, y],
        // A group has no name: the text writes one as an attribute its type does not define.
        textRename: name ?? target.businessObject.$attrs?.name ?? categoryValueRef?.value,
        resize: [x, y, width, height],
        waypoints: waypoints?.map((point: Point) => [point.x, point.y]),
        append: peersOf(target.outgoing?.map((flow: AnyService) => flow.target)),
        remove: "is still drawn",
        replace: target.type,
        boundary: peersOf(target.attachers),
    };
    return JSON.stringify(aspects[op]);
}

/** The text every cell opens; every text after it holds its parse warnings too. */
let opened = KEEP_UNDO_XML;

// `camunda:assignee` belongs to a user task: the parse warns and keeps it, and every export writes it again.
const WARNED_XML = KEEP_UNDO_XML.replace(
    '<bpmn:task id="Task_H"',
    '<bpmn:task id="Task_H" camunda:assignee="kermit"',
);

const targetOf = (cell: Cell, created: string | undefined) =>
    cell.target === CREATED ? created : cell.target;

/**
 * Our canvas and export against a modeler that never held the peer's change
 * across its history: it plays our edits, takes `undos` of them back, and only
 * then gets the peer's change, patched in the same way. A fresh import is no
 * reference here: it differs from any canvas a modeling command drew (a new
 * shape's `collapsed`). The order of siblings is left out: a list the patch
 * put in another order is no aspect of a step, and an undo after it gives an
 * element its old place among other neighbours than an undo before it.
 */
/**
 * The text with each plane's DI elements sorted. A patch remembers the
 * incoming DI order (`FileDiOrdering`), so an element an undo puts back after
 * a patch is written where that order leaves it, not where an undo before the
 * patch would: a different order of the same elements, nothing lost.
 */
let diOrderOnly = 0;

function withDiInOrder(xml: string): string {
    return xml.replace(
        /(<bpmndi:BPMNPlane[^>]*>)([\s\S]*?)(\n\s*<\/bpmndi:BPMNPlane>)/g,
        (_whole, open: string, body: string, close: string) =>
            open +
            [...body.matchAll(/\n\s*<bpmndi:(BPMNShape|BPMNEdge)\b[\s\S]*?<\/bpmndi:\1>/g)]
                .map(([block]) => block)
                .sort()
                .join("") +
            close,
    );
}

/**
 * Redos whose text differs from the reference's only in the order of siblings:
 * a create we take back again goes to the end, after what the peer added,
 * where the reference created ours first. An undo gets no such allowance.
 */
let siblingOrderOnly = 0;

/** The text with the elements of each process and sub-process, and the flows each names, sorted. */
function withSiblingsInOrder(xml: string): string {
    const isContainer = (node: globalThis.Element | null) =>
        node?.localName === "process" || node?.localName === "subProcess";
    const { documentElement } = new DOMParser().parseFromString(xml, "text/xml");
    const nodes = [...documentElement.querySelectorAll("*")].filter(
        (node) => isContainer(node) || isContainer(node.parentElement),
    );
    // Innermost first: a container sorts by the text of what it holds.
    for (const node of nodes.reverse()) {
        const children = [...node.children].map((child) => [child.outerHTML, child] as const);
        children.sort(([a], [b]) => (a < b ? -1 : 1));
        if (children.length > 0) node.replaceChildren(...children.map(([, child]) => child));
    }
    return documentElement.outerHTML;
}

interface Placed {
    readonly id: string;
    readonly parent?: Placed;
    readonly host?: Placed;
    readonly labelTarget?: unknown;
}

/**
 * The sorted comparison would hide what `FileDiOrdering` must keep: a DI
 * written before the DI of its container or host.
 */
function diBeforeItsContainer(modeler: BpmnModelerHandle, xml: string): string[] {
    const planes = [...xml.matchAll(/<bpmndi:BPMNPlane[^>]*>([\s\S]*?)<\/bpmndi:BPMNPlane>/g)].map(
        ([, body]) =>
            [
                ...body!.matchAll(/<bpmndi:(?:BPMNShape|BPMNEdge)\b[^>]*\bbpmnElement="([^"]+)"/g),
            ].map(([, id]) => id!),
    );
    const elements = service<{ getAll(): Placed[] }>(modeler, "elementRegistry").getAll();
    return elements.flatMap((element) =>
        element.labelTarget
            ? []
            : [element.parent, element.host].flatMap((container) => {
                  const order = container && planes.find((ids) => ids.includes(container.id));
                  const [at, after] = order
                      ? [order.indexOf(element.id), order.indexOf(container.id)]
                      : [-1, -1];
                  return at >= 0 && at < after
                      ? [`the DI of ${element.id} is written before that of ${container!.id}`]
                      : [];
              }),
    );
}

async function differencesFrom(cell: Cell, undos: number, at: string): Promise<string[]> {
    await load(reference, opened);
    let created: string | undefined;
    for (const edit of cell.edits) created = edit.run(reference) ?? created;
    for (let undo = 0; undo < undos; undo++) commandStack(reference).undo();
    const target = targetOf(cell, created);
    await load(fresh, await reference.exportDiagram());
    const peerText = target && (await peerTextOf(fresh, cell.op, target));
    if (!peerText) return [`${at}: no reference`];
    await reference.reloadDiagram(peerText);
    if (reference.getService<DiagramReloads>(DIAGRAM_RELOADS).lastReload !== "patched") {
        return [`${at}: the reference did not patch`];
    }
    const [oursAsWritten, theirsAsWritten] = [
        await local.exportDiagram(),
        await reference.exportDiagram(),
    ];
    let [ours, theirs] = [withDiInOrder(oursAsWritten), withDiInOrder(theirsAsWritten)];
    if (at === "redo" && ours !== theirs) {
        [ours, theirs] = [withSiblingsInOrder(ours), withSiblingsInOrder(theirs)];
        if (ours === theirs) siblingOrderOnly++;
    } else if (ours === theirs && oursAsWritten !== theirsAsWritten) diOrderOnly++;
    const canvas = canvasDifferences(
        withoutOrder(canvasSnapshot(local)),
        withoutOrder(canvasSnapshot(reference)),
    );
    const misordered =
        ours === theirs && oursAsWritten !== theirsAsWritten
            ? diBeforeItsContainer(local, oursAsWritten)
            : [];
    return [
        ...(ours === theirs ? [] : [`${at}: export differs`]),
        ...misordered.map((difference) => `${at}: ${difference}`),
        ...canvas.map((difference) => `${at}: ${difference}`),
    ];
}

async function runCell(cell: Cell): Promise<Outcome> {
    await load(local, opened);
    let created: string | undefined;
    for (const edit of cell.edits) created = edit.run(local) ?? created;
    for (let undo = 0; undo < cell.undoBefore; undo++) commandStack(local).undo();
    const target = targetOf(cell, created)!;

    await load(peer, await local.exportDiagram());
    const incoming = (await peerTextOf(peer, cell.op, target)) ?? (await peer.exportDiagram());
    const peerState = aspectOf(peer, cell.op, target);

    const before = stepsOf(local);
    await local.reloadDiagram(incoming);
    const reload = local.getService<DiagramReloads>(DIAGRAM_RELOADS).lastReload;
    const base = { cell: label(cell), relation: cell.relation, reload, before };
    if (reload !== "patched") {
        const left = stepsOf(local);
        return {
            ...base,
            failures: left.undo + left.redo > 0 ? ["the full import kept steps"] : [],
        };
    }
    const kept = stepsOf(local);
    const failures: string[] = [];
    const edits = cell.edits.length;
    const done = edits - cell.undoBefore;
    try {
        const idle = await takeAll(local, "undo");
        if (idle.length > 0) failures.push(`undo ${idle.join(", ")} changed nothing`);
    } catch (error) {
        failures.push(`undo threw: ${String(error).slice(0, 160)}`);
    }
    if (aspectOf(local, cell.op, target) !== peerState) {
        failures.push(`undo reverted the peer's change of ${target}`);
    }
    failures.push(...(await differencesFrom(cell, edits - (done - kept.undo), "undo")));
    try {
        const idle = await takeAll(local, "redo");
        if (idle.length > 0) failures.push(`redo ${idle.join(", ")} changed nothing`);
    } catch (error) {
        failures.push(`redo threw: ${String(error).slice(0, 160)}`);
    }
    const redone = done + kept.redo;
    failures.push(...(await differencesFrom(cell, edits - redone, "redo")));
    return { ...base, kept, failures };
}

/* --------------------------------- specs --------------------------------- */

interface Tally {
    cells: number;
    patched: number;
    imported: number;
    safe: number;
    keptAll: number;
    trimmed: number;
    cleared: number;
    /** Undos or redos whose text differs from the reference's only in its DI order. */
    diOrderOnly: number;
    /** Redos whose text differs from the reference's only in the order of siblings. */
    siblingOrderOnly: number;
}

async function runCells(cells: readonly Cell[]): Promise<{ outcomes: Outcome[]; tally: Tally }> {
    const outcomes: Outcome[] = [];
    diOrderOnly = 0;
    siblingOrderOnly = 0;
    for (const [index, cell] of cells.entries()) {
        // The modelers' debounced work piles up while the cells only await promises.
        if (index % 20 === 0) await afterPaint();
        outcomes.push(await runCell(cell));
    }
    const patched = outcomes.filter((outcome) => outcome.reload === "patched");
    const steps = (side?: { undo: number; redo: number }) => (side ? side.undo + side.redo : 0);
    return {
        outcomes,
        tally: {
            cells: outcomes.length,
            patched: patched.length,
            imported: outcomes.length - patched.length,
            safe: patched.filter((outcome) => outcome.failures.length === 0).length,
            keptAll: patched.filter((outcome) => steps(outcome.kept) === steps(outcome.before))
                .length,
            trimmed: patched.filter(
                (outcome) => steps(outcome.kept) > 0 && steps(outcome.kept) < steps(outcome.before),
            ).length,
            cleared: patched.filter((outcome) => steps(outcome.kept) === 0).length,
            diOrderOnly,
            siblingOrderOnly,
        },
    };
}

const failuresOf = (outcomes: readonly Outcome[]) =>
    outcomes.flatMap((outcome) => outcome.failures.map((failure) => `${outcome.cell}: ${failure}`));

const unheldDropped = (outcomes: readonly Outcome[]) =>
    outcomes
        .filter(
            (outcome) =>
                outcome.relation === "unheld" &&
                (outcome.reload !== "patched" ||
                    outcome.kept?.undo !== outcome.before?.undo ||
                    outcome.kept?.redo !== outcome.before?.redo),
        )
        .map((outcome) => outcome.cell);

describe("a patched peer change keeps the undo steps it does not touch", () => {
    it(
        "keeps every step of one edit against a change of an element no step holds, and stays safe",
        async () => {
            const { outcomes, tally } = await runCells(singleEditCells());
            console.log(`UNDO_ACROSS_PATCH single ${JSON.stringify(tally)}`);

            expect(failuresOf(outcomes)).toEqual([]);
            expect(unheldDropped(outcomes)).toEqual([]);
        },
        TIMEOUT,
    );

    it(
        "trims a stack of every kind of edit at the step the change touches, and stays safe",
        async () => {
            const { outcomes, tally } = await runCells(fullStackCells());
            plainFullStack = outcomes;
            console.log(`UNDO_ACROSS_PATCH all ${JSON.stringify(tally)}`);

            expect(failuresOf(outcomes)).toEqual([]);
            expect(unheldDropped(outcomes)).toEqual([]);
        },
        TIMEOUT,
    );

    it(
        "stays safe against an added, removed or replaced element, with one edit and with all of them",
        async () => {
            const cells = [...singleEditCells(STRUCTURAL_OPS), ...fullStackCells(STRUCTURAL_OPS)];
            const { outcomes, tally } = await runCells(cells.filter(possible));
            console.log(`UNDO_ACROSS_PATCH structural ${JSON.stringify(tally)}`);

            expect(failuresOf(outcomes)).toEqual([]);
            expect(unheldDropped(outcomes)).toEqual([]);
            expect(tally.imported).toBe(0);
        },
        TIMEOUT,
    );
});

/** The full-stack cells on the plain text, which the warned text must match cell for cell. */
let plainFullStack: readonly Outcome[] | undefined;

// Edits of the element whose attribute the parse warns about, one of them of that attribute.
const WARNED_EDITS: readonly OurEdit[] = [
    { name: "renameWarned", run: (m) => modeling(m).updateLabel(element(m, "Task_H"), "Ours H") },
    {
        name: "moveWarned",
        run: (m) => modeling(m).moveElements([element(m, "Task_H")], { x: 0, y: 40 }),
    },
    {
        name: "setWarned",
        run: (m) =>
            modeling(m).updateProperties(element(m, "Task_H"), { "camunda:assignee": "gonzo" }),
    },
    {
        name: "replaceWarnedUser",
        run: (m) => {
            service(m, "bpmnReplace").replaceElement(element(m, "Task_H"), {
                type: "bpmn:UserTask",
            });
        },
    },
    {
        name: "replaceWarnedService",
        run: (m) => {
            service(m, "bpmnReplace").replaceElement(element(m, "Task_H"), {
                type: "bpmn:ServiceTask",
            });
        },
    },
];

const WARNED_TARGETS: Targets = {
    shapes: { held: ["Task_H"], neighbour: ["Task_F"] },
    flows: { held: ["Flow_FH"] },
};

const warnedElementCells = (): Cell[] => [
    ...WARNED_EDITS.flatMap((edit) => [
        ...cellsOf(edit.name, [edit], 0, [WARNED_TARGETS]),
        ...cellsOf(edit.name, [edit], 1, [WARNED_TARGETS]),
    ]),
    ...cellsOf("all", OUR_EDITS, 0, [{ shapes: { unheld: ["Task_H"] }, flows: {} }]),
    ...cellsOf("all", OUR_EDITS, 3, [{ shapes: { unheld: ["Task_H"] }, flows: {} }]),
    ...cellsOf("allWarned", [...OUR_EDITS, ...WARNED_EDITS], 0, [WARNED_TARGETS, ALL_HELD]),
    ...cellsOf("allWarned", [...OUR_EDITS, ...WARNED_EDITS], 2, [WARNED_TARGETS, ALL_HELD]).filter(
        (cell) => cell.target !== CREATED,
    ),
];

describe("a text the parse warns about", () => {
    afterAll(() => {
        opened = KEEP_UNDO_XML;
    });

    it(
        "is patched and trimmed cell for cell as the same text without warnings, and stays safe",
        async () => {
            const keptBy = (outcomes: readonly Outcome[]) =>
                outcomes.map(({ cell, reload, kept }) => ({ cell, reload, kept }));
            opened = KEEP_UNDO_XML;
            const plain = plainFullStack ?? (await runCells(fullStackCells())).outcomes;
            opened = WARNED_XML;
            const { outcomes, tally } = await runCells(fullStackCells());
            console.log(`UNDO_ACROSS_PATCH warned ${JSON.stringify(tally)}`);

            expect(failuresOf(outcomes)).toEqual([]);
            expect(keptBy(outcomes)).toEqual(keptBy(plain));
        },
        TIMEOUT,
    );

    it(
        "patches our edits of the warned element, its attribute included, against the peer's change of it, and stays safe",
        async () => {
            opened = WARNED_XML;
            const { outcomes, tally } = await runCells(warnedElementCells());
            console.log(`UNDO_ACROSS_PATCH warnedElement ${JSON.stringify(tally)}`);
            // Others import as on the plain text: a name that adds a label shape, a group's category value.
            const warnedImported = outcomes
                .filter((outcome) => outcome.reload !== "patched")
                .map((outcome) => outcome.cell)
                .filter((cell) => / (Task_H|Task_F|Flow_FH)$/.test(cell));

            expect(failuresOf(outcomes)).toEqual([]);
            expect(warnedImported).toEqual([]);
        },
        TIMEOUT,
    );
});

/* ------------------------- what an element holds ------------------------- */

// Documentation on Task_D, an extension property on Task_A and a listener on Task_W, which our edits change in place.
const HOLDING_XML = KEEP_UNDO_XML.replace(
    '<bpmn:task id="Task_D" name="D">',
    '<bpmn:task id="Task_D" name="D"><bpmn:documentation>D notes</bpmn:documentation>',
)
    .replace(
        '<bpmn:task id="Task_A" name="A">',
        '<bpmn:task id="Task_A" name="A"><bpmn:extensionElements><camunda:properties><camunda:property name="owner" value="ops" /></camunda:properties></bpmn:extensionElements>',
    )
    .replace(
        '<bpmn:task id="Task_W" name="W">',
        '<bpmn:task id="Task_W" name="W"><bpmn:extensionElements><camunda:executionListener class="com.example.Start" event="start" /></bpmn:extensionElements>',
    );

/**
 * What the properties panel and the script editor create: an element without
 * a `$parent`, set in place earlier (an older step), which the step then edits.
 */
function unparented(modeler: BpmnModelerHandle, type: string, properties: object): AnyService {
    return service(modeler, "bpmnFactory").create(type, properties);
}

const documentation = (modeler: BpmnModelerHandle, text: string) => [
    service(modeler, "moddle").create("bpmn:Documentation", { text }),
];

// Our edits of what an element holds, each as the properties panel makes it.
const HOLDING_EDITS: readonly OurEdit[] = [
    {
        name: "document",
        run: (m) =>
            modeling(m).updateProperties(element(m, "Task_C"), {
                documentation: documentation(m, "Our C notes"),
            }),
    },
    {
        name: "editDocumentation",
        run: (m) => {
            const shape = element(m, "Task_D");
            modeling(m).updateModdleProperties(shape, shape.businessObject.documentation[0], {
                text: "Our D notes",
            });
        },
    },
    {
        name: "setAsync",
        run: (m) =>
            modeling(m).updateProperties(element(m, "Task_E"), { "camunda:asyncBefore": true }),
    },
    {
        name: "editExtension",
        run: (m) => {
            const shape = element(m, "Task_A");
            const property = shape.businessObject.extensionElements.values[0].values[0];
            modeling(m).updateModdleProperties(shape, property, { value: "ours" });
        },
    },
    {
        name: "documentFlow",
        run: (m) =>
            modeling(m).updateProperties(element(m, "Flow_BC"), {
                documentation: documentation(m, "Our flow notes"),
            }),
    },
    {
        // A foreign attribute: one a redo would add is on neither side of the peer's change.
        name: "markDocumentation",
        run: (m) => {
            const shape = element(m, "Task_D");
            modeling(m).updateModdleProperties(shape, shape.businessObject.documentation[0], {
                "camunda:mark": "ours",
            });
        },
    },
    {
        name: "typeDocumentation",
        run: (m) => {
            const shape = element(m, "Task_K");
            const typed = unparented(m, "bpmn:Documentation", { text: "Our" });
            shape.businessObject.documentation = [typed];
            modeling(m).updateModdleProperties(shape, typed, { text: "Our K notes" });
        },
    },
    {
        name: "typeScript",
        run: (m) => {
            const shape = element(m, "Task_W");
            const listener = shape.businessObject.extensionElements.values[0];
            const script = unparented(m, "camunda:Script", {
                scriptFormat: "js",
                value: "start()",
            });
            Object.assign(listener, { class: undefined, script });
            modeling(m).updateModdleProperties(shape, script, { value: "ours()" });
        },
    },
];

const HOLDING_TARGETS: Readonly<Record<string, Targets>> = {
    document: {
        shapes: { held: ["Task_C"], neighbour: ["Task_D"] },
        flows: { neighbour: ["Flow_CD"] },
    },
    editDocumentation: {
        shapes: { held: ["Task_D"], neighbour: ["Task_C"] },
        flows: { neighbour: ["Flow_DE"] },
    },
    setAsync: {
        shapes: { held: ["Task_E"], neighbour: ["End_1"] },
        flows: { neighbour: ["Flow_EEnd"] },
    },
    editExtension: {
        shapes: { held: ["Task_A"], neighbour: ["Task_B"] },
        flows: { neighbour: ["Flow_AB"] },
    },
    documentFlow: { shapes: { neighbour: ["Task_B", "Task_C"] }, flows: { held: ["Flow_BC"] } },
    markDocumentation: {
        shapes: { held: ["Task_D"], neighbour: ["Task_C"] },
        flows: { neighbour: ["Flow_DE"] },
    },
    typeDocumentation: {
        shapes: { held: ["Task_K"], neighbour: ["Task_R"] },
        flows: { neighbour: ["Flow_KR"] },
    },
    typeScript: {
        shapes: { held: ["Task_W"], neighbour: ["Task_X"] },
        flows: { neighbour: ["Flow_WX"] },
    },
};

const holdingTargetsOf = (name: string): Targets => TARGETS[name] ?? HOLDING_TARGETS[name]!;

const holdingSingleCells = (): Cell[] =>
    [...OUR_EDITS, ...HOLDING_EDITS].flatMap((edit) => [
        ...cellsOf(edit.name, [edit], 0, [UNHELD, holdingTargetsOf(edit.name)], HOLDING_OPS),
        ...cellsOf(edit.name, [edit], 1, [UNHELD, holdingTargetsOf(edit.name)], HOLDING_OPS).filter(
            (cell) => cell.target !== CREATED,
        ),
    ]);

const HOLDING_HELD: Targets = {
    shapes: { held: [...new Set([...ALL_HELD.shapes.held!, "Task_K", "Task_W"])] },
    flows: { held: [...ALL_HELD.flows.held!, "Flow_BC"] },
};

const holdingFullStackCells = (): Cell[] => {
    const edits = [...OUR_EDITS, ...HOLDING_EDITS];
    return [
        ...cellsOf("allHolding", edits, 0, [UNHELD, HOLDING_HELD], HOLDING_OPS),
        ...cellsOf("allHolding", edits, 3, [UNHELD, HOLDING_HELD], HOLDING_OPS).filter(
            (cell) => cell.target !== CREATED,
        ),
    ];
};

describe("a peer's change of what an element holds but does not draw", () => {
    afterAll(() => {
        opened = KEEP_UNDO_XML;
    });

    it(
        "keeps every step of one edit against a change of an element no step holds, and stays safe",
        async () => {
            opened = HOLDING_XML;
            const { outcomes, tally } = await runCells(holdingSingleCells());
            console.log(`UNDO_ACROSS_PATCH holdingSingle ${JSON.stringify(tally)}`);

            expect(failuresOf(outcomes)).toEqual([]);
            expect(unheldDropped(outcomes)).toEqual([]);
            expect(
                outcomes.filter((outcome) => outcome.reload !== "patched").map(({ cell }) => cell),
            ).toEqual([]);
        },
        TIMEOUT,
    );

    it(
        "trims a stack of every kind of edit at the step the change touches, and stays safe",
        async () => {
            opened = HOLDING_XML;
            const { outcomes, tally } = await runCells(holdingFullStackCells());
            console.log(`UNDO_ACROSS_PATCH holdingAll ${JSON.stringify(tally)}`);

            expect(failuresOf(outcomes)).toEqual([]);
            expect(unheldDropped(outcomes)).toEqual([]);
        },
        TIMEOUT,
    );
});

describe("the known gaps of the rule", () => {
    const edit = (name: string) => OUR_EDITS.find((candidate) => candidate.name === name)!;
    const cell = (stack: string, op: PeerOp, target: string): Cell => ({
        stack,
        edits: [edit(stack)],
        undoBefore: 0,
        relation: "held",
        op,
        target,
    });

    it.each<[string, Cell]>([
        [
            "a replace, then the peer's rename of the replacement",
            cell("replace", "rename", "Task_R"),
        ],
        ["a create, then the peer's rename of the new element", cell("create", "rename", CREATED)],
        ["a create, then the peer's move of the new element", cell("create", "move", CREATED)],
    ])("%s drops the step and stays safe", async (_name, gap) => {
        const outcome = await runCell(gap);

        expect(outcome.reload).toBe("patched");
        expect(outcome.kept).toEqual({ undo: 0, redo: 0 });
        expect(outcome.failures).toEqual([]);
    });

    it("a group's label, then the peer's rename of it to the same width, keeps no step that holds it", async () => {
        const outcome = await runCell(cell("renameGroup", "rename", "Group_1"));

        expect(outcome.kept?.undo ?? 0).toBe(0);
        expect(outcome.failures).toEqual([]);
    });
});

describe("what still clears the undo history", () => {
    it("a full import clears every step", async () => {
        await load(local, KEEP_UNDO_XML);
        modeling(local).updateLabel(element(local, "Task_A"), "Ours");
        const incoming = (await local.exportDiagram()).replace(
            "</bpmn:process>",
            '</bpmn:process>\n  <bpmn:message id="Message_New" name="Shown nowhere" />',
        );

        await local.reloadDiagram(incoming);

        expect(local.getService<DiagramReloads>(DIAGRAM_RELOADS).lastReload).toBe("imported");
        expect(stepsOf(local)).toEqual({ undo: 0, redo: 0 });
    });
});

describe("a list the peer put in another order", () => {
    it("keeps the steps beside it, whose undo and redo leave the peer's order", async () => {
        await load(local, KEEP_UNDO_XML);
        modeling(local).updateLabel(element(local, "Task_A"), "Ours");
        const ours = await local.exportDiagram();
        const task = new RegExp('\\n\\s*<bpmn:task id="Task_H"[\\s\\S]*?</bpmn:task>').exec(
            ours,
        )![0];
        const incoming = ours
            .replace(task, "")
            .replace(/(<bpmn:process id="Process_1"[^>]*>)/, `$1${task}`);

        await local.reloadDiagram(incoming);

        expect(local.getService<DiagramReloads>(DIAGRAM_RELOADS).lastReload).toBe("patched");
        expect(stepsOf(local)).toEqual({ undo: 1, redo: 0 });
        commandStack(local).undo();
        expect(await local.exportDiagram()).toBe(incoming.replace('name="Ours"', 'name="A"'));
        commandStack(local).redo();
        expect(await local.exportDiagram()).toBe(incoming);
    });
});
