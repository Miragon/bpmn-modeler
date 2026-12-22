import "../../styles/default.css";

import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import type Selection from "diagram-js/lib/features/selection/Selection";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { createModeler } from "../../composition/createModeler";
import type { BpmnModelerHandle } from "../../modeler/port/publicApi";
import { mountWithPanel, removeMounts, settleObserver } from "../../testing/surfaceMount";
import { editingLockOf } from "./editingLock";

const SEARCH_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:task id="Task_CheckOrder" name="Check order" />
    <bpmn:task id="Task_CheckStock" name="Check stock" />
    <bpmn:task id="Task_Ship" name="Ship" />
    <bpmn:subProcess id="Sub_1" name="Pack">
      <bpmn:task id="Inner_1" name="Wrap" />
    </bpmn:subProcess>
    <bpmn:subProcess id="Sub_2" name="Label">
      <bpmn:task id="Inner_2" name="Print" />
    </bpmn:subProcess>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_CheckOrder_di" bpmnElement="Task_CheckOrder"><dc:Bounds x="100" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_CheckStock_di" bpmnElement="Task_CheckStock"><dc:Bounds x="100" y="1200" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Ship_di" bpmnElement="Task_Ship"><dc:Bounds x="1600" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_1_di" bpmnElement="Sub_1" isExpanded="false"><dc:Bounds x="1600" y="1200" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_2_di" bpmnElement="Sub_2" isExpanded="false"><dc:Bounds x="1600" y="600" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="BPMNDiagram_2">
    <bpmndi:BPMNPlane id="BPMNPlane_2" bpmnElement="Sub_1">
      <bpmndi:BPMNShape id="Inner_1_di" bpmnElement="Inner_1"><dc:Bounds x="100" y="80" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="BPMNDiagram_3">
    <bpmndi:BPMNPlane id="BPMNPlane_3" bpmnElement="Sub_2">
      <bpmndi:BPMNShape id="Inner_2_di" bpmnElement="Inner_2"><dc:Bounds x="100" y="80" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

function changed(xml: string, pattern: RegExp | string, replacement: string): string {
    const result = xml.replace(pattern, replacement);
    if (result === xml) {
        throw new Error(`The fixture no longer matches ${String(pattern)}`);
    }
    return result;
}

const SHIP_RENAMED_XML = changed(SEARCH_XML, 'name="Ship"', 'name="Check shipment"');
const STOCK_RENAMED_XML = changed(SEARCH_XML, 'name="Check stock"', 'name="Check stock level"');
const WITHOUT_CHECK_STOCK_XML = changed(
    changed(SEARCH_XML, /\s*<bpmn:task id="Task_CheckStock"[^>]*\/>/, ""),
    /\s*<bpmndi:BPMNShape id="Task_CheckStock_di"[\s\S]*?<\/bpmndi:BPMNShape>/,
    "",
);
const WITHOUT_SUB_XML = changed(
    changed(
        changed(SEARCH_XML, /\s*<bpmn:subProcess id="Sub_1"[\s\S]*?<\/bpmn:subProcess>/, ""),
        /\s*<bpmndi:BPMNShape id="Sub_1_di"[\s\S]*?<\/bpmndi:BPMNShape>/,
        "",
    ),
    /\s*<bpmndi:BPMNDiagram id="BPMNDiagram_2">[\s\S]*?<\/bpmndi:BPMNDiagram>/,
    "",
);

interface DirectEditing {
    activate(element: object): boolean;
    isActive(element?: object): boolean;
}

function searchInput(): HTMLInputElement {
    const input = document.querySelector<HTMLInputElement>(".djs-search-input input");
    if (!input) throw new Error("No search input");
    return input;
}

function searchPadIsOpen(): boolean {
    return document.querySelector(".djs-search-container")?.classList.contains("open") ?? false;
}

function resultIds(): string[] {
    return [...document.querySelectorAll(".djs-search-result")].map(
        (result) => result.getAttribute("data-result-id") ?? "",
    );
}

function currentResultId(): string | null {
    return (
        document.querySelector(".djs-search-result-selected")?.getAttribute("data-result-id") ??
        null
    );
}

class Session {
    readonly warnings: string[] = [];

    readonly errors: unknown[] = [];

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
        await this.modeler.loadDiagram(SEARCH_XML);
        await settleObserver();
        return this;
    }

    service<S>(name: string): S {
        return this.modeler.getService<S>(name);
    }

    canvas(): Canvas {
        return this.service<Canvas>("canvas");
    }

    async search(query: string): Promise<void> {
        this.service<{ trigger(action: string): void }>("editorActions").trigger("find");
        await userEvent.type(searchInput(), query);
    }

    /** The selected ids; a removed element the selection still holds shows as `stale:<id>`. */
    selected(): string[] {
        const registry = this.service<ElementRegistry>("elementRegistry");
        return this.service<Selection>("selection")
            .get()
            .map((element) =>
                registry.get(element.id) === element ? element.id : `stale:${element.id}`,
            );
    }

    rootId(): string {
        return this.canvas().getRootElement().id;
    }

    viewbox(): { x: number; y: number; scale: number } {
        const { x, y, scale } = this.canvas().viewbox();
        return { x: Math.round(x), y: Math.round(y), scale };
    }
}

let session: Session | undefined;

async function openSession(): Promise<Session> {
    session = await new Session().open();
    return session;
}

// A pointer an earlier spec file left over the results preselects the one under it.
beforeEach(() => userEvent.unhover(document.body));

afterEach(() => {
    try {
        session?.modeler.destroy();
    } finally {
        session = undefined;
        removeMounts();
    }
});

describe("an open search pad across reloadDiagram", () => {
    it("searches the re-imported diagram and stays open with the query and the focus", async () => {
        const open = await openSession();
        await open.search("Check");

        await open.modeler.reloadDiagram(SHIP_RENAMED_XML);

        expect({
            open: searchPadIsOpen(),
            focused: document.activeElement === searchInput(),
            query: searchInput().value,
            results: resultIds().sort(),
            current: currentResultId(),
            selected: open.selected(),
            errors: open.errors,
            warnings: open.warnings,
        }).toEqual({
            open: true,
            focused: true,
            query: "Check",
            results: ["Task_CheckOrder", "Task_CheckStock", "Task_Ship"],
            current: "Task_CheckOrder",
            selected: ["Task_CheckOrder"],
            errors: [],
            warnings: [],
        });
    });

    it("keeps the result the user arrowed to, and Enter selects it in the re-imported diagram", async () => {
        const open = await openSession();
        await open.search("Check");
        await userEvent.keyboard("{ArrowDown}");
        expect(currentResultId()).toBe("Task_CheckStock");

        await open.modeler.reloadDiagram(SHIP_RENAMED_XML);
        expect({ current: currentResultId(), selected: open.selected() }).toEqual({
            current: "Task_CheckStock",
            selected: ["Task_CheckStock"],
        });

        await userEvent.keyboard("{Enter}");
        expect({ open: searchPadIsOpen(), selected: open.selected() }).toEqual({
            open: false,
            selected: ["Task_CheckStock"],
        });
    });

    it("moves to the first result when the peer removed the one the user arrowed to", async () => {
        const open = await openSession();
        await open.search("Check");
        await userEvent.keyboard("{ArrowDown}");

        await open.modeler.reloadDiagram(WITHOUT_CHECK_STOCK_XML);

        expect({
            results: resultIds(),
            current: currentResultId(),
            selected: open.selected(),
        }).toEqual({
            results: ["Task_CheckOrder"],
            current: "Task_CheckOrder",
            selected: ["Task_CheckOrder"],
        });
    });

    it.each([
        { peer: "renamed a task", xml: SHIP_RENAMED_XML, selected: ["Task_Ship", "Sub_1"] },
        { peer: "removed a selected element", xml: WITHOUT_SUB_XML, selected: ["Task_Ship"] },
    ])(
        "returns on Escape to the selection and viewbox from before the search when the peer $peer",
        async ({ xml, selected }) => {
            const open = await openSession();
            open.modeler.selection.selectElementsByIds(["Task_Ship", "Sub_1"]);
            open.canvas().viewbox({ x: 1400, y: 900, width: 500, height: 400 });
            const before = open.viewbox();
            await open.search("Check");
            expect(open.viewbox()).not.toEqual(before);

            await open.modeler.reloadDiagram(xml);
            await userEvent.keyboard("{Escape}");

            expect({
                open: searchPadIsOpen(),
                selected: open.selected(),
                viewbox: open.viewbox(),
                rootId: open.rootId(),
                errors: open.errors,
            }).toEqual({
                open: false,
                selected,
                viewbox: before,
                rootId: "Process_1",
                errors: [],
            });
        },
    );

    it.each([
        { peer: "renamed a task", xml: SHIP_RENAMED_XML, rootId: "Sub_1_plane" },
        { peer: "removed it", xml: WITHOUT_SUB_XML, rootId: "Process_1" },
    ])(
        "returns on Escape from a drill-down to its plane, or to the top-level one when the peer $peer",
        async ({ xml, rootId }) => {
            const open = await openSession();
            open.modeler.rootElement.setRootElementById("Sub_1_plane");
            await open.search("Check");
            expect(open.rootId()).toBe("Process_1");

            await open.modeler.reloadDiagram(xml);
            await userEvent.keyboard("{Escape}");

            expect({ open: searchPadIsOpen(), rootId: open.rootId(), errors: open.errors }).toEqual(
                { open: false, rootId, errors: [] },
            );
        },
    );

    it("returns on Escape to the top-level plane, not to the old viewbox, when the peer removed the drill-down the search left", async () => {
        const open = await openSession();
        open.modeler.rootElement.setRootElementById("Sub_1_plane");
        open.canvas().viewbox({ x: -900, y: -700, width: 500, height: 400 });
        const drilledDown = open.viewbox();
        await open.search("Print");
        expect(open.rootId()).toBe("Sub_2_plane");

        await open.modeler.reloadDiagram(WITHOUT_SUB_XML);
        await userEvent.keyboard("{Escape}");

        expect({
            open: searchPadIsOpen(),
            rootId: open.rootId(),
            onTheDrillDownsViewbox: open.viewbox().x === drilledDown.x,
            errors: open.errors,
        }).toEqual({ open: false, rootId: "Process_1", onTheDrillDownsViewbox: false, errors: [] });
    });

    it("searches the diagram a re-import drew before it failed, and Escape returns to the selection from before the search", async () => {
        const open = await openSession();
        open.modeler.selection.selectElementsByIds(["Task_Ship"]);
        await open.search("Check");
        open.service<EventBus>("eventBus").once("import.render.complete", () => {
            throw new Error("import failed after drawing");
        });

        await expect(open.modeler.reloadDiagram(SHIP_RENAMED_XML)).rejects.toThrow(
            "import failed after drawing",
        );
        expect({
            open: searchPadIsOpen(),
            query: searchInput().value,
            results: resultIds().sort(),
            current: currentResultId(),
        }).toEqual({
            open: true,
            query: "Check",
            results: ["Task_CheckOrder", "Task_CheckStock", "Task_Ship"],
            current: "Task_CheckOrder",
        });

        await userEvent.keyboard("{Escape}");
        expect({ open: searchPadIsOpen(), selected: open.selected() }).toEqual({
            open: false,
            selected: ["Task_Ship"],
        });
    });
});

describe("an open search pad and a label editor across reloadDiagram", () => {
    it("reopens the label editor after the pad's preselect, which would complete it", async () => {
        const open = await openSession();
        await open.search("Check");
        const registry = open.service<ElementRegistry>("elementRegistry");
        const directEditing = open.service<DirectEditing>("directEditing");
        directEditing.activate(registry.get("Task_Ship")!);

        await open.modeler.reloadDiagram(STOCK_RENAMED_XML);

        expect({
            editing: directEditing.isActive(registry.get("Task_Ship")!),
            open: searchPadIsOpen(),
            results: resultIds().sort(),
            warnings: open.warnings,
        }).toEqual({
            editing: true,
            open: true,
            results: ["Task_CheckOrder", "Task_CheckStock"],
            warnings: [],
        });
    });
});

describe("an open search pad under the editing lock", () => {
    it("keeps its results and finds on, since a search edits nothing", async () => {
        const open = await openSession();
        await open.search("Check");

        editingLockOf(open.modeler)!.lock("documentUnreadable");
        await userEvent.keyboard("{ArrowDown}");

        await vi.waitFor(() =>
            expect({
                open: searchPadIsOpen(),
                results: resultIds(),
                current: currentResultId(),
                selected: open.selected(),
            }).toEqual({
                open: true,
                results: ["Task_CheckOrder", "Task_CheckStock"],
                current: "Task_CheckStock",
                selected: ["Task_CheckStock"],
            }),
        );
    });
});

describe("an open search pad across a document replace", () => {
    it.each([
        {
            entry: "loadDiagram",
            replace: (modeler: BpmnModelerHandle) => modeler.loadDiagram(SHIP_RENAMED_XML),
        },
        { entry: "newDiagram", replace: (modeler: BpmnModelerHandle) => modeler.newDiagram() },
    ])(
        "leaves it open without results on $entry, so Enter and Escape reach no removed element",
        async ({ replace }) => {
            const open = await openSession();
            await open.search("Check");

            await replace(open.modeler);
            expect({ open: searchPadIsOpen(), results: resultIds() }).toEqual({
                open: true,
                results: [],
            });
            await userEvent.keyboard("{Enter}");

            expect({
                open: searchPadIsOpen(),
                selected: open.selected(),
                errors: open.errors,
            }).toEqual({ open: false, selected: [], errors: [] });
        },
    );

    it("closes on Escape after loadDiagram without restoring the replaced document's view", async () => {
        const open = await openSession();
        open.modeler.rootElement.setRootElementById("Sub_1_plane");
        await open.search("Check");

        await open.modeler.loadDiagram(SHIP_RENAMED_XML);
        await userEvent.keyboard("{Escape}");

        expect({ open: searchPadIsOpen(), selected: open.selected() }).toEqual({
            open: false,
            selected: [],
        });
    });
});
