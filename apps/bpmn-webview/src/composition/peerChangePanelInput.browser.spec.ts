import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import type { Shape } from "diagram-js/lib/model/Types";
import { IMPORT_THROTTLE_MIN_MS } from "@miragon/bpmn-modeler-editor-chrome";
import { PANEL_INPUT_DEBOUNCE_MS } from "@miragon/bpmn-modeler-properties-panel/debounceInput/flushableDebounceInput";
import type { PageEditLoss } from "@miragon/bpmn-modeler-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    dragElement,
    openGroupOf,
    requireElement,
    selectElement,
    typeIntoPropertiesField,
} from "../testing/editorGestures";
import {
    onTextTaken,
    removedElementsIn,
    undoEntriesOnRemovedElements,
} from "../testing/peerChange";
import {
    removeElement,
    renameElement,
    setDocumentation,
    shapePositionIn,
    toggleCompensation,
} from "../testing/peerEdits";
import { pause, SYNC_QUIET_MS } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

type Engine = "c7" | "c8" | "untagged";

const C8_ORDER_PROCESS_XML = C7_ORDER_PROCESS_XML.replace(
    'xmlns:camunda="http://camunda.org/schema/1.0/bpmn"',
    'xmlns:zeebe="http://camunda.org/schema/zeebe/1.0"',
)
    .replace(
        'modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.22.0"',
        'modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.6.0"',
    )
    .replace(' camunda:historyTimeToLive="180"', "")
    .replace(
        '<bpmn:serviceTask id="Task_ShipOrder" name="Ship order" camunda:class="com.example.ShipOrder">',
        `<bpmn:serviceTask id="Task_ShipOrder" name="Ship order">
      <bpmn:extensionElements>
        <zeebe:taskDefinition type="ship-order" />
      </bpmn:extensionElements>`,
    );

// No execution platform and no engine namespace: the editor opens it in Design.
const UNTAGGED_ORDER_PROCESS_XML = C7_ORDER_PROCESS_XML.replace(
    ' xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:modeler="http://camunda.org/schema/modeler/1.0"',
    "",
)
    .replace(
        ' modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.22.0"',
        "",
    )
    .replace(' camunda:historyTimeToLive="180"', "")
    .replace(' camunda:class="com.example.ShipOrder"', "");

// The job type as a FEEL expression, so the panel shows its FEEL editor.
const C8_FEEL_JOB_TYPE_XML = C8_ORDER_PROCESS_XML.replace(
    '<zeebe:taskDefinition type="ship-order" />',
    '<zeebe:taskDefinition type="=shipOrder" />',
);

const ORDER_PROCESS_XML: Record<Engine, string> = {
    c7: C7_ORDER_PROCESS_XML,
    c8: C8_ORDER_PROCESS_XML,
    untagged: UNTAGGED_ORDER_PROCESS_XML,
};

const TYPED_NAME = "Dispatch order";
const PEER_JOB_TYPE = "=peerJob";
const PEER_NAME = "Send order";
// Past the page's import throttle after a push and its sync after an edit.
const SETTLE_MS = IMPORT_THROTTLE_MIN_MS + SYNC_QUIET_MS + 400;
// Well inside the panel's input debounce, so the typed name is still pending.
const PENDING_INPUT_DELAY_MS = 100;
// After the panel applied the name and the page synced it.
const SETTLED_INPUT_DELAY_MS = PANEL_INPUT_DEBOUNCE_MS + 400;

interface PanelInputScenario {
    readonly engine: Engine;
    /** A task, or the process with nothing selected. */
    readonly target: "task" | "process";
    /**
     * The peer renames another task or the element whose name is typed, removes that
     * element, or changes the FEEL job type.
     */
    readonly peerChange: "renameOther" | "renameSame" | "removeSame" | "changeJobType";
    /** A second peer write of another task's name this long after the first. */
    readonly secondPeerWriteAfterMs?: number;
    /** When the peer writes after the last key. */
    readonly delayAfterLastKeyMs: number;
    /** Types {@link TYPED_NAME} somewhere other than the name field. */
    readonly typeInput?: { readonly xml: string; type(text: string): Promise<void> };
    /** What is typed into the name field instead of {@link TYPED_NAME}. */
    readonly typedName?: string;
}

/** What became of the editor, the typed name and a later edit after the peer's change. */
interface PanelInputObservation {
    /** `ok` or the error of each `import.done` or canvas patch after the peer's write. */
    readonly imports: readonly string[];
    /** Commands run between `diagram.clear` and `import.done`. */
    readonly commandsDuringImport: readonly string[];
    readonly peerChangeDrawn: boolean;
    readonly rootElementIds: readonly string[];
    /** Shapes and connections below a root; the fixture has 7. */
    readonly drawnElementCount: number;
    readonly commandsOnRemovedElements: readonly string[];
    readonly staleUndoEntries: readonly string[];
    readonly targetNameOnCanvas: string | undefined;
    readonly panelFieldValue: string | undefined;
    readonly typedInHostText: boolean;
    readonly logErrors: readonly string[];
    readonly droppedInputWarnings: readonly string[];
    /** The losses the page reported to the host, from which a host raises its notice. */
    readonly lostEdits: readonly PageEditLoss[];
    /** Each sync after the peer's write that carries the typed name, with the revision it went to. */
    readonly typedNameSyncs: readonly { outcome: string; atPeerRevision: boolean }[];
    readonly droppedWrites: number;
    readonly jobTypeOnCanvas: string | undefined;
    readonly jobTypeInHostText: string | undefined;
    /** The focused element's id once the input settled, and its caret. */
    readonly focusedFieldId: string | undefined;
    readonly focusInPopup: boolean;
    readonly caret: readonly [number | null, number | null] | undefined;
    /**
     * After the field took the focus back: whether the typed name waited in the panel's
     * debounce before the host had it, and whether the host had it already at the put-back.
     */
    readonly afterPutBack:
        { readonly inDebounce: boolean; readonly inHostText: boolean } | undefined;
    /** A real drag of Task_CheckOrder after the change reached the host's text. */
    readonly laterDragReachedHost: boolean;
}

let webview: WebviewUnderTest | undefined;

async function playPanelInputPeerChange(
    scenario: PanelInputScenario,
): Promise<PanelInputObservation> {
    webview = await WebviewUnderTest.boot(bootstrap, {
        xml: scenario.typeInput?.xml ?? ORDER_PROCESS_XML[scenario.engine],
    });
    const { host, surface } = webview;
    const registry = surface.get<ElementRegistry>("elementRegistry");
    const canvas = surface.get<Canvas>("canvas");
    const eventBus = surface.get<EventBus>("eventBus");
    const targetId = scenario.target === "task" ? "Task_ShipOrder" : "Process_Order";

    const imports: string[] = [];
    onTextTaken(surface, (event) => {
        if (!event.error) imports.push("ok");
        else imports.push(event.error instanceof Error ? event.error.message : String(event.error));
    });
    let importing = false;
    // Before the kernel's capture on the clear, which cancels the panel's input.
    eventBus.on("diagram.clear", 100_000, () => {
        importing = true;
    });
    eventBus.on("import.done", () => {
        importing = false;
    });
    let peerWritten = false;
    const commandsOnRemovedElements: string[] = [];
    const commandsDuringImport: string[] = [];
    eventBus.on(
        "commandStack.execute",
        100_000,
        (event: { command: string; context?: Record<string, unknown> }) => {
            if (peerWritten && removedElementsIn(registry, event.context).length > 0) {
                commandsOnRemovedElements.push(event.command);
            }
            if (importing) commandsDuringImport.push(event.command);
        },
    );

    const removal =
        scenario.peerChange === "removeSame" ? await removeElement(host.text, targetId) : undefined;
    if (scenario.target === "task") await selectElement("Task_ShipOrder");
    await (scenario.typeInput?.type ?? ((text) => typeIntoPropertiesField("name", text)))(
        scenario.typedName ?? TYPED_NAME,
    );
    await pause(scenario.delayAfterLastKeyMs);
    peerWritten = true;
    const syncsBefore = host.syncs.length;
    const droppedBefore = host.droppedWrites.length;
    host.peerWrite(peerTextFor(scenario, host.text, targetId, removal));
    const peerRevision = host.revision;
    const afterPutBack = watchPutBack(host);
    if (scenario.secondPeerWriteAfterMs !== undefined) {
        await pause(scenario.secondPeerWriteAfterMs);
        host.peerWrite(renameElement(host.text, "Task_CheckOrder", "Verify the order"));
    }
    await pause(SETTLE_MS);
    const lastPeerRevision =
        scenario.secondPeerWriteAfterMs === undefined ? peerRevision : host.revision;

    const peerRenamed = peerChangeDrawn(scenario, registry, targetId);
    const focused = document.activeElement;
    const panelField = document.querySelector<HTMLInputElement>(
        "#js-properties-panel-mount #bio-properties-panel-name",
    );
    const settled = {
        imports: [...imports],
        commandsDuringImport: [...commandsDuringImport],
        peerChangeDrawn: peerRenamed,
        rootElementIds: canvas.getRootElements().map((root) => root.id),
        drawnElementCount: registry.filter((element) => !!element.parent && !element.labelTarget)
            .length,
        commandsOnRemovedElements: [...commandsOnRemovedElements],
        staleUndoEntries: undoEntriesOnRemovedElements(surface),
        targetNameOnCanvas: registry.get(targetId)?.businessObject?.name as string | undefined,
        panelFieldValue: panelField?.value,
        typedInHostText: host.text.includes(TYPED_NAME),
        logErrors: [...host.loggedErrors],
        droppedInputWarnings: host.loggedWarnings.filter((line) => line.startsWith("Dropped ")),
        lostEdits: [...host.lostEdits],
        typedNameSyncs: host.syncs
            .slice(syncsBefore)
            .filter((sync) => sync.content.includes(TYPED_NAME))
            .map((sync) => ({
                outcome: sync.outcome,
                atPeerRevision: sync.documentRevision === lastPeerRevision,
            })),
        droppedWrites: host.droppedWrites.length - droppedBefore,
        jobTypeOnCanvas: jobTypeOf(registry.get("Task_ShipOrder")?.businessObject),
        jobTypeInHostText: /<zeebe:taskDefinition type="([^"]*)"/.exec(host.text)?.[1],
        focusedFieldId: focused?.id || undefined,
        focusInPopup: !!focused?.closest(".bio-properties-panel-popup"),
        caret:
            focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement
                ? ([focused.selectionStart, focused.selectionEnd] as const)
                : undefined,
        afterPutBack: await afterPutBack,
    };
    // A reopened pop-up would cover the task the later drag grabs.
    document.querySelector<HTMLElement>(".bio-properties-panel-popup__close")?.click();
    return { ...settled, laterDragReachedHost: await laterDragReachesHost(webview) };
}

function peerTextFor(
    scenario: PanelInputScenario,
    text: string,
    targetId: string,
    removal: string | undefined,
): string {
    switch (scenario.peerChange) {
        case "renameOther":
            return renameElement(text, "Task_CheckOrder", "Verify order");
        case "renameSame":
            return renameElement(text, targetId, PEER_NAME);
        case "removeSame":
            if (removal === undefined) throw new Error("The removal was not prepared");
            return removal;
        case "changeJobType": {
            const changed = text.replace('type="=shipOrder"', `type="${PEER_JOB_TYPE}"`);
            if (changed === text) throw new Error("The fixture has no FEEL job type to change");
            return changed;
        }
    }
}

function peerChangeDrawn(
    scenario: PanelInputScenario,
    registry: ElementRegistry,
    targetId: string,
): boolean {
    switch (scenario.peerChange) {
        case "renameOther":
            return registry.get("Task_CheckOrder")?.businessObject?.name === "Verify order";
        case "renameSame":
            return registry.get(targetId)?.businessObject?.name === PEER_NAME;
        case "removeSame":
            return registry.get(targetId) === undefined;
        case "changeJobType":
            return jobTypeOf(registry.get("Task_ShipOrder")?.businessObject) === PEER_JOB_TYPE;
    }
}

function jobTypeOf(businessObject: unknown): string | undefined {
    const values = (businessObject as { extensionElements?: { values?: { type?: string }[] } })
        ?.extensionElements?.values;
    return values?.find((value) => value.type !== undefined)?.type;
}

/** Watches the debounce from the moment a panel field took the focus back from the hold. */
async function watchPutBack(
    host: WebviewUnderTest["host"],
): Promise<PanelInputObservation["afterPutBack"]> {
    const putBack = await vi
        .waitFor(
            () => {
                const focused = document.activeElement;
                if (
                    document.querySelector(".miragon-panel-input-hold") ||
                    !focused?.closest(".bio-properties-panel, .bio-properties-panel-popup")
                ) {
                    throw new Error("Not put back yet");
                }
            },
            { timeout: SETTLE_MS, interval: 5 },
        )
        .then(
            () => true,
            () => false,
        );
    if (!putBack || !webview) return undefined;
    const debounce = webview.surface.get<{ hasPending(): boolean }>("debounceInput");
    const inHostText = host.text.includes(TYPED_NAME);
    // Sampled until the host has the value: a fixed pause read the debounce after it fired on slow runners.
    let inDebounce = debounce.hasPending();
    const deadline = performance.now() + SETTLE_MS;
    while (!inDebounce && !host.text.includes(TYPED_NAME) && performance.now() < deadline) {
        await pause(5);
        inDebounce = debounce.hasPending() && !host.text.includes(TYPED_NAME);
    }
    return { inDebounce, inHostText };
}

async function laterDragReachesHost(open: WebviewUnderTest): Promise<boolean> {
    const draggedId = "Task_CheckOrder";
    if (!document.querySelector(`#js-canvas .djs-element[data-element-id="${draggedId}"]`)) {
        return false;
    }
    const registry = open.surface.get<ElementRegistry>("elementRegistry");
    const yBefore = (registry.get(draggedId) as Shape).y;
    await dragElement(draggedId, { dx: 0, dy: 120 });
    return vi
        .waitFor(
            () => {
                const yAfter = (registry.get(draggedId) as Shape | undefined)?.y;
                if (yAfter === undefined || yAfter === yBefore) throw new Error("Not moved");
                if (shapePositionIn(open.host.text, draggedId)?.y !== yAfter) {
                    throw new Error("Not in the host's text");
                }
            },
            { timeout: SETTLE_MS, interval: 20 },
        )
        .then(
            () => true,
            () => false,
        );
}

function expectImportedAndSyncing(observation: PanelInputObservation, drawnElementCount = 7): void {
    expect.soft(observation.peerChangeDrawn, "the peer's change is drawn").toBe(true);
    expect
        .soft(observation.drawnElementCount, "shapes and flows on the canvas")
        .toBe(drawnElementCount);
    expect.soft(observation.laterDragReachedHost, "a later drag reaches the host").toBe(true);
    expect.soft(observation.imports, "import.done after the peer's write").toEqual(["ok"]);
    expect
        .soft(observation.commandsDuringImport, "commands run while the import cleared and drew")
        .toEqual([]);
    expect.soft(observation.rootElementIds, "root elements").toEqual(["Process_Order"]);
    expect.soft(observation.logErrors, "errors the host logged").toEqual([]);
}

/** The typed name stays in the field and is committed once, to the element on the canvas. */
function expectTypedNameKept(observation: PanelInputObservation, typedName = TYPED_NAME): void {
    expect
        .soft(observation.commandsOnRemovedElements, "commands run on a removed element")
        .toEqual([]);
    expect.soft(observation.staleUndoEntries, "undo entries on removed elements").toEqual([]);
    expect.soft(observation.targetNameOnCanvas, "the name on the canvas").toBe(typedName);
    expect.soft(observation.panelFieldValue, "the panel field").toBe(typedName);
    expect.soft(observation.typedInHostText, "the typed name in the host's text").toBe(true);
    expect.soft(observation.droppedInputWarnings, "dropped input the host logged").toEqual([]);
    expect.soft(observation.lostEdits, "losses the page reported").toEqual([]);
}

/** Put back after the import, it commits through the panel's debounce as one edit the host accepts. */
function expectPutBackAndCommittedOnce(observation: PanelInputObservation, fieldId = "name"): void {
    expect
        .soft(
            observation.afterPutBack,
            "after the put-back: in the debounce before the host has it",
        )
        .toEqual({ inDebounce: true, inHostText: false });
    expect
        .soft(observation.typedNameSyncs, "syncs carrying the typed value")
        .toEqual([{ outcome: "accepted", atPeerRevision: true }]);
    expect.soft(observation.droppedWrites, "writes the host dropped as stale").toBe(0);
    expect
        .soft(observation.focusedFieldId, "the field with the focus")
        .toBe(`bio-properties-panel-${fieldId}`);
}

/**
 * The peer's name wins everywhere, the typed one is nowhere, the log names the dropped value,
 * and the page reports one loss that names the element as it was before the import.
 */
function expectTypedNameDropped(
    observation: PanelInputObservation,
    elementId: string,
    elementName: string,
    droppedWarning: unknown = `Dropped "${TYPED_NAME}" typed into the name field of ${elementId}: the re-imported diagram changed that field`,
): void {
    expect
        .soft(observation.commandsOnRemovedElements, "commands run on a removed element")
        .toEqual([]);
    expect.soft(observation.staleUndoEntries, "undo entries on removed elements").toEqual([]);
    expect.soft(observation.targetNameOnCanvas, "the name on the canvas").toBe(PEER_NAME);
    expect.soft(observation.panelFieldValue, "the panel field").toBe(PEER_NAME);
    expect.soft(observation.typedInHostText, "the typed name in the host's text").toBe(false);
    expect
        .soft(observation.droppedInputWarnings, "dropped input the host logged")
        .toEqual([droppedWarning]);
    expect.soft(observation.lostEdits, "losses the page reported").toEqual([
        {
            edit: "panelInput",
            reason: "outsideChange",
            elementId,
            elementName,
            text: TYPED_NAME,
        },
    ]);
}

async function openedFeelEditor(): Promise<HTMLElement> {
    const entry = requireElement('[data-entry-id="taskDefinitionType"]');
    const groupHeader = entry
        .closest(".bio-properties-panel-group")
        ?.querySelector(".bio-properties-panel-group-header");
    if (groupHeader && !groupHeader.classList.contains("open")) {
        await userEvent.click(groupHeader);
    }
    return requireElement('[data-entry-id="taskDefinitionType"] [contenteditable="true"]');
}

async function typeIntoFeelField(text: string): Promise<void> {
    await userEvent.type(await openedFeelEditor(), text);
}

async function typeIntoFeelPopup(text: string): Promise<void> {
    // The pop-up button shows while the editor has the focus.
    await userEvent.click(await openedFeelEditor());
    await userEvent.click(
        requireElement(
            '[data-entry-id="taskDefinitionType"] .bio-properties-panel-open-feel-popup',
        ),
    );
    // The pop-up focuses its editor, caret at the end, a frame after drawing it; typing
    // before then focused the editor itself with the caret at the start.
    await vi.waitFor(() => {
        if (!document.activeElement?.matches(".bio-properties-panel-feel-popup .cm-content")) {
            throw new Error("The pop-up has not focused its editor yet");
        }
    });
    await userEvent.keyboard(text);
}

describe("a peer's change while input waits in the properties panel's debounce", () => {
    afterEach(() => {
        webview?.dispose();
        webview = undefined;
    });

    it.each(["task", "process"] as const)(
        "imports a peer's change and keeps syncing once the %s name typed into the panel was applied and synced",
        async (target) => {
            const observation = await playPanelInputPeerChange({
                engine: "c7",
                target,
                peerChange: "renameOther",
                delayAfterLastKeyMs: SETTLED_INPUT_DELAY_MS,
            });

            expectImportedAndSyncing(observation);
            expectTypedNameKept(observation);
        },
    );

    // The field's blur commits the trimmed value, which differs from the applied one.
    it.each(["task", "process"] as const)(
        "commits nothing to a removed element when the applied %s name ends in a space and the field keeps the focus",
        async (target) => {
            const typedName = `${TYPED_NAME} `;
            const observation = await playPanelInputPeerChange({
                engine: "c7",
                target,
                peerChange: "renameOther",
                delayAfterLastKeyMs: SETTLED_INPUT_DELAY_MS,
                typedName,
            });

            expectImportedAndSyncing(observation);
            expectTypedNameKept(observation, typedName);
        },
    );

    it("drops the process name typed with nothing selected when the peer renames the process", async () => {
        const observation = await playPanelInputPeerChange({
            engine: "c7",
            target: "process",
            peerChange: "renameSame",
            delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
        });

        expectImportedAndSyncing(observation);
        // The process had no name before, so the loss names it as the peer did.
        expectTypedNameDropped(observation, "Process_Order", PEER_NAME);
    });

    it("keeps the process name typed with nothing selected across a peer's change to a task and commits it", async () => {
        const observation = await playPanelInputPeerChange({
            engine: "c7",
            target: "process",
            peerChange: "renameOther",
            delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
        });

        expectImportedAndSyncing(observation);
        expectTypedNameKept(observation);
        expectPutBackAndCommittedOnce(observation);
    });

    it("keeps the typed name across two peer writes while it waits and commits it once", async () => {
        const observation = await playPanelInputPeerChange({
            engine: "c7",
            target: "task",
            peerChange: "renameOther",
            delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
            secondPeerWriteAfterMs: IMPORT_THROTTLE_MIN_MS + 50,
        });

        expect.soft(observation.logErrors, "errors the host logged").toEqual([]);
        expectTypedNameKept(observation);
        expect
            .soft(observation.typedNameSyncs, "syncs carrying the typed name")
            .toEqual([{ outcome: "accepted", atPeerRevision: true }]);
        expect.soft(observation.droppedWrites, "writes the host dropped as stale").toBe(0);
    });

    describe.each(["c7", "c8", "untagged"] as const)("%s", (engine) => {
        it("keeps pending panel input across a peer's change to another task and commits it to the re-imported task", async () => {
            const observation = await playPanelInputPeerChange({
                engine,
                target: "task",
                peerChange: "renameOther",
                delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
            });

            expectImportedAndSyncing(observation);
            expectTypedNameKept(observation);
            expectPutBackAndCommittedOnce(observation);
            expect
                .soft(observation.caret, "the caret")
                .toEqual([TYPED_NAME.length, TYPED_NAME.length]);
        });

        it("drops the typed name and shows the peer's when the peer renames the same task", async () => {
            const observation = await playPanelInputPeerChange({
                engine,
                target: "task",
                peerChange: "renameSame",
                delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
            });

            expectImportedAndSyncing(observation);
            expectTypedNameDropped(observation, "Task_ShipOrder", "Ship order");
        });

        it("drops the typed name and commits nothing when the peer removes the task", async () => {
            const observation = await playPanelInputPeerChange({
                engine,
                target: "task",
                peerChange: "removeSame",
                delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
            });

            // The task and a flow are gone; the peer's bpmn-js joined the other flow to the end event.
            expectImportedAndSyncing(observation, 5);
            expect
                .soft(observation.commandsOnRemovedElements, "commands run on a removed element")
                .toEqual([]);
            expect
                .soft(observation.staleUndoEntries, "undo entries on removed elements")
                .toEqual([]);
            expect.soft(observation.targetNameOnCanvas, "the task on the canvas").toBeUndefined();
            expect
                .soft(observation.typedInHostText, "the typed name in the host's text")
                .toBe(false);
            expect
                .soft(observation.droppedInputWarnings, "dropped input the host logged")
                .toEqual([
                    `Dropped "${TYPED_NAME}" typed into the name field of Task_ShipOrder: the re-imported diagram no longer has Task_ShipOrder`,
                ]);
            expect.soft(observation.lostEdits, "losses the page reported").toEqual([
                {
                    edit: "panelInput",
                    reason: "outsideChange",
                    elementId: "Task_ShipOrder",
                    elementName: "Ship order",
                    text: TYPED_NAME,
                },
            ]);
        });
    });

    // The conflict is decided per field: a peer's change to the task's name keeps a job type.
    describe("c8 FEEL", () => {
        // Typing starts where each editor puts the caret on its first click.
        for (const { where, type, fieldId, typedJobType } of [
            {
                where: "the FEEL field",
                type: typeIntoFeelField,
                fieldId: "bio-properties-panel-taskDefinitionType",
                typedJobType: `=${TYPED_NAME}shipOrder`,
            },
            {
                where: "the FEEL pop-up",
                type: typeIntoFeelPopup,
                fieldId: undefined,
                typedJobType: `=shipOrder${TYPED_NAME}`,
            },
        ]) {
            for (const peerChange of ["renameOther", "renameSame"] as const) {
                it(`keeps the job type typed into ${where} across a peer's ${peerChange === "renameOther" ? "change to another task" : "rename of the task"}`, async () => {
                    const observation = await playPanelInputPeerChange({
                        engine: "c8",
                        target: "task",
                        peerChange,
                        delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
                        typeInput: { xml: C8_FEEL_JOB_TYPE_XML, type },
                    });

                    expectImportedAndSyncing(observation);
                    expect
                        .soft(observation.jobTypeOnCanvas, "the job type on the canvas")
                        .toBe(typedJobType);
                    expect
                        .soft(observation.jobTypeInHostText, "the job type in the host's text")
                        .toBe(typedJobType);
                    expect
                        .soft(observation.targetNameOnCanvas, "the task's name")
                        .toBe(peerChange === "renameSame" ? PEER_NAME : "Ship order");
                    expect
                        .soft(observation.droppedInputWarnings, "dropped input the host logged")
                        .toEqual([]);
                    expect.soft(observation.lostEdits, "losses the page reported").toEqual([]);
                    expect
                        .soft(observation.typedNameSyncs, "syncs carrying the job type")
                        .toEqual([{ outcome: "accepted", atPeerRevision: true }]);
                    if (fieldId) {
                        expect
                            .soft(observation.focusedFieldId, "the field with the focus")
                            .toBe(fieldId);
                    } else {
                        expect
                            .soft(observation.focusInPopup, "the reopened pop-up has the focus")
                            .toBe(true);
                    }
                });
            }

            it(`drops the job type typed into ${where} when the peer changes the job type`, async () => {
                const observation = await playPanelInputPeerChange({
                    engine: "c8",
                    target: "task",
                    peerChange: "changeJobType",
                    delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
                    typeInput: { xml: C8_FEEL_JOB_TYPE_XML, type },
                });

                expectImportedAndSyncing(observation);
                expect
                    .soft(observation.jobTypeOnCanvas, "the job type on the canvas")
                    .toBe(PEER_JOB_TYPE);
                expect
                    .soft(observation.jobTypeInHostText, "the job type in the host's text")
                    .toBe(PEER_JOB_TYPE);
                expect
                    .soft(observation.typedInHostText, "the typed job type in the host's text")
                    .toBe(false);
                expect
                    .soft(observation.droppedInputWarnings, "dropped input the host logged")
                    .toEqual([
                        `Dropped "${typedJobType}" typed into the taskDefinitionType field of Task_ShipOrder: the re-imported diagram changed that field`,
                    ]);
                expect.soft(observation.lostEdits, "losses the page reported").toEqual([
                    expect.objectContaining({
                        edit: "panelInput",
                        reason: "outsideChange",
                        elementId: "Task_ShipOrder",
                        elementName: "Ship order",
                    }),
                ]);
            });
        }
    });

    describe("the focus across the import", () => {
        async function bootWithTaskSelected(): Promise<WebviewUnderTest> {
            const opened = await WebviewUnderTest.boot(bootstrap, { xml: C7_ORDER_PROCESS_XML });
            webview = opened;
            await selectElement("Task_ShipOrder");
            return opened;
        }

        /** Resolves once the page took the next text, imported or patched in. */
        function nextImportDone(opened: WebviewUnderTest): Promise<void> {
            return new Promise((resolve) => onTextTaken(opened.surface, () => resolve()));
        }

        function taskKept(opened: WebviewUnderTest) {
            return {
                onCanvas: !!opened.surface
                    .get<ElementRegistry>("elementRegistry")
                    .get("Task_ShipOrder"),
                inHostText: opened.host.text.includes('id="Task_ShipOrder"'),
            };
        }

        /**
         * Types the name, lets a peer change another task in a way no canvas patch
         * covers and resolves when the import redrew the panel.
         */
        async function typedThenImported(opened: WebviewUnderTest): Promise<void> {
            await typeIntoPropertiesField("name", TYPED_NAME);
            await pause(PENDING_INPUT_DELAY_MS);
            const imported = nextImportDone(opened);
            opened.host.peerWrite(
                toggleCompensation(
                    setDocumentation(
                        renameElement(opened.host.text, "Task_CheckOrder", "Verify order"),
                        "Task_CheckOrder",
                        "Checked by a peer",
                    ),
                    "Task_CheckOrder",
                ),
            );
            await imported;
        }

        function focusHeld(): boolean {
            return !!document.activeElement?.classList.contains("miragon-panel-input-hold");
        }

        it("runs no canvas shortcut for a key pressed while the panel redraws, while input waited", async () => {
            const opened = await bootWithTaskSelected();
            await typedThenImported(opened);

            expect(focusHeld()).toBe(true);
            await userEvent.keyboard("{Backspace}");
            await pause(SETTLE_MS);

            expect(taskKept(opened)).toEqual({ onCanvas: true, inHostText: true });
            expect(opened.host.loggedErrors).toEqual([]);
        });

        it("adds a key typed while the panel redraws to the name that goes back", async () => {
            const opened = await bootWithTaskSelected();
            await typedThenImported(opened);

            expect(focusHeld()).toBe(true);
            await userEvent.keyboard("X");
            await pause(SETTLE_MS);

            expect(opened.host.text).toContain(`name="${TYPED_NAME}X"`);
        });

        // A checkbox takes the focus on click, and its value is no typed text.
        it("keeps saving after a peer's change while the process's Executable checkbox has the focus", async () => {
            const opened = await WebviewUnderTest.boot(bootstrap, { xml: C7_ORDER_PROCESS_XML });
            webview = opened;
            const checkbox = requireElement<HTMLInputElement>(
                "#js-properties-panel-mount #bio-properties-panel-isExecutable",
            );
            await openGroupOf(checkbox);
            await userEvent.click(checkbox);
            await pause(SETTLED_INPUT_DELAY_MS);
            expect(document.activeElement?.id).toBe("bio-properties-panel-isExecutable");

            opened.host.peerWrite(
                renameElement(opened.host.text, "Task_CheckOrder", "Verify order"),
            );
            await pause(SETTLE_MS);
            const flushed = await opened.host.saveFlush();

            expect(opened.unhandledPageErrors()).toEqual([]);
            expect(flushed?.status).toBe("clean");
            expect(focusHeld()).toBe(false);
        });

        it("gives a focused name field with nothing waiting its focus back, so a key edits the name, not the canvas", async () => {
            const opened = await bootWithTaskSelected();
            await typeIntoPropertiesField("name", TYPED_NAME);
            await pause(SETTLED_INPUT_DELAY_MS);
            const imported = nextImportDone(opened);
            opened.host.peerWrite(
                renameElement(opened.host.text, "Task_CheckOrder", "Verify order"),
            );
            await imported;
            await pause(500);

            expect(document.activeElement?.id).toBe("bio-properties-panel-name");
            await userEvent.keyboard("{Backspace}");
            await pause(SETTLE_MS);

            expect(taskKept(opened)).toEqual({ onCanvas: true, inHostText: true });
            expect(opened.host.text).toContain(`name="${TYPED_NAME.slice(0, -1)}"`);
        });

        // A peer's patch takes the focused field out of the panel, and the browser blurs it.
        it("keeps the peer's implementation when it replaces the property whose field has the focus", async () => {
            const opened = await bootWithTaskSelected();
            const field = requireElement<HTMLInputElement>(
                "#js-properties-panel-mount #bio-properties-panel-javaClass",
            );
            await openGroupOf(field);
            field.focus();
            expect(document.activeElement).toBe(field);
            const peerText = opened.host.text.replace(
                'camunda:class="com.example.ShipOrder"',
                'camunda:delegateExpression="${shipOrder}"',
            );
            const taken = nextImportDone(opened);

            opened.host.peerWrite(peerText);
            await taken;
            await pause(SETTLE_MS);

            expect(peerText).toContain("camunda:delegateExpression");
            expect(field.isConnected).toBe(false);
            expect(opened.host.text).toBe(peerText);
        });

        // The ID field keeps an invalid value the panel never applied, with nothing waiting.
        it("never reports an ID typed through an invalid value as changed by the peer", async () => {
            const opened = await bootWithTaskSelected();
            await typeIntoPropertiesField("id", "Ship order");
            await pause(SETTLED_INPUT_DELAY_MS);
            await userEvent.type(
                requireElement("#js-properties-panel-mount #bio-properties-panel-id"),
                "s",
            );
            await pause(PENDING_INPUT_DELAY_MS);

            opened.host.peerWrite(
                renameElement(opened.host.text, "Task_CheckOrder", "Verify order"),
            );
            await pause(SETTLE_MS);

            const warnings = opened.host.loggedWarnings.filter((line) =>
                line.startsWith("Dropped "),
            );
            expect(warnings.filter((line) => line.endsWith("changed that field"))).toEqual([]);
            const field = document.querySelector<HTMLInputElement>(
                "#js-properties-panel-mount #bio-properties-panel-id",
            );
            expect(warnings.length > 0 || field?.value === "Ship orders").toBe(true);
            expect(opened.host.text).toContain('id="Task_ShipOrder"');
        });
    });
});
