import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../scripts/perf/largeBpmnModel.mjs";
import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    completeLabelEditing,
    labelEditorIsOpen,
    selectElement,
    typeIntoLabelEditor,
} from "../testing/editorGestures";
import { peerWrites } from "../testing/peerChange";
import {
    bpmnJsSerialization,
    foreignSerialization,
    nameIn,
    removeElement,
    renameElement,
} from "../testing/peerEdits";
import { pause, SYNC_QUIET_MS, SYNC_WAIT } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

const C7_WITH_FLOW_NAME_XML = renameElement(C7_ORDER_PROCESS_XML, "Flow_ToShip", "Order valid");
const C7_WITH_NAMED_FLOW_XML = C7_WITH_FLOW_NAME_XML.replace(
    '<di:waypoint x="400" y="200" />\n      </bpmndi:BPMNEdge>',
    '<di:waypoint x="400" y="200" />\n        <bpmndi:BPMNLabel>\n          <dc:Bounds x="342" y="182" width="56" height="14" />\n        </bpmndi:BPMNLabel>\n      </bpmndi:BPMNEdge>',
);
if (C7_WITH_NAMED_FLOW_XML === C7_WITH_FLOW_NAME_XML) {
    throw new Error("The fixture's Flow_ToShip waypoints changed; place its label anew");
}

interface Scenario {
    readonly variant: string;
    readonly xml: string;
    /** The element whose label is double-clicked; a label has the id `<elementId>_label`. */
    readonly editedElementId: string;
    /** Clicked before the double click, so the element stays selected while its label is edited. */
    readonly selectFirst?: boolean;
    readonly typed: string;
    /** The element the peer renames, and its new name. */
    readonly peerRenamed: { readonly elementId: string; readonly name: string };
    /** How the peer writes the renamed text; as our modeler formats it when absent. */
    readonly peerSerialization?: (text: string) => Promise<string>;
}

const SHIP_ORDER_EDITED_CHECK_ORDER_RENAMED = {
    xml: C7_ORDER_PROCESS_XML,
    editedElementId: "Task_ShipOrder",
    typed: "Dispatch parcel",
    peerRenamed: { elementId: "Task_CheckOrder", name: "Verify order" },
};

const SCENARIOS = {
    a: {
        variant: "(a) editing Task_ShipOrder, the peer renames Task_CheckOrder",
        ...SHIP_ORDER_EDITED_CHECK_ORDER_RENAMED,
    },
    // diagram-js toggles a selected element off on click (SelectionBehavior.js:110), so
    // a double click on an unselected element opens the editor with nothing selected.
    aSelected: {
        variant: "(a-selected) as (a), with Task_ShipOrder selected",
        ...SHIP_ORDER_EDITED_CHECK_ORDER_RENAMED,
        selectFirst: true,
    },
    b: {
        variant: "(b) editing Task_CheckOrder, the peer renames Task_CheckOrder",
        ...SHIP_ORDER_EDITED_CHECK_ORDER_RENAMED,
        editedElementId: "Task_CheckOrder",
        typed: "Approve order",
    },
    bSelected: {
        variant: "(b-selected) as (b), with Task_CheckOrder selected",
        ...SHIP_ORDER_EDITED_CHECK_ORDER_RENAMED,
        editedElementId: "Task_CheckOrder",
        typed: "Approve order",
        selectFirst: true,
    },
    c: {
        variant: "(c) editing the label of Flow_ToShip, the peer renames Task_CheckOrder",
        ...SHIP_ORDER_EDITED_CHECK_ORDER_RENAMED,
        xml: C7_WITH_NAMED_FLOW_XML,
        editedElementId: "Flow_ToShip_label",
        typed: "Order approved",
    },
    d: {
        variant:
            "(d) editing Task_ShipOrder, the peer renames Task_CheckOrder and writes without the Camunda moddle",
        ...SHIP_ORDER_EDITED_CHECK_ORDER_RENAMED,
        peerSerialization: foreignSerialization,
    },
    d500BpmnJs: {
        variant:
            "(d500-bpmn-js) 500-node C7 model: editing svc_0_1, the peer renames user_0_2 through a bpmn-js Modeler without the Camunda moddle",
        xml: generateLargeC7Model(largeModelPresets[500]).xml,
        editedElementId: "svc_0_1",
        typed: "Dispatch parcel",
        peerRenamed: { elementId: "user_0_2", name: "Approve item 0/2" },
        peerSerialization: bpmnJsSerialization,
    },
} satisfies Record<string, Scenario>;

function directEditingText(): string | undefined {
    return document.querySelector(".djs-direct-editing-content")?.textContent ?? undefined;
}

let webview: WebviewUnderTest | undefined;

async function bootAndOpenLabelEditor(scenario: Scenario): Promise<WebviewUnderTest> {
    webview = await WebviewUnderTest.boot(bootstrap, { xml: scenario.xml });
    if (scenario.selectFirst) await selectElement(scenario.editedElementId);
    await typeIntoLabelEditor(scenario.editedElementId, scenario.typed);
    expect(labelEditorIsOpen()).toBe(true);
    expect(directEditingText()).toBe(scenario.typed);
    return webview;
}

/** Writes the scenario's peer rename and resolves with the peer's text once it is on the canvas. */
async function peerRenamesAndIsImported(
    open: WebviewUnderTest,
    scenario: Scenario,
): Promise<string> {
    const { elementId, name } = scenario.peerRenamed;
    const renamed = renameElement(open.host.text, elementId, name);
    const peerText = scenario.peerSerialization
        ? await scenario.peerSerialization(renamed)
        : renamed;
    await peerWrites(open, peerText);
    const element = open.surface.get<ElementRegistry>("elementRegistry").get(elementId);
    expect(element?.businessObject?.name).toBe(name);
    return peerText;
}

function droppedInputWarnings(open: WebviewUnderTest): readonly string[] {
    return open.host.loggedWarnings.filter((line) => line.startsWith("Dropped "));
}

function syncSummaries(open: WebviewUnderTest, peerText: string) {
    return open.host.syncs.map((sync) => ({
        outcome: sync.outcome,
        documentRevision: sync.documentRevision,
        identicalToPeerText: sync.content === peerText,
    }));
}

describe("an open label editor when a peer's change arrives", () => {
    afterEach(() => {
        webview?.dispose();
        webview = undefined;
    });

    it("writes nothing back after a peer's change while no label editor is open", async () => {
        const scenario = SCENARIOS.a;
        webview = await WebviewUnderTest.boot(bootstrap, { xml: scenario.xml });
        const commandStackChanges: string[] = [];
        webview.surface
            .get<EventBus>("eventBus")
            .on("commandStack.changed", (event: { trigger?: string }) => {
                commandStackChanges.push(event.trigger ?? "?");
            });

        const peerText = await peerRenamesAndIsImported(webview, scenario);
        await pause(SYNC_QUIET_MS);

        expect(commandStackChanges).toEqual([]);
        expect(syncSummaries(webview, peerText)).toEqual([]);
        expect(webview.unhandledPageErrors()).toEqual([]);
    });

    it("hands a label typed into the label editor of Flow_ToShip to the host", async () => {
        const scenario = SCENARIOS.c;
        const open = await bootAndOpenLabelEditor(scenario);

        await completeLabelEditing();

        await vi.waitFor(
            () => expect(open.host.text).toContain(`name="${scenario.typed}"`),
            SYNC_WAIT,
        );
        expect(open.unhandledPageErrors()).toEqual([]);
    });

    describe.each([SCENARIOS.a, SCENARIOS.c, SCENARIOS.d])("$variant", (scenario) => {
        it("keeps the open label editor and its typed text across a peer's change to another element", async () => {
            const open = await bootAndOpenLabelEditor(scenario);

            await peerRenamesAndIsImported(open, scenario);

            expect({
                editorOpen: labelEditorIsOpen(),
                editorText: directEditingText(),
                lostEdits: open.host.lostEdits,
            }).toEqual({
                editorOpen: true,
                editorText: scenario.typed,
                lostEdits: [],
            });
            await completeLabelEditing();
            await vi.waitFor(
                () => expect(open.host.text).toContain(`name="${scenario.typed}"`),
                SYNC_WAIT,
            );
            expect(open.host.text).toContain(`name="${scenario.peerRenamed.name}"`);
        });
    });

    it("reports no loss when a language switch re-imports while a label editor is open", async () => {
        const scenario = SCENARIOS.a;
        const open = await bootAndOpenLabelEditor(scenario);
        let reimported = false;
        open.surface.get<EventBus>("eventBus").on("import.done", () => {
            reimported = true;
        });

        open.host.changeLanguage("de");
        await vi.waitFor(() => expect(reimported).toBe(true), SYNC_WAIT);
        await vi.waitFor(() => expect(labelEditorIsOpen()).toBe(true), SYNC_WAIT);

        expect({
            editorText: directEditingText(),
            lostEdits: open.host.lostEdits,
            warnings: droppedInputWarnings(open),
        }).toEqual({ editorText: scenario.typed, lostEdits: [], warnings: [] });
    });

    describe(SCENARIOS.aSelected.variant, () => {
        it("keeps a Backspace typed after a peer's change out of the canvas, so the edited element stays", async () => {
            const scenario = SCENARIOS.aSelected;
            const open = await bootAndOpenLabelEditor(scenario);
            const registry = open.surface.get<ElementRegistry>("elementRegistry");
            await peerRenamesAndIsImported(open, scenario);

            await userEvent.keyboard("{Backspace}");
            await pause(SYNC_QUIET_MS);

            expect({
                onCanvas: registry.get(scenario.editedElementId) !== undefined,
                inHostText: open.host.text.includes(`id="${scenario.editedElementId}"`),
            }).toEqual({ onCanvas: true, inHostText: true });
        });
    });

    describe(SCENARIOS.a.variant, () => {
        it("commits the reopened label editor as one normal edit", async () => {
            const scenario = SCENARIOS.a;
            const open = await bootAndOpenLabelEditor(scenario);
            await peerRenamesAndIsImported(open, scenario);

            await completeLabelEditing();

            await vi.waitFor(() => expect(open.host.syncs).toHaveLength(1), SYNC_WAIT);
            await pause(SYNC_QUIET_MS);
            expect(open.host.syncs.map((sync) => sync.outcome)).toEqual(["accepted"]);
            expect(open.host.lostEdits).toEqual([]);
            expect(nameIn(open.host.text, scenario.editedElementId)).toBe(scenario.typed);
            expect(nameIn(open.host.text, scenario.peerRenamed.elementId)).toBe(
                scenario.peerRenamed.name,
            );
        });
    });

    describe(SCENARIOS.bSelected.variant, () => {
        it("a peer renames the element whose label I type: the page reports one loss that names the element", async () => {
            const scenario = SCENARIOS.bSelected;
            const open = await bootAndOpenLabelEditor(scenario);

            await peerRenamesAndIsImported(open, scenario);
            await vi.waitFor(() => expect(open.host.lostEdits).toHaveLength(1), SYNC_WAIT);
            await pause(SYNC_QUIET_MS);

            expect(open.host.lostEdits).toEqual([
                {
                    edit: "labelEdit",
                    reason: "outsideChange",
                    elementId: scenario.editedElementId,
                    elementName: "Check order",
                    text: scenario.typed,
                },
            ]);
        });

        it("drops the label typed on the element the peer renamed, keeps the peer's name and keeps later keys off the canvas", async () => {
            const scenario = SCENARIOS.bSelected;
            const open = await bootAndOpenLabelEditor(scenario);
            const registry = open.surface.get<ElementRegistry>("elementRegistry");

            const peerText = await peerRenamesAndIsImported(open, scenario);
            await userEvent.keyboard("{Backspace}");
            await pause(SYNC_QUIET_MS);

            expect({
                editorOpen: labelEditorIsOpen(),
                onCanvas: registry.get(scenario.editedElementId)?.businessObject?.name,
                inHostText: nameIn(open.host.text, scenario.editedElementId),
                typedAnywhere: open.host.text.includes(scenario.typed),
                syncs: syncSummaries(open, peerText),
                warnings: droppedInputWarnings(open),
            }).toEqual({
                editorOpen: false,
                onCanvas: scenario.peerRenamed.name,
                inHostText: scenario.peerRenamed.name,
                typedAnywhere: false,
                syncs: [],
                warnings: [
                    `Dropped "${scenario.typed}" typed into the label of ${scenario.editedElementId}: the re-imported diagram changed that label`,
                ],
            });
        });
    });

    describe("(e) editing Task_ShipOrder, the peer removes Task_ShipOrder", () => {
        it("closes the label editor and commits nothing when the peer removes the edited element", async () => {
            const scenario = { ...SCENARIOS.a, selectFirst: true };
            const open = await bootAndOpenLabelEditor(scenario);
            const registry = open.surface.get<ElementRegistry>("elementRegistry");

            const peerText = await removeElement(open.host.text, scenario.editedElementId);
            await peerWrites(open, peerText);
            await userEvent.keyboard("{Backspace}");
            await pause(SYNC_QUIET_MS);

            expect({
                editorOpen: labelEditorIsOpen(),
                onCanvas: registry.get(scenario.editedElementId) !== undefined,
                typedAnywhere: open.host.text.includes(scenario.typed),
                syncs: syncSummaries(open, peerText),
                warnings: droppedInputWarnings(open),
                lostEdits: open.host.lostEdits,
            }).toEqual({
                editorOpen: false,
                onCanvas: false,
                typedAnywhere: false,
                syncs: [],
                warnings: [
                    `Dropped "${scenario.typed}" typed into the label of ${scenario.editedElementId}: the re-imported diagram no longer has ${scenario.editedElementId}`,
                ],
                // Named as the user saw it: the element is gone from the re-imported diagram.
                lostEdits: [
                    {
                        edit: "labelEdit",
                        reason: "outsideChange",
                        elementId: scenario.editedElementId,
                        elementName: "Ship order",
                        text: scenario.typed,
                    },
                ],
            });
        });
    });

    describe.each([SCENARIOS.a, SCENARIOS.b, SCENARIOS.c, SCENARIOS.d, SCENARIOS.d500BpmnJs])(
        "$variant",
        (scenario) => {
            it("writes nothing back after a peer's change that arrived while a label editor was open", async () => {
                const open = await bootAndOpenLabelEditor(scenario);

                const peerText = await peerRenamesAndIsImported(open, scenario);
                await pause(SYNC_QUIET_MS);

                expect(syncSummaries(open, peerText)).toEqual([]);
            });
        },
    );
});
