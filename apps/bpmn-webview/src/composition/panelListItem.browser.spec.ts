import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import { IMPORT_THROTTLE_MIN_MS } from "@miragon/bpmn-modeler-editor-chrome";
import { PANEL_INPUT_DEBOUNCE_MS } from "@miragon/bpmn-modeler-properties-panel/debounceInput/flushableDebounceInput";
import type { PageEditLoss } from "@miragon/bpmn-modeler-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { requireElement, selectElement } from "../testing/editorGestures";
import { nameIn, renameElement } from "../testing/peerEdits";
import { pause, SYNC_QUIET_MS } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

const TASK_ID = "Task_ShipOrder";
const PEER_NAME = "Verify the order";
const SECOND_PEER_NAME = "Verify the order twice";
const TYPED_KEYS = "XY";
const LATER_KEYS = "Z1";

// Past the page's import throttle after a push, the panel's debounce and its sync after an edit.
const SETTLE_MS = IMPORT_THROTTLE_MIN_MS + SYNC_QUIET_MS + 400;
// Well inside the panel's input debounce, so the typed text is still pending.
const PENDING_INPUT_DELAY_MS = 100;
// After the panel applied the text and the page synced it.
const SETTLED_INPUT_DELAY_MS = PANEL_INPUT_DEBOUNCE_MS + 400;

const C7_INPUT_PARAMETER_XML = C7_ORDER_PROCESS_XML.replace(
    '<bpmn:serviceTask id="Task_ShipOrder" name="Ship order" camunda:class="com.example.ShipOrder">',
    `<bpmn:serviceTask id="Task_ShipOrder" name="Ship order" camunda:class="com.example.ShipOrder">
      <bpmn:extensionElements>
        <camunda:inputOutput>
          <camunda:inputParameter name="carrier">DHL</camunda:inputParameter>
        </camunda:inputOutput>
      </bpmn:extensionElements>`,
);

const C8_INPUT_MAPPING_XML = C7_ORDER_PROCESS_XML.replace(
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
        <zeebe:ioMapping>
          <zeebe:input source="=order.carrier" target="carrier" />
        </zeebe:ioMapping>
        <zeebe:taskHeaders>
          <zeebe:header key="carrier" value="DHL" />
        </zeebe:taskHeaders>
      </bpmn:extensionElements>`,
    );

interface ExtensionValue {
    readonly $type: string;
    readonly inputParameters?: readonly { name?: string; target?: string; source?: string }[];
    readonly values?: readonly { key?: string }[];
}

function extensionValue(businessObject: unknown, type: string): ExtensionValue | undefined {
    const values = (businessObject as { extensionElements?: { values?: ExtensionValue[] } })
        ?.extensionElements?.values;
    return values?.find((value) => value.$type === type);
}

interface PanelFieldCase {
    readonly label: string;
    readonly xml: string;
    /** The `data-entry-id` of the collapsible list item the field sits in; none for a plain field. */
    readonly listItemId: string | undefined;
    /** The field is `#bio-properties-panel-<fieldId>`. */
    readonly fieldId: string;
    readonly startText: string;
    valueInModel(businessObject: unknown): string | undefined;
    valueInHostText(text: string): string | undefined;
}

const NAME_FIELD: PanelFieldCase = {
    label: "the task's name field (control)",
    xml: C7_INPUT_PARAMETER_XML,
    listItemId: undefined,
    fieldId: "name",
    startText: "Ship order",
    valueInModel: (businessObject) => (businessObject as { name?: string }).name,
    valueInHostText: (text) => nameIn(text, TASK_ID),
};

const C7_INPUT_PARAMETER_NAME: PanelFieldCase = {
    label: "a C7 input parameter's name field in its list item",
    xml: C7_INPUT_PARAMETER_XML,
    listItemId: `${TASK_ID}-inputParameter-0`,
    fieldId: `${TASK_ID}-inputParameter-0-name`,
    startText: "carrier",
    valueInModel: (businessObject) =>
        extensionValue(businessObject, "camunda:InputOutput")?.inputParameters?.[0]?.name,
    valueInHostText: (text) => /<camunda:inputParameter name="([^"]*)"/.exec(text)?.[1],
};

const C8_INPUT_MAPPING_TARGET: PanelFieldCase = {
    label: "a C8 input mapping's target field in its list item",
    xml: C8_INPUT_MAPPING_XML,
    listItemId: `${TASK_ID}-input-0`,
    fieldId: `${TASK_ID}-input-0-target`,
    startText: "carrier",
    valueInModel: (businessObject) =>
        extensionValue(businessObject, "zeebe:IoMapping")?.inputParameters?.[0]?.target,
    valueInHostText: (text) => /<zeebe:input [^>]*target="([^"]*)"/.exec(text)?.[1],
};

const C8_TASK_HEADER_KEY: PanelFieldCase = {
    label: "a C8 task header's key field in its list item",
    xml: C8_INPUT_MAPPING_XML,
    listItemId: `${TASK_ID}-header-0`,
    fieldId: `${TASK_ID}-header-0-key`,
    startText: "carrier",
    valueInModel: (businessObject) =>
        extensionValue(businessObject, "zeebe:TaskHeaders")?.values?.[0]?.key,
    valueInHostText: (text) => /<zeebe:header [^>]*key="([^"]*)"/.exec(text)?.[1],
};

/** What the page shows and holds at one moment. */
interface PanelFieldSnapshot {
    readonly listItemOpen: boolean | undefined;
    readonly groupOpen: boolean;
    readonly fieldInDom: boolean;
    readonly fieldVisible: boolean;
    readonly focus: string;
    readonly focusIsField: boolean;
    readonly caret: readonly [number | null, number | null] | undefined;
    readonly fieldValue: string | undefined;
    readonly valueInModel: string | undefined;
    readonly valueInHostText: string | undefined;
    readonly peerNameInHostText: string | undefined;
    readonly holderPresent: boolean;
    readonly inputPending: boolean;
    readonly selectedIds: readonly string[];
    readonly taskOnCanvas: boolean;
    readonly taskInHostText: boolean;
    readonly labelEditorOpen: boolean;
    readonly lostEdits: readonly PageEditLoss[];
    readonly loggedErrors: readonly string[];
    readonly loggedWarnings: readonly string[];
}

interface PanelFieldObservation {
    readonly field: string;
    readonly delayAfterLastKeyMs: number;
    readonly beforePeerWrite: PanelFieldSnapshot;
    /** `ok` or the error of each `import.done` after the peer's write. */
    readonly imports: readonly string[];
    readonly peerChangeDrawn: boolean;
    /** Each change of the focused element after the peer's write, with the ms since the write. */
    readonly focusAfterPeerWrite: readonly string[];
    readonly afterImport: PanelFieldSnapshot;
    /** After a second peer write, when the scenario plays one. */
    readonly afterSecondImport: PanelFieldSnapshot | undefined;
    readonly afterLaterKeys: PanelFieldSnapshot;
}

interface PanelFieldScenario {
    /** When the peer writes after the last key. */
    readonly delayAfterLastKeyMs: number;
    /** The keys pressed once the import settled; {@link LATER_KEYS} by default. */
    readonly laterKeys?: string;
    /** A second peer write once the first import settled, before the later keys. */
    readonly secondPeerWrite?: boolean;
}

let webview: WebviewUnderTest | undefined;

function fieldSelector(fieldCase: PanelFieldCase): string {
    return `#js-properties-panel-mount #${CSS.escape(`bio-properties-panel-${fieldCase.fieldId}`)}`;
}

function listItemSelector(listItemId: string): string {
    return `#js-properties-panel-mount .bio-properties-panel-collapsible-entry[data-entry-id="${CSS.escape(listItemId)}"]`;
}

function describeFocus(): string {
    const focused = document.activeElement;
    if (!focused) return "none";
    if (focused === document.body) return "body";
    const where = focused.closest(".bio-properties-panel")
        ? "panel"
        : focused.closest("#js-canvas")
          ? "canvas"
          : "page";
    const id = focused.id ? `#${focused.id}` : "";
    const classes = focused.getAttribute("class")?.trim().split(/\s+/).join(".") ?? "";
    return `${where}:${focused.tagName.toLowerCase()}${id}${classes ? `.${classes}` : ""}`;
}

function watchFocus(): { stop(): string[] } {
    const changes: string[] = [];
    const startedAt = performance.now();
    let last: string | undefined;
    const sample = (): void => {
        const now = describeFocus();
        if (now !== last) {
            last = now;
            changes.push(`${Math.round(performance.now() - startedAt)}ms ${now}`);
        }
    };
    sample();
    const timer = setInterval(sample, 4);
    return {
        stop() {
            clearInterval(timer);
            sample();
            return changes;
        },
    };
}

function snapshot(fieldCase: PanelFieldCase, open: WebviewUnderTest): PanelFieldSnapshot {
    const { host, surface } = open;
    const field = document.querySelector<HTMLInputElement>(fieldSelector(fieldCase));
    const listItem = fieldCase.listItemId
        ? document.querySelector(listItemSelector(fieldCase.listItemId))
        : null;
    const focused = document.activeElement;
    const task = surface.get<ElementRegistry>("elementRegistry").get(TASK_ID);
    const labelEditor = document.querySelector<HTMLElement>(".djs-direct-editing-parent");
    return {
        listItemOpen: fieldCase.listItemId ? !!listItem?.classList.contains("open") : undefined,
        groupOpen: !!field
            ?.closest("[data-group-id]")
            ?.querySelector(".bio-properties-panel-group-header.open"),
        fieldInDom: !!field?.isConnected,
        fieldVisible: !!field && field.offsetParent !== null && field.getClientRects().length > 0,
        focus: describeFocus(),
        focusIsField: !!field && focused === field,
        caret:
            focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement
                ? ([focused.selectionStart, focused.selectionEnd] as const)
                : undefined,
        fieldValue: field?.value,
        valueInModel: task ? fieldCase.valueInModel(task.businessObject) : undefined,
        valueInHostText: fieldCase.valueInHostText(host.text),
        peerNameInHostText: nameIn(host.text, "Task_CheckOrder"),
        holderPresent: !!document.querySelector(".miragon-panel-input-hold"),
        inputPending: surface.get<{ hasPending(): boolean }>("debounceInput").hasPending(),
        selectedIds: surface
            .get<{ get(): { id: string }[] }>("selection")
            .get()
            .map((element) => element.id),
        taskOnCanvas: !!task,
        taskInHostText: host.text.includes(`id="${TASK_ID}"`),
        labelEditorOpen: labelEditor !== null && labelEditor.style.display !== "none",
        lostEdits: [...host.lostEdits],
        loggedErrors: [...host.loggedErrors],
        loggedWarnings: [...host.loggedWarnings],
    };
}

/** Opens the field's group and list item with clicks, clicks into the field and puts the caret at its end. */
async function focusFieldByClicks(fieldCase: PanelFieldCase): Promise<HTMLInputElement> {
    const field = requireElement<HTMLInputElement>(fieldSelector(fieldCase));
    const groupHeader = field
        .closest("[data-group-id]")
        ?.querySelector(".bio-properties-panel-group-header");
    if (groupHeader && !groupHeader.classList.contains("open")) {
        await userEvent.click(groupHeader);
    }
    if (fieldCase.listItemId) {
        const listItem = requireElement(listItemSelector(fieldCase.listItemId));
        if (!listItem.classList.contains("open")) {
            await userEvent.click(
                requireElement(
                    `${listItemSelector(fieldCase.listItemId)} > .bio-properties-panel-collapsible-entry-header > .bio-properties-panel-collapsible-entry-header-title`,
                ),
            );
        }
        await vi.waitFor(() => {
            if (!listItem.classList.contains("open")) throw new Error("The list item is closed");
        });
    }
    await userEvent.click(field);
    await vi.waitFor(() => {
        if (document.activeElement !== field) throw new Error("The field has no focus yet");
    });
    // A click lands the caret where it hit the text.
    field.setSelectionRange(field.value.length, field.value.length);
    return field;
}

async function playFieldInputPeerChange(
    fieldCase: PanelFieldCase,
    scenario: PanelFieldScenario,
): Promise<PanelFieldObservation> {
    const { delayAfterLastKeyMs, laterKeys = LATER_KEYS } = scenario;
    const open = await WebviewUnderTest.boot(bootstrap, { xml: fieldCase.xml });
    webview = open;
    const { host, surface } = open;
    const registry = surface.get<ElementRegistry>("elementRegistry");
    await selectElement(TASK_ID);

    const field = await focusFieldByClicks(fieldCase);
    expect(field.value, "the field's text before typing").toBe(fieldCase.startText);
    expect(field.offsetParent, "the field is visible before typing").not.toBeNull();
    await userEvent.keyboard(TYPED_KEYS);
    expect(field.value, "the field's text after typing").toBe(fieldCase.startText + TYPED_KEYS);
    await pause(delayAfterLastKeyMs);
    const beforePeerWrite = snapshot(fieldCase, open);

    const imports: string[] = [];
    surface.get<EventBus>("eventBus").on("import.done", (event: { error?: unknown }) => {
        if (!event.error) imports.push("ok");
        else imports.push(event.error instanceof Error ? event.error.message : String(event.error));
    });
    const focusWatch = watchFocus();
    host.peerWrite(renameElement(host.text, "Task_CheckOrder", PEER_NAME));
    await pause(SETTLE_MS);
    const focusAfterPeerWrite = focusWatch.stop();
    const afterImport = snapshot(fieldCase, open);

    let afterSecondImport: PanelFieldSnapshot | undefined;
    if (scenario.secondPeerWrite) {
        host.peerWrite(renameElement(host.text, "Task_CheckOrder", SECOND_PEER_NAME));
        await pause(SETTLE_MS);
        afterSecondImport = snapshot(fieldCase, open);
    }

    await userEvent.keyboard(laterKeys);
    await pause(SETTLE_MS);
    const afterLaterKeys = snapshot(fieldCase, open);

    const observation: PanelFieldObservation = {
        field: fieldCase.label,
        delayAfterLastKeyMs,
        beforePeerWrite,
        imports,
        peerChangeDrawn:
            registry.get("Task_CheckOrder")?.businessObject?.name ===
            (scenario.secondPeerWrite ? SECOND_PEER_NAME : PEER_NAME),
        focusAfterPeerWrite,
        afterImport,
        afterSecondImport,
        afterLaterKeys,
    };
    console.log(`PANEL_LIST_ITEM_RESULT ${JSON.stringify(observation)}`);
    return observation;
}

/** The field is shown with the focus and the typed text, which reached the model and the host. */
function expectFieldKeptAcrossImport(
    observation: PanelFieldObservation,
    fieldCase: PanelFieldCase,
): void {
    const typed = fieldCase.startText + TYPED_KEYS;
    const { afterImport, afterLaterKeys } = observation;
    expect.soft(observation.imports, "import.done after the peer's write").toEqual(["ok"]);
    expect
        .soft(afterImport.peerNameInHostText, "the peer's name in the host's text")
        .toBe(PEER_NAME);
    expect.soft(observation.peerChangeDrawn, "the peer's change is drawn").toBe(true);
    if (fieldCase.listItemId) {
        expect.soft(afterImport.listItemOpen, "the list item is open after the import").toBe(true);
    }
    expect.soft(afterImport.fieldVisible, "the field is visible after the import").toBe(true);
    expect.soft(afterImport.focusIsField, "the field has the focus after the import").toBe(true);
    expect
        .soft(afterImport.focus, "the focused element after the import")
        .toContain(`#bio-properties-panel-${fieldCase.fieldId}`);
    expect
        .soft(afterImport.caret, "the caret after the import")
        .toEqual([typed.length, typed.length]);
    expect.soft(afterImport.fieldValue, "the field's text after the import").toBe(typed);
    expect.soft(afterImport.valueInModel, "the typed text in the model").toBe(typed);
    expect.soft(afterImport.valueInHostText, "the typed text in the host's text").toBe(typed);
    expect.soft(afterImport.lostEdits, "losses the page reported").toEqual([]);
    expect.soft(afterImport.loggedErrors, "errors the host logged").toEqual([]);

    const later = typed + LATER_KEYS;
    expect.soft(afterLaterKeys.fieldValue, "the field's text after the later keys").toBe(later);
    expect.soft(afterLaterKeys.valueInModel, "the later keys in the model").toBe(later);
    expect.soft(afterLaterKeys.valueInHostText, "the later keys in the host's text").toBe(later);
    expect.soft(afterLaterKeys.lostEdits, "losses reported after the later keys").toEqual([]);
    expect.soft(afterLaterKeys.loggedErrors, "errors logged after the later keys").toEqual([]);
}

describe("a peer's change while the user types into a field of a properties panel list item", () => {
    afterEach(() => {
        webview?.dispose();
        webview = undefined;
    });

    describe.each([
        NAME_FIELD,
        C7_INPUT_PARAMETER_NAME,
        C8_INPUT_MAPPING_TARGET,
        C8_TASK_HEADER_KEY,
    ])("$label", (fieldCase) => {
        it("keeps input waiting in the debounce, the focus and the later keys across a peer's change to another task", async () => {
            const observation = await playFieldInputPeerChange(fieldCase, {
                delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
            });

            expect(
                observation.beforePeerWrite.inputPending,
                "the input waits in the debounce when the peer writes",
            ).toBe(true);
            expectFieldKeptAcrossImport(observation, fieldCase);
        });

        it("keeps the focus and the later keys across a peer's change once the typed input was applied", async () => {
            const observation = await playFieldInputPeerChange(fieldCase, {
                delayAfterLastKeyMs: SETTLED_INPUT_DELAY_MS,
            });

            expect(
                observation.beforePeerWrite.inputPending,
                "nothing waits in the debounce when the peer writes",
            ).toBe(false);
            expect(
                observation.beforePeerWrite.valueInHostText,
                "the host has the typed text before the peer writes",
            ).toBe(fieldCase.startText + TYPED_KEYS);
            expectFieldKeptAcrossImport(observation, fieldCase);
        });
    });

    // The ADR's reason for the focus hold: a key meant for the field must not run a canvas shortcut.
    describe.each([NAME_FIELD, C7_INPUT_PARAMETER_NAME])(
        "a Backspace after $label came back",
        (fieldCase) => {
            const typed = fieldCase.startText + TYPED_KEYS;

            function expectBackspaceEditedTheField(observation: PanelFieldObservation): void {
                const { afterLaterKeys } = observation;
                expect.soft(afterLaterKeys.taskOnCanvas, "the task is on the canvas").toBe(true);
                expect
                    .soft(afterLaterKeys.taskInHostText, "the task is in the host's text")
                    .toBe(true);
                expect
                    .soft(afterLaterKeys.valueInHostText, "the host's text after Backspace")
                    .toBe(typed.slice(0, -1));
                expect.soft(afterLaterKeys.loggedErrors, "errors the host logged").toEqual([]);
            }

            it("edits the field and runs no canvas shortcut after one peer write", async () => {
                const observation = await playFieldInputPeerChange(fieldCase, {
                    delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
                    laterKeys: "{Backspace}",
                });

                expectBackspaceEditedTheField(observation);
            });

            // The canvas takes the focus from the page's body after a selection change, as an import makes one.
            it("edits the field and runs no canvas shortcut after a second peer write", async () => {
                const observation = await playFieldInputPeerChange(fieldCase, {
                    delayAfterLastKeyMs: PENDING_INPUT_DELAY_MS,
                    laterKeys: "{Backspace}",
                    secondPeerWrite: true,
                });

                expect
                    .soft(observation.afterSecondImport?.focus, "the focus after the second import")
                    .toContain(`#bio-properties-panel-${fieldCase.fieldId}`);
                expectBackspaceEditedTheField(observation);
            });
        },
    );

    it("keeps a list item open that has no focus in it", async () => {
        const open = await WebviewUnderTest.boot(bootstrap, { xml: C7_INPUT_PARAMETER_XML });
        webview = open;
        await selectElement(TASK_ID);
        await focusFieldByClicks(C7_INPUT_PARAMETER_NAME);
        (document.activeElement as HTMLElement).blur();

        open.host.peerWrite(renameElement(open.host.text, "Task_CheckOrder", PEER_NAME));
        await pause(SETTLE_MS);

        const afterImport = snapshot(C7_INPUT_PARAMETER_NAME, open);
        expect
            .soft(afterImport.peerNameInHostText, "the peer's name in the host's text")
            .toBe(PEER_NAME);
        expect.soft(afterImport.listItemOpen, "the list item is open after the import").toBe(true);
        expect.soft(afterImport.fieldVisible, "the field is visible after the import").toBe(true);
    });

    it("keeps the focus and the later keys in a FEEL field of a list item", async () => {
        const open = await WebviewUnderTest.boot(bootstrap, { xml: C8_INPUT_MAPPING_XML });
        webview = open;
        const { host, surface } = open;
        await selectElement(TASK_ID);
        // Opens the group and the list item; the FEEL editor sits beside the target field.
        await focusFieldByClicks(C8_INPUT_MAPPING_TARGET);
        const feelSelector = `${listItemSelector(`${TASK_ID}-input-0`)} [data-entry-id="${TASK_ID}-input-0-source"] .cm-content`;
        await userEvent.click(requireElement(feelSelector));
        await userEvent.keyboard("{End}XY");
        await pause(PENDING_INPUT_DELAY_MS);

        host.peerWrite(renameElement(host.text, "Task_CheckOrder", PEER_NAME));
        await pause(SETTLE_MS);
        const listItemOpen = requireElement(
            listItemSelector(`${TASK_ID}-input-0`),
        ).classList.contains("open");
        const focusInFeelField = document.activeElement === document.querySelector(feelSelector);
        await userEvent.keyboard(LATER_KEYS);
        await pause(SETTLE_MS);

        const sourceInHostText = /<zeebe:input source="([^"]*)"/.exec(host.text)?.[1];
        const sourceInModel = extensionValue(
            surface.get<ElementRegistry>("elementRegistry").get(TASK_ID)?.businessObject,
            "zeebe:IoMapping",
        )?.inputParameters?.[0]?.source;
        expect.soft(nameIn(host.text, "Task_CheckOrder"), "the peer's name").toBe(PEER_NAME);
        expect.soft(listItemOpen, "the list item is open after the import").toBe(true);
        expect.soft(focusInFeelField, "the FEEL field has the focus after the import").toBe(true);
        expect
            .soft(sourceInModel, "the later keys in the model")
            .toBe(`=order.carrierXY${LATER_KEYS}`);
        expect
            .soft(sourceInHostText, "the later keys in the host's text")
            .toBe(`=order.carrierXY${LATER_KEYS}`);
        expect.soft([...host.lostEdits], "losses the page reported").toEqual([]);
        expect.soft([...host.loggedErrors], "errors the host logged").toEqual([]);
    });
});
