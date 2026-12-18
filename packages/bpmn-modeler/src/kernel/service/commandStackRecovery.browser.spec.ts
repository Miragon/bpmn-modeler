import type CommandStack from "diagram-js/lib/command/CommandStack";
import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createModeler } from "../../composition/createModeler";
import type { BpmnModelerHandle, CreateModelerOptions } from "../../modeler/port/publicApi";
import type { LostEditReport } from "../domain/lostEdit";
import type { SurfaceLossOptions } from "../port/surfaceLossOptions";
import { TASK_GATEWAY_SCRIPT_XML } from "../../__fixtures__/bpmnXml";
import { mountWithPanel, removeMounts, settleObserver } from "../../testing/surfaceMount";
import { redrawDiagram } from "./diagramReloads";

interface Point {
    readonly x: number;
    readonly y: number;
}

interface Modeling {
    moveShape(shape: Shape, delta: Point): void;
    updateLabel(element: Shape, text: string): void;
}

const RENAMED_XML = TASK_GATEWAY_SCRIPT_XML.replace('name="A"', 'name="Renamed by a peer"');

/** Moves Task_1 down by 40, then fails in the phase it is told to fail in. */
class FailingMoveHandler {
    static $inject = ["modeling"];

    static failIn: "postExecute" | "execute" | "revert" | "redo" | undefined;

    private executions = 0;

    constructor(private readonly modeling: Modeling) {}

    preExecute(context: { shape: Shape }): void {
        this.modeling.moveShape(context.shape, { x: 0, y: 40 });
    }

    execute(): Shape[] {
        this.executions++;
        const phase = FailingMoveHandler.failIn;
        if (phase === "execute" || (phase === "redo" && this.executions > 1)) {
            throw new Error(`failed in ${phase}`);
        }
        return [];
    }

    postExecute(): void {
        if (FailingMoveHandler.failIn === "postExecute") {
            throw new Error("failed in postExecute");
        }
    }

    revert(): Shape[] {
        if (FailingMoveHandler.failIn === "revert") {
            throw new Error("failed in revert");
        }
        return [];
    }
}

class Session {
    readonly warnings: string[] = [];

    readonly lost: LostEditReport[] = [];

    modeler!: BpmnModelerHandle;

    changes = 0;

    async open({ lostEditSink = false } = {}): Promise<this> {
        const { container, panel } = mountWithPanel();
        const options: CreateModelerOptions & SurfaceLossOptions = {
            engine: "c7",
            propertiesPanel: { parent: panel },
            linting: false,
            onWarning: (message) => this.warnings.push(message),
            onEditLost: lostEditSink ? (report) => this.lost.push(report) : undefined,
        };
        this.modeler = await createModeler(container, options);
        await this.modeler.loadDiagram(TASK_GATEWAY_SCRIPT_XML);
        this.service<CommandStack>("commandStack").registerHandler(
            "test.failingMove",
            FailingMoveHandler,
        );
        this.modeler.onCommandStackChanged(() => this.changes++);
        return this;
    }

    service<S>(name: string): S {
        return this.modeler.getService<S>(name);
    }

    element(id: string): Shape {
        return this.service<ElementRegistry>("elementRegistry").get(id) as Shape;
    }

    runFailingMove(): void {
        this.service<CommandStack>("commandStack").execute("test.failingMove", {
            shape: this.element("Task_1"),
        });
    }

    /** The y a shape is drawn at, from the transform diagram-js redraws on `elements.changed`. */
    drawnY(id: string): number {
        const graphics = this.service<Canvas>("canvas").getGraphics(this.element(id));
        const transform = (graphics as SVGGraphicsElement).transform.baseVal.consolidate();
        return transform?.matrix.f ?? 0;
    }

    /** An ordinary edit after the failure: it is redrawn and reaches the command stack's listeners. */
    async expectLaterEditSyncs(): Promise<void> {
        const changesBefore = this.changes;
        const before = this.element("ScriptTask_1").y;
        this.service<Modeling>("modeling").moveShape(this.element("ScriptTask_1"), {
            x: 0,
            y: 100,
        });
        expect(this.changes).toBe(changesBefore + 1);
        expect(this.drawnY("ScriptTask_1")).toBe(before + 100);
        const xml = await this.modeler.exportDiagram();
        expect(xml).toMatch(
            new RegExp(`bpmnElement="ScriptTask_1">\\s*<dc:Bounds x="360" y="${before + 100}"`),
        );
    }
}

describe("a command that throws while it runs", () => {
    let session: Session;

    beforeEach(async () => {
        session = await new Session().open();
        FailingMoveHandler.failIn = undefined;
    });

    afterEach(async () => {
        await settleObserver();
        session.modeler.destroy();
        removeMounts();
    });

    it("lets a later edit sync and says the command was stopped", async () => {
        FailingMoveHandler.failIn = "postExecute";

        expect(() => session.runFailingMove()).toThrow("failed in postExecute");

        expect(session.warnings).toEqual([
            'Stopped the "test.failingMove" command after it failed: failed in postExecute. What it changed before the failure stays in the diagram and is saved with the next edit',
        ]);
        await session.expectLaterEditSyncs();
    });

    it("keeps what the command changed before it failed and reports no change for it", async () => {
        FailingMoveHandler.failIn = "execute";
        const yBefore = session.element("Task_1").y;

        expect(() => session.runFailingMove()).toThrow("failed in execute");

        expect(session.changes).toBe(0);
        expect(session.element("Task_1").y).toBe(yBefore + 40);
        await session.expectLaterEditSyncs();
    });

    it("lets a later edit sync after an undo that throws", async () => {
        FailingMoveHandler.failIn = "revert";
        session.runFailingMove();

        expect(() => session.service<CommandStack>("commandStack").undo()).toThrow(
            "failed in revert",
        );

        expect(session.warnings).toEqual([
            'Stopped the undo of "test.failingMove" after it failed: failed in revert. What it changed before the failure stays in the diagram and is saved with the next edit',
        ]);
        await session.expectLaterEditSyncs();
    });

    it("lets a later edit sync after a redo that throws", async () => {
        FailingMoveHandler.failIn = "redo";
        const commandStack = session.service<CommandStack>("commandStack");
        session.runFailingMove();
        commandStack.undo();

        expect(() => commandStack.redo()).toThrow("failed in redo");

        expect(session.warnings).toEqual([
            'Stopped the redo of "test.failingMove" after it failed: failed in redo. What it changed before the failure stays in the diagram and is saved with the next edit',
        ]);
        await session.expectLaterEditSyncs();
    });

    it("lets a later edit sync after a move of a shape a re-import removed", async () => {
        const removed = session.element("Task_1");
        await redrawDiagram(session.modeler, RENAMED_XML);

        expect(() =>
            session.service<Modeling>("modeling").moveShape(removed, { x: 0, y: 40 }),
        ).toThrow();

        expect(session.warnings).toHaveLength(1);
        expect(session.warnings[0]).toMatch(/^Stopped the "shape\.move" command after it failed: /);
        await session.expectLaterEditSyncs();
    });

    it("hands a stopped command to the in-repo lost-edit sink with the element it ran on", async () => {
        session.modeler.destroy();
        removeMounts();
        session = await new Session().open({ lostEditSink: true });
        FailingMoveHandler.failIn = "postExecute";

        expect(() => session.runFailingMove()).toThrow("failed in postExecute");

        expect({ lost: session.lost, warnings: session.warnings }).toEqual({
            lost: [
                {
                    warning:
                        'Stopped the "test.failingMove" command after it failed: failed in postExecute. What it changed before the failure stays in the diagram and is saved with the next edit',
                    edit: "command",
                    reason: "commandFailed",
                    elementId: "Task_1",
                    elementName: "A",
                },
            ],
            warnings: [],
        });
    });

    it("says nothing when the command finished before a listener threw", async () => {
        const eventBus = session.service<EventBus>("eventBus");
        const throwOnce = (): void => {
            eventBus.off("commandStack.changed", throwOnce);
            throw new Error("listener failed");
        };
        eventBus.on("commandStack.changed", throwOnce);

        expect(() =>
            session
                .service<Modeling>("modeling")
                .moveShape(session.element("Task_1"), { x: 0, y: 10 }),
        ).toThrow("listener failed");

        expect(session.warnings).toEqual([]);
        await session.expectLaterEditSyncs();
    });
});
