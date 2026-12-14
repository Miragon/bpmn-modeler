import type { SyncDocumentCommand } from "@miragon/bpmn-modeler-shared";
import type CommandStack from "diagram-js/lib/command/CommandStack";
import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";

import { READ_ONLY_BANNER_DELAY_MS } from "@miragon/bpmn-modeler-editor-chrome";
import { EDITING_LOCK_SERVICE, type EditingLockService } from "@miragon/bpmn-modeler-types";

import {
    centerOfBox,
    completeLabelEditing,
    dragElement,
    labelEditorIsOpen,
    labelText,
    movePointerInSteps,
    pointer,
    requireElement,
    selectElement,
    typeIntoLabelEditor,
    typeIntoPropertiesField,
} from "../testing/editorGestures";
import { renameElement, shapePositionIn } from "../testing/peerEdits";
import { pause, SYNC_QUIET_MS, SYNC_WAIT } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * A peer leaves a broken intermediate text in the document, as each keystroke
 * in designIQ's writable BPMN source view does.
 */

const REJECTION_WAIT = { timeout: 2000, interval: 20 };
const BANNER_WAIT = { timeout: READ_ONLY_BANNER_DELAY_MS + 1500, interval: 20 };

const ORIGINAL_SHAPES = [
    "EndEvent_OrderShipped",
    "StartEvent_OrderReceived",
    "Task_CheckOrder",
    "Task_ShipOrder",
];

interface BrokenText {
    readonly label: string;
    readonly name: string;
    readonly breakText: (validText: string) => string;
}

const CUT_INSIDE_A_TAG: BrokenText = {
    label: "a",
    name: "a text cut off inside a tag",
    breakText: (valid) => {
        const tagStart = valid.indexOf("<bpmn:serviceTask");
        return valid.slice(0, tagStart + '<bpmn:serviceTask id="Task_Sh'.length);
    },
};

const WITHOUT_DIAGRAM: BrokenText = {
    label: "b",
    name: "a well-formed text without a BPMNDiagram",
    breakText: (valid) => valid.replace(/\s*<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>/, ""),
};

const WITHOUT_PROCESS: BrokenText = {
    label: "c",
    name: "a diagram whose plane references no process or collaboration",
    breakText: (valid) => valid.replace(/\s*<bpmn:process[\s\S]*<\/bpmn:process>/, ""),
};

const WITH_CONFLICT_MARKERS: BrokenText = {
    label: "e",
    name: "a text with git conflict markers inside the XML",
    breakText: (valid) => {
        const lines = valid.split("\n");
        const at = lines.findIndex((line) => line.includes('<bpmn:userTask id="Task_CheckOrder"'));
        const ours = lines[at];
        const theirs = ours.replace('name="Check order"', 'name="Verify order"');
        lines.splice(at, 1, "<<<<<<< HEAD", ours, "=======", theirs, ">>>>>>> peer");
        return lines.join("\n");
    },
};

// The engine is read from the start tag, so the page cannot tell this text's engine.
const CUT_INSIDE_DEFINITIONS_START_TAG: BrokenText = {
    label: "f",
    name: "a text cut inside the definitions start tag",
    breakText: (valid) => valid.slice(0, valid.indexOf("modeler:executionPlatform") - 1),
};

function drawnShapeIds(webview: WebviewUnderTest): string[] {
    return webview.surface
        .get<ElementRegistry>("elementRegistry")
        .filter(
            (element) => !!element.parent && element.type !== "label" && !("waypoints" in element),
        )
        .map((element) => element.id)
        .sort();
}

function canUndo(webview: WebviewUnderTest): boolean {
    return webview.surface.get<CommandStack>("commandStack").canUndo();
}

function syncsPostedSince(webview: WebviewUnderTest, from: number): SyncDocumentCommand[] {
    return webview.host.receivedCommands
        .slice(from)
        .filter(
            (command): command is SyncDocumentCommand => command.type === "SyncDocumentCommand",
        );
}

/** The user moved a task and the host accepted the sync: the editor has undo history. */
async function makeOneSyncedEdit(webview: WebviewUnderTest): Promise<string> {
    await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
    await vi.waitFor(() => expect(webview.host.syncs).toHaveLength(1), SYNC_WAIT);
    expect(webview.host.syncs[0].outcome).toBe("accepted");
    expect(canUndo(webview)).toBe(true);
    return webview.host.text;
}

/** Waits for the log line the webview posts once the import of a pushed text failed. */
async function waitForRejection(webview: WebviewUnderTest): Promise<void> {
    await vi.waitFor(
        () =>
            expect(
                webview.host.loggedErrors.some((message) =>
                    message.startsWith("Error receiving message: BpmnFileQuery"),
                ),
            ).toBe(true),
        REJECTION_WAIT,
    );
}

function labelEditorText(): string | undefined {
    return (
        document.querySelector<HTMLElement>(".djs-direct-editing-content")?.textContent ?? undefined
    );
}

function banner(): HTMLElement | null {
    return document.querySelector<HTMLElement>("#js-canvas .read-only-banner[role='alert']");
}

function isLocked(webview: WebviewUnderTest): boolean {
    return webview.surface.get<EditingLockService>(EDITING_LOCK_SERVICE).isLocked();
}

/** Records the import, clear and change events of the canvas from now on. */
function recordCanvasEvents(webview: WebviewUnderTest): string[] {
    const events: string[] = [];
    const eventBus = webview.surface.get<{ on(event: string, listener: () => void): void }>(
        "eventBus",
    );
    for (const event of [
        "import.parse.start",
        "import.done",
        "diagram.clear",
        "commandStack.changed",
        "canvas.viewbox.changed",
    ]) {
        eventBus.on(event, () => events.push(event));
    }
    return events;
}

async function canvasTrace(webview: WebviewUnderTest) {
    const canvas = webview.surface.get<Canvas>("canvas");
    const { x, y, width, height, scale } = canvas.viewbox();
    return {
        rootId: canvas.getRootElement().id,
        viewbox: { x, y, width, height, scale },
        exported: await webview.surface
            .get<{ saveXML(options: object): Promise<{ xml?: string }> }>("bpmnjs")
            .saveXML({ format: true }),
    };
}

/** A typed label is still open, unchanged: the rejection did not touch it. */
function expectLabelEditorKept(): void {
    expect(labelEditorIsOpen()).toBe(true);
    expect(labelEditorText()).toBe("Review order");
}

describe("a peer's broken intermediate text in the host document", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        webview?.dispose();
        webview = undefined;
    });

    describe.each([CUT_INSIDE_A_TAG, WITH_CONFLICT_MARKERS])("$name ($label)", (variant) => {
        it("keeps the diagram and the undo history when the parser rejects the text", async () => {
            webview = await WebviewUnderTest.boot(bootstrap);
            const validText = await makeOneSyncedEdit(webview);

            webview.host.peerWrite(variant.breakText(validText));
            await waitForRejection(webview);

            expect(drawnShapeIds(webview)).toEqual(ORIGINAL_SHAPES);
            expect(canUndo(webview)).toBe(true);
        });

        it("writes nothing back after a rejected text and keeps the open label editor", async () => {
            webview = await WebviewUnderTest.boot(bootstrap);
            const validText = await makeOneSyncedEdit(webview);
            await typeIntoLabelEditor("Task_CheckOrder", "Review order");
            const brokenText = variant.breakText(validText);
            const commandsBefore = webview.host.receivedCommands.length;

            webview.host.peerWrite(brokenText);
            await waitForRejection(webview);
            await pause(SYNC_QUIET_MS);

            expect(syncsPostedSince(webview, commandsBefore)).toEqual([]);
            expect(webview.host.text).toBe(brokenText);
            expect(webview.host.lostEdits).toEqual([]);
            expectLabelEditorKept();
        });
    });

    describe.each([WITHOUT_DIAGRAM, WITHOUT_PROCESS])("$name ($label)", (variant) => {
        it("keeps the diagram and the undo history when a text without a diagram arrives", async () => {
            webview = await WebviewUnderTest.boot(bootstrap);
            const validText = await makeOneSyncedEdit(webview);

            webview.host.peerWrite(variant.breakText(validText));
            await waitForRejection(webview);

            expect(drawnShapeIds(webview)).toEqual(ORIGINAL_SHAPES);
            expect(canUndo(webview)).toBe(true);
        });

        it("writes nothing back after a rejected text and keeps the open label editor", async () => {
            webview = await WebviewUnderTest.boot(bootstrap);
            const validText = await makeOneSyncedEdit(webview);
            await typeIntoLabelEditor("Task_CheckOrder", "Review order");
            const brokenText = variant.breakText(validText);
            const commandsBefore = webview.host.receivedCommands.length;

            webview.host.peerWrite(brokenText);
            await waitForRejection(webview);
            await pause(SYNC_QUIET_MS);

            expect(syncsPostedSince(webview, commandsBefore)).toEqual([]);
            expect(webview.host.text).toBe(brokenText);
            expect(
                webview.host.loggedWarnings.filter((line) => line.startsWith("Dropped")),
            ).toEqual([]);
            expect(webview.host.lostEdits).toEqual([]);
            expectLabelEditorKept();
        });

        it("ends a held move and says the re-import failed", async () => {
            webview = await WebviewUnderTest.boot(bootstrap);
            const validText = await makeOneSyncedEdit(webview);
            const start = centerOfBox(
                requireElement('#js-canvas .djs-element[data-element-id="Task_CheckOrder"]'),
            );
            const halfway = { x: start.x, y: start.y + 60 };
            const commandsBefore = webview.host.receivedCommands.length;

            await pointer.press(start);
            await movePointerInSteps(start, halfway, 3);
            webview.host.peerWrite(variant.breakText(validText));
            await waitForRejection(webview);
            await movePointerInSteps(halfway, { x: start.x, y: start.y + 120 }, 3);
            await pointer.release({ x: start.x, y: start.y + 120 });
            await pause(SYNC_QUIET_MS);

            expect(
                webview.host.loggedWarnings.filter((line) => line.startsWith("Ended your")),
            ).toEqual(["Ended your move of Task_CheckOrder: the re-import failed"]);
            expect(webview.host.lostEdits).toEqual([
                {
                    edit: "gesture",
                    reason: "importFailed",
                    elementId: "Task_CheckOrder",
                    elementName: "Check order",
                },
            ]);
            expect(syncsPostedSince(webview, commandsBefore)).toEqual([]);
        });

        it("reports the name waiting in the panel as lost to the failed re-import, and no refused edit", async () => {
            webview = await WebviewUnderTest.boot(bootstrap);
            const validText = webview.host.text;
            await selectElement("Task_ShipOrder");
            await typeIntoPropertiesField("name", "Dispatch order");
            const commandsBefore = webview.host.receivedCommands.length;

            webview.host.peerWrite(variant.breakText(validText));
            await waitForRejection(webview);
            await pause(SYNC_QUIET_MS);

            expect(webview.host.lostEdits).toEqual([
                {
                    edit: "panelInput",
                    reason: "importFailed",
                    elementId: "Task_ShipOrder",
                    elementName: "Ship order",
                    text: "Dispatch order",
                },
            ]);
            expect(syncsPostedSince(webview, commandsBefore)).toEqual([]);
        });
    });

    describe.each([CUT_INSIDE_A_TAG, WITHOUT_DIAGRAM])("$name ($label)", (variant) => {
        it("draws the next valid text and syncs an edit made after it", async () => {
            webview = await WebviewUnderTest.boot(bootstrap);
            const validText = await makeOneSyncedEdit(webview);
            webview.host.peerWrite(variant.breakText(validText));
            await waitForRejection(webview);
            const registry = webview.surface.get<ElementRegistry>("elementRegistry");
            const shipOrderBeforeImport = registry.get("Task_ShipOrder");

            webview.host.peerWrite(validText);
            // An import draws new shape objects; a kept diagram may already match the text.
            await vi.waitFor(() => {
                expect(registry.get("Task_ShipOrder")).not.toBe(shipOrderBeforeImport);
                expect(drawnShapeIds(webview!)).toEqual(ORIGINAL_SHAPES);
                expect((registry.get("Task_ShipOrder") as Shape).y).toBe(
                    shapePositionIn(validText, "Task_ShipOrder")?.y,
                );
            }, SYNC_WAIT);
            webview.host.peerWrite(renameElement(validText, "Task_CheckOrder", "Verify order"));
            await vi.waitFor(
                () => expect(labelText("Task_CheckOrder")).toBe("Verify order"),
                SYNC_WAIT,
            );

            const syncsBefore = webview.host.syncs.length;
            await dragElement("Task_CheckOrder", { dx: 0, dy: -80 });
            await vi.waitFor(
                () => expect(webview?.host.syncs).toHaveLength(syncsBefore + 1),
                SYNC_WAIT,
            );
            expect(webview.host.syncs[syncsBefore]).toMatchObject({
                outcome: "accepted",
                documentRevision: webview.host.revision,
            });
        });
    });
    describe(`${CUT_INSIDE_DEFINITIONS_START_TAG.name} (${CUT_INSIDE_DEFINITIONS_START_TAG.label})`, () => {
        it("keeps the diagram and the undo history and does not reload the page", async () => {
            webview = await WebviewUnderTest.boot(bootstrap);
            const validText = await makeOneSyncedEdit(webview);

            webview.host.peerWrite(CUT_INSIDE_DEFINITIONS_START_TAG.breakText(validText));
            await waitForRejection(webview);
            await vi.waitFor(() => expect(banner()).not.toBeNull(), BANNER_WAIT);

            expect(webview.reloadCount).toBe(0);
            expect(drawnShapeIds(webview)).toEqual(ORIGINAL_SHAPES);
            expect(canUndo(webview)).toBe(true);
            expect(isLocked(webview)).toBe(true);
        });
    });

    describe.each([
        CUT_INSIDE_A_TAG,
        WITH_CONFLICT_MARKERS,
        WITHOUT_DIAGRAM,
        WITHOUT_PROCESS,
        CUT_INSIDE_DEFINITIONS_START_TAG,
    ])("$name ($label)", (variant) => {
        it("leaves no trace: no import or change event, the same root, viewbox and export", async () => {
            webview = await WebviewUnderTest.boot(bootstrap);
            const validText = await makeOneSyncedEdit(webview);
            const before = await canvasTrace(webview);
            const events = recordCanvasEvents(webview);

            webview.host.peerWrite(variant.breakText(validText));
            await waitForRejection(webview);

            expect(events).toEqual([]);
            expect(await canvasTrace(webview)).toEqual(before);
        });
    });

    describe.each([CUT_INSIDE_A_TAG, WITHOUT_DIAGRAM])("$name ($label)", (variant) => {
        it("reopens the kept label editor with its text at the next readable text, and syncs its commit at the new revision", async () => {
            webview = await WebviewUnderTest.boot(bootstrap);
            const validText = await makeOneSyncedEdit(webview);
            await typeIntoLabelEditor("Task_CheckOrder", "Review order");
            webview.host.peerWrite(variant.breakText(validText));
            await waitForRejection(webview);
            const registry = webview.surface.get<ElementRegistry>("elementRegistry");
            const checkOrderBeforeImport = registry.get("Task_CheckOrder");

            webview.host.peerWrite(renameElement(validText, "Task_ShipOrder", "Ship it"));
            await vi.waitFor(() => {
                expect(registry.get("Task_CheckOrder")).not.toBe(checkOrderBeforeImport);
                expect(isLocked(webview!)).toBe(false);
            }, SYNC_WAIT);
            expectLabelEditorKept();
            const syncsBefore = webview.host.syncs.length;
            await completeLabelEditing();

            await vi.waitFor(
                () => expect(webview?.host.syncs).toHaveLength(syncsBefore + 1),
                SYNC_WAIT,
            );
            expect(webview.host.syncs[syncsBefore]).toMatchObject({
                outcome: "accepted",
                documentRevision: webview.host.revision,
            });
            expect(labelText("Task_CheckOrder")).toBe("Review order");
            expect(labelText("Task_ShipOrder")).toBe("Ship it");
            expect(webview.host.lostEdits).toEqual([]);
        });

        it("refuses the label committed while read-only and reports its text", async () => {
            webview = await WebviewUnderTest.boot(bootstrap);
            const validText = await makeOneSyncedEdit(webview);
            await typeIntoLabelEditor("Task_CheckOrder", "Review order");
            const brokenText = variant.breakText(validText);
            const commandsBefore = webview.host.receivedCommands.length;
            webview.host.peerWrite(brokenText);
            await waitForRejection(webview);

            await completeLabelEditing();
            await pause(SYNC_QUIET_MS);

            expect(labelEditorIsOpen()).toBe(false);
            expect(labelText("Task_CheckOrder")).toBe("Check order");
            expect(syncsPostedSince(webview, commandsBefore)).toEqual([]);
            expect(webview.host.lostEdits).toEqual([
                {
                    edit: "refusedEdit",
                    reason: "documentUnreadable",
                    elementId: "Task_CheckOrder",
                    elementName: "Check order",
                    text: "Review order",
                },
            ]);
        });
    });
});
