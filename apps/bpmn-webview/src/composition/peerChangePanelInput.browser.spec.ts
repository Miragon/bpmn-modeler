import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import type { Shape } from "diagram-js/lib/model/Types";
import { HOST_UPDATE_DEBOUNCE_MS, SYNC_DEBOUNCE_MS } from "@miragon/bpmn-modeler-editor-chrome";
import { PANEL_INPUT_DEBOUNCE_MS } from "@miragon/bpmn-modeler-properties-panel/debounceInput/flushableDebounceInput";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    dragElement,
    requireElement,
    selectElement,
    typeIntoPropertiesField,
} from "../testing/editorGestures";
import { removedElementsIn, undoEntriesOnRemovedElements } from "../testing/peerChange";
import { renameElement, shapePositionIn } from "../testing/peerEdits";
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
const PEER_NAME = "Send order";
// Past the page's import debounce after a push and its sync after an edit.
const SETTLE_MS = HOST_UPDATE_DEBOUNCE_MS + SYNC_QUIET_MS + 400;
// Well inside the panel's input debounce, so the typed name is still pending.
const PENDING_INPUT_DELAY_MS = 100;
// After the panel applied the name and the page synced it.
const SETTLED_INPUT_DELAY_MS = PANEL_INPUT_DEBOUNCE_MS + SYNC_DEBOUNCE_MS + 400;

interface PanelInputScenario {
    readonly engine: Engine;
    /** A task, or the process with nothing selected. */
    readonly target: "task" | "process";
    /** The peer renames another task, or the element whose name is typed. */
    readonly peerChange: "renameOther" | "renameSame";
    /** When the peer writes after the last key. */
    readonly delayAfterLastKeyMs: number;
    /** Types {@link TYPED_NAME} somewhere other than the name field. */
    readonly typeInput?: { readonly xml: string; type(text: string): Promise<void> };
    /** What is typed into the name field instead of {@link TYPED_NAME}. */
    readonly typedName?: string;
}

/** What became of the editor, the typed name and a later edit after the peer's change. */
interface PanelInputObservation {
    /** `ok` or the error of each `import.done` after the peer's write. */
    readonly imports: readonly string[];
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
    eventBus.on("import.done", (event: { error?: unknown }) => {
        if (!event.error) imports.push("ok");
        else imports.push(event.error instanceof Error ? event.error.message : String(event.error));
    });
    let peerWritten = false;
    const commandsOnRemovedElements: string[] = [];
    eventBus.on(
        "commandStack.execute",
        100_000,
        (event: { command: string; context?: Record<string, unknown> }) => {
            if (peerWritten && removedElementsIn(registry, event.context).length > 0) {
                commandsOnRemovedElements.push(event.command);
            }
        },
    );

    if (scenario.target === "task") await selectElement("Task_ShipOrder");
    await (scenario.typeInput?.type ?? ((text) => typeIntoPropertiesField("name", text)))(
        scenario.typedName ?? TYPED_NAME,
    );
    await pause(scenario.delayAfterLastKeyMs);
    peerWritten = true;
    host.peerWrite(
        scenario.peerChange === "renameOther"
            ? renameElement(host.text, "Task_CheckOrder", "Verify order")
            : renameElement(host.text, targetId, PEER_NAME),
    );
    await pause(SETTLE_MS);

    const peerRenamed =
        scenario.peerChange === "renameOther"
            ? registry.get("Task_CheckOrder")?.businessObject?.name === "Verify order"
            : registry.get(targetId)?.businessObject?.name === PEER_NAME;
    const panelField = document.querySelector<HTMLInputElement>(
        "#js-properties-panel-mount #bio-properties-panel-name",
    );
    const settled = {
        imports: [...imports],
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
    };
    return { ...settled, laterDragReachedHost: await laterDragReachesHost(webview) };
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

function expectImportedAndSyncing(observation: PanelInputObservation): void {
    expect.soft(observation.peerChangeDrawn, "the peer's change is drawn").toBe(true);
    expect.soft(observation.drawnElementCount, "shapes and flows on the canvas").toBe(7);
    expect.soft(observation.laterDragReachedHost, "a later drag reaches the host").toBe(true);
    expect.soft(observation.imports, "import.done after the peer's write").toEqual(["ok"]);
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
}

/** The peer's name wins everywhere, the typed one is nowhere, and the log names the dropped value. */
function expectTypedNameDropped(
    observation: PanelInputObservation,
    elementId: string,
    droppedWarning: unknown = `Dropped "${TYPED_NAME}" typed into the name field of ${elementId}: the diagram was re-imported before it was applied`,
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
    const popupEditor = await vi.waitFor(() =>
        requireElement('.bio-properties-panel-feel-popup [contenteditable="true"]'),
    );
    await userEvent.type(popupEditor, text);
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
        expectTypedNameDropped(observation, "Process_Order");
    });

    describe.each(["c7", "c8", "untagged"] as const)("%s", (engine) => {
        it.fails(
            "keeps pending panel input across a peer's change to another task and commits it to the re-imported task",
            async () => {
                const observation = await playPanelInputPeerChange({
                    engine,
                    target: "task",
                    peerChange: "renameOther",
                    delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
                });

                expectImportedAndSyncing(observation);
                expectTypedNameKept(observation);
            },
        );

        it("drops the typed name and shows the peer's when the peer renames the same task", async () => {
            const observation = await playPanelInputPeerChange({
                engine,
                target: "task",
                peerChange: "renameSame",
                delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
            });

            expectImportedAndSyncing(observation);
            expectTypedNameDropped(observation, "Task_ShipOrder");
        });
    });

    describe("c8 FEEL", () => {
        for (const { where, type } of [
            { where: "the FEEL field", type: typeIntoFeelField },
            { where: "the FEEL pop-up", type: typeIntoFeelPopup },
        ]) {
            it(`drops the job type typed into ${where} when the peer renames the task`, async () => {
                const observation = await playPanelInputPeerChange({
                    engine: "c8",
                    target: "task",
                    peerChange: "renameSame",
                    delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
                    typeInput: { xml: C8_FEEL_JOB_TYPE_XML, type },
                });

                expectImportedAndSyncing(observation);
                expectTypedNameDropped(
                    observation,
                    "Task_ShipOrder",
                    expect.stringMatching(
                        new RegExp(
                            `^Dropped "=.*${TYPED_NAME}.*" typed into the taskDefinitionType field of Task_ShipOrder: `,
                        ),
                    ),
                );
            });
        }
    });
});
