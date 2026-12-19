import "../../styles/default.css";
import "../../styles/themes.css";

import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { createModeler } from "../../composition/createModeler";
import type { BpmnModelerHandle, CreateModelerOptions } from "../../modeler/port/publicApi";
import type { LostEditReport } from "../domain/lostEdit";
import type { SurfaceLossOptions } from "../port/surfaceLossOptions";
import { TASK_GATEWAY_SCRIPT_XML } from "../../__fixtures__/bpmnXml";
import { mountWithPanel, removeMounts, settleObserver } from "../../testing/surfaceMount";

const SCRIPT_TASK_NAMED_XML = TASK_GATEWAY_SCRIPT_XML.replace(
    '<bpmn:scriptTask id="ScriptTask_1"',
    '<bpmn:scriptTask id="ScriptTask_1" name="Peer named"',
);
const END_EVENT_NAMED_XML = TASK_GATEWAY_SCRIPT_XML.replace(
    '<bpmn:endEvent id="EndEvent_1">',
    '<bpmn:endEvent id="EndEvent_1" name="Done">',
);
const TASK_RENAMED_XML = TASK_GATEWAY_SCRIPT_XML.replace('name="A"', 'name="Peer renamed"');
const WITHOUT_TASK_XML = TASK_GATEWAY_SCRIPT_XML.replace(
    /\s*<bpmn:task id="Task_1"[\s\S]*?<\/bpmn:task>/,
    "",
)
    .replace(/\s*<bpmn:incoming>Flow_1<\/bpmn:incoming>/, "")
    .replace(/\s*<bpmn:sequenceFlow id="Flow_1"[^>]*\/>/, "")
    .replace(/\s*<bpmndi:BPMNShape id="Task_1_di"[\s\S]*?<\/bpmndi:BPMNShape>/, "")
    .replace(/\s*<bpmndi:BPMNEdge id="Flow_1_di"[\s\S]*?<\/bpmndi:BPMNEdge>/, "");

interface CommandStack {
    canUndo(): boolean;
    undo(): void;
}

function editorContent(): HTMLElement | null {
    return document.querySelector<HTMLElement>(".djs-direct-editing-content");
}

function caret(content: HTMLElement): { start: number; end: number } | undefined {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return undefined;
    const range = selection.getRangeAt(0);
    if (!content.contains(range.startContainer)) return undefined;
    const offsetOf = (node: Node, offset: number) => {
        const prefix = document.createRange();
        prefix.selectNodeContents(content);
        prefix.setEnd(node, offset);
        return prefix.toString().length;
    };
    return {
        start: offsetOf(range.startContainer, range.startOffset),
        end: offsetOf(range.endContainer, range.endOffset),
    };
}

class Session {
    readonly warnings: string[] = [];

    readonly errors: unknown[] = [];

    readonly commandStackChanges: string[] = [];

    modeler!: BpmnModelerHandle;

    async open(): Promise<this> {
        const { container, panel } = mountWithPanel(500, 400);
        this.modeler = await createModeler(container, {
            engine: "c7",
            propertiesPanel: { parent: panel },
            linting: false,
            onWarning: (message) => this.warnings.push(message),
            onError: (error) => this.errors.push(error),
        });
        await this.modeler.loadDiagram(TASK_GATEWAY_SCRIPT_XML);
        await settleObserver();
        this.service<EventBus>("eventBus").on("commandStack.changed", () => {
            this.commandStackChanges.push("changed");
        });
        return this;
    }

    service<S>(name: string): S {
        return this.modeler.getService<S>(name);
    }

    element(id: string): Shape | undefined {
        return this.service<ElementRegistry>("elementRegistry").get(id) as Shape | undefined;
    }

    /** Opens the editor on `shapeId` as a double click does, and types over its label. */
    async typeLabel(text: string, caretAt?: number, shapeId = "Task_1"): Promise<HTMLElement> {
        const directEditing = this.service<{ activate(element: Shape): boolean }>("directEditing");
        directEditing.activate(this.element(shapeId)!);
        const content = editorContent()!;
        content.focus();
        await userEvent.fill(content, text);
        if (caretAt !== undefined) {
            const range = document.createRange();
            range.setStart(content.firstChild!, caretAt);
            range.collapse(true);
            window.getSelection()!.removeAllRanges();
            window.getSelection()!.addRange(range);
        }
        this.commandStackChanges.splice(0);
        return content;
    }

    taskName(): string | undefined {
        return this.element("Task_1")?.businessObject.name;
    }

    commandStack(): CommandStack {
        return this.service<CommandStack>("commandStack");
    }
}

let session: Session | undefined;

async function openSession(): Promise<Session> {
    session = await new Session().open();
    return session;
}

afterEach(() => {
    session?.modeler.destroy();
    session = undefined;
    removeMounts();
});

describe("an open label editor across reloadDiagram", () => {
    it("reopens on the same element with the raw typed text and caret, and commits nothing", async () => {
        const open = await openSession();
        await open.typeLabel("Approve order ", 3);

        await open.modeler.reloadDiagram(SCRIPT_TASK_NAMED_XML);

        const content = editorContent();
        expect({
            // Chromium keeps a trailing space typed into a contenteditable as U+00A0.
            editorText: content?.innerText.replaceAll("\u00a0", " "),
            caret: content ? caret(content) : undefined,
            focused: document.activeElement === content,
            taskName: open.taskName(),
            peerName: open.element("ScriptTask_1")?.businessObject.name,
            commandStackChanges: open.commandStackChanges,
            canUndo: open.commandStack().canUndo(),
            warnings: open.warnings,
            errors: open.errors,
        }).toEqual({
            editorText: "Approve order ",
            caret: { start: 3, end: 3 },
            focused: true,
            taskName: "A",
            peerName: "Peer named",
            commandStackChanges: [],
            canUndo: false,
            warnings: [],
            errors: [],
        });
    });

    it("commits the reopened editor as one normal edit", async () => {
        const open = await openSession();
        await open.typeLabel("Approve order");
        await open.modeler.reloadDiagram(SCRIPT_TASK_NAMED_XML);

        await userEvent.keyboard("{Enter}");

        expect(open.taskName()).toBe("Approve order");
        expect(open.commandStackChanges).toEqual(["changed"]);
        open.commandStack().undo();
        expect(open.taskName()).toBe("A");
        expect(open.commandStack().canUndo()).toBe(false);
    });

    it("reopens after the view restore, so the restored selection does not complete it", async () => {
        const open = await openSession();
        open.modeler.selection.selectElementsByIds(["Task_1"]);
        await open.typeLabel("Approve order");

        await open.modeler.reloadDiagram(SCRIPT_TASK_NAMED_XML);

        expect(open.modeler.selection.getSelectedElementIds()).toEqual(["Task_1"]);
        expect(editorContent()?.innerText).toBe("Approve order");
        expect(open.taskName()).toBe("A");
    });

    it("keeps the peer's name when the peer renamed the edited element, and reports the typed text", async () => {
        const open = await openSession();
        open.modeler.selection.selectElementsByIds(["Task_1"]);
        await open.typeLabel("Approve order");

        await open.modeler.reloadDiagram(TASK_RENAMED_XML);

        expect({
            editorOpen: editorContent() !== null,
            taskName: open.taskName(),
            commandStackChanges: open.commandStackChanges,
            warnings: open.warnings,
        }).toEqual({
            editorOpen: false,
            taskName: "Peer renamed",
            commandStackChanges: [],
            warnings: [
                'Dropped "Approve order" typed into the label of Task_1: the re-imported diagram changed that label',
            ],
        });
        open.service<{ focus(): void }>("canvas").focus();
        await userEvent.keyboard("{Backspace}");
        expect(open.element("Task_1")).toBeDefined();
        expect(open.modeler.selection.getSelectedElementIds()).toEqual([]);
    });

    it("closes the editor and commits nothing when the edited element is gone", async () => {
        const open = await openSession();
        await open.typeLabel("Approve order");

        await open.modeler.reloadDiagram(WITHOUT_TASK_XML);

        expect({
            editorOpen: editorContent() !== null,
            taskExists: open.element("Task_1") !== undefined,
            commandStackChanges: open.commandStackChanges,
            warnings: open.warnings,
        }).toEqual({
            editorOpen: false,
            taskExists: false,
            commandStackChanges: [],
            warnings: [
                'Dropped "Approve order" typed into the label of Task_1: the re-imported diagram no longer has Task_1',
            ],
        });
    });
});

describe("a label editor's lost text with the in-repo lost-edit sink", () => {
    it("hands the dropped label to the sink with the name the element had before the peer renamed it", async () => {
        const warnings: string[] = [];
        const lost: LostEditReport[] = [];
        const { container, panel } = mountWithPanel(500, 400);
        const options: CreateModelerOptions & SurfaceLossOptions = {
            engine: "c7",
            propertiesPanel: { parent: panel },
            linting: false,
            onWarning: (message) => warnings.push(message),
            onEditLost: (report) => lost.push(report),
        };
        const modeler = await createModeler(container, options);
        try {
            await modeler.loadDiagram(TASK_GATEWAY_SCRIPT_XML);
            await settleObserver();
            const directEditing = modeler.getService<{ activate(element: Shape): boolean }>(
                "directEditing",
            );
            directEditing.activate(
                modeler.getService<ElementRegistry>("elementRegistry").get("Task_1") as Shape,
            );
            const content = editorContent()!;
            content.focus();
            await userEvent.fill(content, "Approve order");

            await modeler.reloadDiagram(TASK_RENAMED_XML);

            expect({ lost, warnings }).toEqual({
                lost: [
                    {
                        warning:
                            'Dropped "Approve order" typed into the label of Task_1: the re-imported diagram changed that label',
                        edit: "labelEdit",
                        reason: "outsideChange",
                        elementId: "Task_1",
                        elementName: "A",
                        text: "Approve order",
                    },
                ],
                warnings: [],
            });
        } finally {
            modeler.destroy();
        }
    });
});

describe("an open external label editor across reloadDiagram", () => {
    it.each([
        {
            typed: "Finished",
            warnings: [
                'Dropped "Finished" typed into the label of EndEvent_1: the re-imported diagram changed that label',
            ],
        },
        { typed: "", warnings: [] },
    ])(
        "drops $typed typed into the label of an element whose name the peer cleared, as a changed label",
        async ({ typed, warnings }) => {
            const open = await openSession();
            await open.modeler.reloadDiagram(END_EVENT_NAMED_XML);
            await open.typeLabel(typed, undefined, "EndEvent_1_label");

            await open.modeler.reloadDiagram(TASK_GATEWAY_SCRIPT_XML);

            expect({
                editorOpen: editorContent() !== null,
                endEventExists: open.element("EndEvent_1") !== undefined,
                endEventName: open.element("EndEvent_1")?.businessObject.name,
                commandStackChanges: open.commandStackChanges,
                warnings: open.warnings,
            }).toEqual({
                editorOpen: false,
                endEventExists: true,
                endEventName: undefined,
                commandStackChanges: [],
                warnings,
            });
        },
    );
});

describe("an open label editor across a document replace", () => {
    it.each([
        {
            entry: "loadDiagram",
            replace: (modeler: BpmnModelerHandle) => modeler.loadDiagram(SCRIPT_TASK_NAMED_XML),
        },
        { entry: "newDiagram", replace: (modeler: BpmnModelerHandle) => modeler.newDiagram() },
    ])("closes it on $entry without committing or a warning", async ({ replace }) => {
        const open = await openSession();
        await open.typeLabel("Approve order");

        await replace(open.modeler);

        expect({
            editorOpen: editorContent() !== null,
            commandStackChanges: open.commandStackChanges,
            warnings: open.warnings,
        }).toEqual({ editorOpen: false, commandStackChanges: [], warnings: [] });
    });
});
