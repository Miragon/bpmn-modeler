import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    centerOfBox,
    completeLabelEditing,
    dragElement,
    movePointerInSteps,
    type PagePoint,
    pagePoint,
    pointBetween,
    pointer,
    requireElement,
    selectElement,
    typeIntoLabelEditor,
} from "../testing/editorGestures";
import { peerWrites } from "../testing/peerChange";
import {
    nameIn,
    removeElement,
    renameElement,
    type ShapePosition,
    shapePositionIn,
} from "../testing/peerEdits";
import { settle, SYNC_WAIT, untilSyncsSettle } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

// Tasks do not resize in bpmn-js; a text annotation does, sideways.
const ANNOTATED_XML = C7_ORDER_PROCESS_XML.replace(
    "  </bpmn:process>",
    `    <bpmn:textAnnotation id="Note_Review"><bpmn:text>Review</bpmn:text></bpmn:textAnnotation>
  </bpmn:process>`,
).replace(
    "    </bpmndi:BPMNPlane>",
    `      <bpmndi:BPMNShape id="Note_Review_di" bpmnElement="Note_Review">
        <dc:Bounds x="400" y="40" width="100" height="40" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>`,
);

type PeerChange = (text: string) => string | Promise<string>;

const RENAME_CHECK_ORDER: PeerChange = (text) =>
    renameElement(text, "Task_CheckOrder", "Verify order");

/** The live webview with what a gesture needs: page coordinates of shapes and the peer. */
class GestureSession {
    private constructor(
        readonly webview: WebviewUnderTest,
        private readonly peerChange: PeerChange | undefined,
    ) {}

    static async open(xml?: string, peerChange = RENAME_CHECK_ORDER): Promise<GestureSession> {
        return new GestureSession(await WebviewUnderTest.boot(bootstrap, { xml }), peerChange);
    }

    /** A control: the same gestures with no peer writing halfway through. */
    static async openWithoutPeer(): Promise<GestureSession> {
        return new GestureSession(await WebviewUnderTest.boot(bootstrap), undefined);
    }

    close(): void {
        this.webview.dispose();
    }

    get host() {
        return this.webview.host;
    }

    get registry(): ElementRegistry {
        return this.webview.surface.get<ElementRegistry>("elementRegistry");
    }

    shape(elementId: string): Shape {
        return this.registry.get(elementId) as Shape;
    }

    toPage(diagramPoint: PagePoint): PagePoint {
        return pagePoint(this.webview.surface, diagramPoint);
    }

    centerOf(elementId: string): PagePoint {
        const shape = this.shape(elementId);
        return this.toPage({ x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 });
    }

    /** Halfway through a gesture the peer writes its change; by default it renames Task_CheckOrder. */
    async midGesture(): Promise<void> {
        if (this.peerChange) {
            await peerWrites(this.webview, await this.peerChange(this.webview.host.text));
        }
    }

    /** The actions diagram-js still counts as running; above 0 it fires no commandStack.changed. */
    commandsStillRunning(): number {
        const commandStack = this.webview.surface.get<{
            _currentExecution: { actions: unknown[] };
        }>("commandStack");
        return commandStack._currentExecution.actions.length;
    }
}

/** Press, three steps, the peer's change, three steps, release. */
async function dragAcrossPeerChange(
    session: GestureSession,
    start: PagePoint,
    end: PagePoint,
): Promise<void> {
    const halfway = pointBetween(start, end, 0.5);
    await pointer.moveTo(start);
    await pointer.press(start);
    await movePointerInSteps(start, halfway, 3);
    await session.midGesture();
    await movePointerInSteps(halfway, end, 3);
    await pointer.release(end);
}

/** After a click on a palette or context pad entry the element follows the pointer to the next click. */
async function carryAcrossPeerChange(
    session: GestureSession,
    from: PagePoint,
    to: PagePoint,
): Promise<void> {
    const nearly = pointBetween(from, to, 0.8);
    await movePointerInSteps(from, nearly, 3);
    await session.midGesture();
    await movePointerInSteps(nearly, to, 3);
    await pointer.click(to);
}

type Gesture = (session: GestureSession) => Promise<void>;

const moveTask: Gesture = async (session) => {
    const start = session.centerOf("Task_ShipOrder");
    await dragAcrossPeerChange(session, start, { x: start.x, y: start.y + 150 });
};

const moveTaskOutOfTheCanvasAndBack: Gesture = async (session) => {
    const start = session.centerOf("Task_ShipOrder");
    const overPanel = centerOfBox(requireElement("#js-properties-panel"));
    const end = { x: start.x, y: start.y + 150 };
    await pointer.press(start);
    await movePointerInSteps(start, overPanel, 3);
    await session.midGesture();
    await movePointerInSteps(overPanel, end, 3);
    await pointer.release(end);
};

const connectShipOrderToCheckOrder: Gesture = async (session) => {
    await selectElement("Task_ShipOrder");
    const entry = requireElement<HTMLElement>('.djs-context-pad .entry[data-action="connect"]');
    await userEvent.click(entry);
    await carryAcrossPeerChange(session, centerOfBox(entry), session.centerOf("Task_CheckOrder"));
};

const makeSpaceWithTheSpaceTool: Gesture = async (session) => {
    await userEvent.click(requireElement('.djs-palette .entry[data-action="space-tool"]'));
    const start = session.toPage({ x: 370, y: 300 });
    await dragAcrossPeerChange(session, start, { x: start.x + 120, y: start.y });
    await userEvent.keyboard("{Escape}");
};

const appendTaskByDraggingFromTheContextPad: Gesture = async (session) => {
    await selectElement("Task_ShipOrder");
    const entry = requireElement('.djs-context-pad .entry[data-action="append.append-task"]');
    await dragAcrossPeerChange(session, centerOfBox(entry), session.toPage({ x: 600, y: 380 }));
};

const placeTaskFromThePalette: Gesture = async (session) => {
    const entry = requireElement<HTMLElement>('.djs-palette .entry[data-action="create.task"]');
    await userEvent.click(entry);
    await carryAcrossPeerChange(session, centerOfBox(entry), session.toPage({ x: 300, y: 380 }));
};

const resizeAnnotation: Gesture = async (session) => {
    await selectElement("Note_Review");
    const handle = centerOfBox(requireElement(".djs-resizer-e"));
    await dragAcrossPeerChange(session, handle, { x: handle.x + 90, y: handle.y });
};

interface DiagramOffset {
    readonly dx: number;
    readonly dy: number;
}

interface HeldMove {
    readonly grab: string;
    /** Where the pointer is when the peer writes; omitted, the press has not become a drag yet. */
    readonly nudge?: DiagramOffset;
    readonly release: DiagramOffset | "outside the canvas";
}

/**
 * Press at the centre of `grab`, move five steps to `nudge`, let the peer's change land, move
 * five steps to `release` and let go. Offsets are diagram units from the grab point.
 */
async function holdMoveAcrossPeerChange(session: GestureSession, move: HeldMove): Promise<void> {
    const start = session.centerOf(move.grab);
    const scale = session.webview.surface.get<Canvas>("canvas").viewbox().scale;
    const toPointer = ({ dx, dy }: DiagramOffset): PagePoint => ({
        x: start.x + dx * scale,
        y: start.y + dy * scale,
    });
    const nudged = move.nudge ? toPointer(move.nudge) : start;
    const end =
        move.release === "outside the canvas"
            ? centerOfBox(requireElement("#js-properties-panel"))
            : toPointer(move.release);
    await pointer.moveTo(start);
    await pointer.press(start);
    if (move.nudge) await movePointerInSteps(start, nudged, 5);
    await session.midGesture();
    await movePointerInSteps(nudged, end, 5);
    await pointer.release(end);
}

// Task_ShipOrder is 100 x 80 at (400, 160); Flow_ToEnd runs right of it, EndEvent_OrderShipped
// sits 130 to the right of its centre, nothing is drawn below y = 240.
const NUDGE_SHIP_ORDER = { dx: 20, dy: 0 };
const OVER_ITS_OWN_SPOT = { dx: 40, dy: 0 };

/** No error reached the output channel or a loss the page, diagram-js runs no command and no drag is left. */
async function expectHealthyEditor(session: GestureSession): Promise<void> {
    // A page error reaches the host in a later task.
    await settle();
    expect(session.host.loggedErrors).toEqual([]);
    expect(session.host.lostEdits).toEqual([]);
    expect(session.commandsStillRunning()).toBe(0);
    expect(document.querySelector(".djs-drag-group, .djs-dragger")).toBeNull();
    expect(document.querySelector(".djs-dragging, .djs-drag-active")).toBeNull();
}

/** The live shape left `before`, the host holds where it is now, and the peer's change stays. */
async function expectCarriedMove(
    session: GestureSession,
    elementId: string,
    before: ShapePosition,
): Promise<void> {
    const shape = session.shape(elementId);
    expect({ x: shape.x, y: shape.y }).not.toEqual(before);
    await vi.waitFor(() => {
        expect(shapePositionIn(session.host.text, elementId)).toEqual({ x: shape.x, y: shape.y });
        expect(nameIn(session.host.text, "Task_CheckOrder")).toBe("Verify order");
    }, SYNC_WAIT);
}

function positionOf(session: GestureSession, elementId: string): ShapePosition {
    const { x, y } = session.shape(elementId);
    return { x, y };
}

/** The host's text, read with `readHost`, reaches `expected` and keeps the peer's change. */
async function expectInHost<T>(
    session: GestureSession,
    readHost: (text: string) => T,
    expected: T,
): Promise<void> {
    await vi.waitFor(() => {
        expect(readHost(session.host.text)).toEqual(expected);
        expect(nameIn(session.host.text, "Task_CheckOrder")).toBe("Verify order");
    }, SYNC_WAIT);
}

function annotationWidthIn(text: string): number | undefined {
    const width = /id="Note_Review_di"[\s\S]*?<(?:[\w-]+:)?Bounds[^>]*\swidth="([^"]+)"/.exec(
        text,
    )?.[1];
    return width === undefined ? undefined : Number(width);
}

/** A plain drag of another shape, then a label edit, each as a person makes it after the gesture. */
async function expectLaterEditsToReachTheHost(session: GestureSession): Promise<void> {
    await dragElement("EndEvent_OrderShipped", { dx: 0, dy: 60 });
    const endEvent = session.shape("EndEvent_OrderShipped");
    await vi.waitFor(
        () =>
            expect(shapePositionIn(session.host.text, "EndEvent_OrderShipped")).toEqual({
                x: endEvent.x,
                y: endEvent.y,
            }),
        SYNC_WAIT,
    );

    await typeIntoLabelEditor("Task_ShipOrder", "Dispatch order");
    await completeLabelEditing();
    await vi.waitFor(
        () => expect(nameIn(session.host.text, "Task_ShipOrder")).toBe("Dispatch order"),
        SYNC_WAIT,
    );
}

function countIn(text: string, tagStart: string): number {
    return text.split(tagStart).length - 1;
}

const readFlows = (text: string) => ({ flows: countIn(text, "<bpmn:sequenceFlow ") });
const readShipOrderMovedRight = (text: string) => ({
    shipOrderMovedRight: (shapePositionIn(text, "Task_ShipOrder")?.x ?? 0) > 400,
});
const readAppended = (text: string) => ({
    tasks: countIn(text, "<bpmn:task "),
    flows: countIn(text, "<bpmn:sequenceFlow "),
});

describe("a gesture with no peer writing", () => {
    let session: GestureSession | undefined;

    afterEach(() => {
        session?.close();
        session = undefined;
    });

    it.each([
        {
            gesture: "connection drawn from the context pad",
            run: connectShipOrderToCheckOrder,
            readHost: readFlows,
            expected: { flows: 4 },
        },
        {
            gesture: "space tool drag",
            run: makeSpaceWithTheSpaceTool,
            readHost: readShipOrderMovedRight,
            expected: { shipOrderMovedRight: true },
        },
        {
            gesture: "task appended by dragging from the context pad",
            run: appendTaskByDraggingFromTheContextPad,
            readHost: readAppended,
            expected: { tasks: 1, flows: 4 },
        },
    ])("hands a $gesture to the host", async ({ run, readHost, expected }) => {
        const opened = await GestureSession.openWithoutPeer();
        session = opened;

        await run(opened);

        await vi.waitFor(() => expect(readHost(opened.host.text)).toEqual(expected), SYNC_WAIT);
        await expectHealthyEditor(opened);
    });
});

describe("a gesture a live-sync peer's change interrupts", () => {
    let session: GestureSession | undefined;

    afterEach(() => {
        session?.close();
        session = undefined;
    });

    // The import ends the drag and the kernel starts it again on the re-imported shape.
    it("carries a drag across a peer's change into the host and keeps syncing later edits", async () => {
        session = await GestureSession.open();
        const before = positionOf(session, "Task_ShipOrder");

        await moveTask(session);

        await expectHealthyEditor(session);
        await expectCarriedMove(session, "Task_ShipOrder", before);
        await expectLaterEditsToReachTheHost(session);
    });

    it("carries a drag that leaves the canvas while a peer's change lands into the host", async () => {
        session = await GestureSession.open();
        const before = positionOf(session, "Task_ShipOrder");

        await moveTaskOutOfTheCanvasAndBack(session);

        await expectHealthyEditor(session);
        await expectCarriedMove(session, "Task_ShipOrder", before);
        await expectLaterEditsToReachTheHost(session);
    });

    it("carries a connection drawn across a peer's change into the host", async () => {
        session = await GestureSession.open();

        await connectShipOrderToCheckOrder(session);

        await expectHealthyEditor(session);
        await expectInHost(session, readFlows, { flows: 4 });
        await expectLaterEditsToReachTheHost(session);
    });

    it("carries a space tool drag across a peer's change into the host", async () => {
        session = await GestureSession.open();

        await makeSpaceWithTheSpaceTool(session);

        await expectHealthyEditor(session);
        await expectInHost(session, readShipOrderMovedRight, { shipOrderMovedRight: true });
        await expectLaterEditsToReachTheHost(session);
    });

    it("carries a task appended by dragging across a peer's change into the host", async () => {
        session = await GestureSession.open();

        await appendTaskByDraggingFromTheContextPad(session);

        await expectHealthyEditor(session);
        await expectInHost(session, readAppended, { tasks: 1, flows: 4 });
        await expectLaterEditsToReachTheHost(session);
    });

    it("places a task from the palette across a peer's change in the host", async () => {
        session = await GestureSession.open();

        await placeTaskFromThePalette(session);

        const drawnTasks = session.registry.filter((element) => element.type === "bpmn:Task");
        expect(drawnTasks).toHaveLength(1);
        await expectInHost(session, (text) => text.includes(`id="${drawnTasks[0].id}"`), true);
    });

    it("keeps syncing later edits after a task placed from the palette that crosses a peer's change", async () => {
        session = await GestureSession.open();

        await placeTaskFromThePalette(session);

        await expectHealthyEditor(session);
        await expectLaterEditsToReachTheHost(session);
    });

    it("keeps syncing later edits after a resize of an annotation that crosses a peer's change", async () => {
        session = await GestureSession.open(ANNOTATED_XML);

        await resizeAnnotation(session);

        await expectLaterEditsToReachTheHost(session);
    });

    it("carries a resize of an annotation across a peer's change into the host without a page error", async () => {
        session = await GestureSession.open(ANNOTATED_XML);

        await resizeAnnotation(session);

        await expectHealthyEditor(session);
        await expectInHost(session, (text) => (annotationWidthIn(text) ?? 0) > 100, true);
    });
});

// The import ends the held move and the kernel starts it again on the re-imported shape. On release,
// diagram-js runs elements.move only if the target under the pointer accepts the shape.
describe("a held move across a peer's re-import, decided by the drop target under the pointer", () => {
    let session: GestureSession | undefined;

    afterEach(() => {
        session?.close();
        session = undefined;
    });

    it.each([
        { target: "another shape, which refuses it", release: { dx: 130, dy: 0 } },
        { target: "nothing, outside the canvas", release: "outside the canvas" as const },
    ])("keeps syncing later edits after a held move released over $target", async ({ release }) => {
        session = await GestureSession.open();

        await holdMoveAcrossPeerChange(session, {
            grab: "Task_ShipOrder",
            nudge: NUDGE_SHIP_ORDER,
            release,
        });

        await expectHealthyEditor(session);
        await expectLaterEditsToReachTheHost(session);
    });

    it.each([
        { target: "empty canvas", move: { release: { dx: 20, dy: 150 } } },
        {
            target: "its own spot, where the canvas below takes it",
            move: { release: OVER_ITS_OWN_SPOT },
        },
        {
            target: "a sequence flow, which takes it as an insert",
            move: { release: { dx: 80, dy: 0 } },
        },
        {
            target: "its own spot when the press became a drag only after the import",
            move: { nudge: undefined, release: OVER_ITS_OWN_SPOT },
        },
    ])("carries a held move released over $target into the host", async ({ move }) => {
        session = await GestureSession.open();
        const before = positionOf(session, "Task_ShipOrder");

        await holdMoveAcrossPeerChange(session, {
            grab: "Task_ShipOrder",
            nudge: NUDGE_SHIP_ORDER,
            ...move,
        });

        await expectHealthyEditor(session);
        await expectCarriedMove(session, "Task_ShipOrder", before);
        await expectLaterEditsToReachTheHost(session);
    });

    it("carries a held nudge of an external label", async () => {
        session = await GestureSession.open();
        const labelBefore = session.shape("EndEvent_OrderShipped_label").x;

        await holdMoveAcrossPeerChange(session, {
            grab: "EndEvent_OrderShipped_label",
            nudge: { dx: 10, dy: 0 },
            release: { dx: 14, dy: 0 },
        });

        await expectHealthyEditor(session);
        expect(session.shape("EndEvent_OrderShipped_label").x).toBeGreaterThan(labelBefore);
        await expectLaterEditsToReachTheHost(session);
    });

    it.each([
        {
            what: "a task",
            grab: "Task_ShipOrder",
            removed: "Task_ShipOrder",
            lost: { elementId: "Task_ShipOrder", elementName: "Ship order" },
        },
        {
            what: "an external label",
            grab: "EndEvent_OrderShipped_label",
            removed: "EndEvent_OrderShipped",
            // A drag holds the label's registry id; the name is its element's.
            lost: { elementId: "EndEvent_OrderShipped_label", elementName: "Order shipped" },
        },
    ])(
        "ends a held move of $what whose element a peer removes and reports one loss that names it",
        async ({ grab, removed, lost }) => {
            session = await GestureSession.open(undefined, (text) => removeElement(text, removed));

            await holdMoveAcrossPeerChange(session, {
                grab,
                nudge: { dx: 10, dy: 0 },
                release: { dx: 14, dy: 0 },
            });

            await vi.waitFor(() => expect(session!.host.lostEdits).toHaveLength(1), SYNC_WAIT);
            await settle();
            expect(session.host.lostEdits).toEqual([
                { edit: "gesture", reason: "outsideChange", ...lost },
            ]);
            expect(session.host.loggedErrors).toEqual([]);
        },
    );

    it("reports no loss for a press without a move on a task a peer removes", async () => {
        session = await GestureSession.open(undefined, (text) =>
            removeElement(text, "Task_ShipOrder"),
        );

        await holdMoveAcrossPeerChange(session, {
            grab: "Task_ShipOrder",
            release: { dx: 0, dy: 0 },
        });

        expect(
            session.webview.surface.get<ElementRegistry>("elementRegistry").get("Task_ShipOrder"),
        ).toBeUndefined();
        await untilSyncsSettle(session.webview);
        await expectHealthyEditor(session);
    });
});
