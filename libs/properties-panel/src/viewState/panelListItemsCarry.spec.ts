import EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PanelListItemsCarry, PanelListItemsCarryModule } from "./panelListItemsCarry";

const TASK = { id: "Task_1", parent: { id: "Process_1" } };
const OTHER_TASK = { id: "Task_2", parent: { id: "Process_1" } };
const ROOT = { id: "Process_1" };

/** Draws the panel anew, as a re-import does: every list item starts closed. */
function drawItems(container: HTMLElement, ids: readonly string[]): void {
    container.innerHTML = ids
        .map(
            (id) => `
        <div class="bio-properties-panel-collapsible-entry" data-entry-id="${id}">
          <div class="bio-properties-panel-collapsible-entry-header"></div>
          <div class="bio-properties-panel-collapsible-entry-entries"></div>
        </div>`,
        )
        .join("");
    for (const entry of container.querySelectorAll(".bio-properties-panel-collapsible-entry")) {
        entry
            .querySelector(":scope > .bio-properties-panel-collapsible-entry-header")!
            .addEventListener("click", () => entry.classList.toggle("open"));
    }
}

function isOpen(container: HTMLElement, id: string): boolean {
    return !!container.querySelector(`[data-entry-id="${id}"]`)?.classList.contains("open");
}

describe("the panel's open list items across an import", () => {
    let eventBus: EventBus;
    let container: HTMLElement;

    beforeEach(() => {
        vi.useFakeTimers();
        eventBus = new EventBus();
        container = document.createElement("div");
        document.body.append(container);
        const renderer = {
            _layoutConfig: undefined,
            _container: container,
            _render: () => {},
            _destroy: () => {},
        };
        new PanelListItemsCarry(eventBus, renderer);
        drawItems(container, ["Task_1-input-0", "Task_1-input-1"]);
        eventBus.fire("propertiesPanel.updated", { element: TASK });
        container
            .querySelector<HTMLElement>(
                '[data-entry-id="Task_1-input-1"] > .bio-properties-panel-collapsible-entry-header',
            )!
            .click();
    });

    afterEach(() => {
        eventBus.fire("diagram.destroy");
        vi.useRealTimers();
        container.remove();
    });

    /** An import as bpmn-js and the view restore run it, showing `shown` after the root. */
    function reimport(shown: unknown = TASK): void {
        eventBus.fire("diagram.clear");
        drawItems(container, ["Task_1-input-0", "Task_1-input-1"]);
        eventBus.fire("import.done", {});
        eventBus.fire("propertiesPanel.updated", { element: ROOT });
        eventBus.fire("propertiesPanel.updated", { element: shown });
    }

    it("opens again the list items that were open once the panel drew the same element", () => {
        reimport();
        expect(isOpen(container, "Task_1-input-1"), "the panel draws the update later").toBe(false);

        vi.advanceTimersByTime(0);

        expect(isOpen(container, "Task_1-input-1")).toBe(true);
        expect(isOpen(container, "Task_1-input-0")).toBe(false);
    });

    it("leaves them closed when the panel shows another element after the import", () => {
        reimport(OTHER_TASK);
        eventBus.fire("propertiesPanel.updated", { element: TASK });
        vi.advanceTimersByTime(0);

        expect(isOpen(container, "Task_1-input-1")).toBe(false);
    });

    it("waits for the import to end: an update during it still shows the old diagram", () => {
        eventBus.fire("diagram.clear");
        eventBus.fire("propertiesPanel.updated", { element: OTHER_TASK });
        drawItems(container, ["Task_1-input-0", "Task_1-input-1"]);
        eventBus.fire("import.done", {});
        eventBus.fire("propertiesPanel.updated", { element: TASK });
        vi.advanceTimersByTime(0);

        expect(isOpen(container, "Task_1-input-1")).toBe(true);
    });

    it("keeps them across a second import that clears before they were opened again", () => {
        reimport();
        reimport();
        vi.advanceTimersByTime(0);

        expect(isOpen(container, "Task_1-input-1")).toBe(true);
    });

    it("opens nothing after a later selection of the element", () => {
        reimport();
        vi.advanceTimersByTime(0);
        drawItems(container, ["Task_1-input-0", "Task_1-input-1"]);
        eventBus.fire("propertiesPanel.updated", { element: OTHER_TASK });
        eventBus.fire("propertiesPanel.updated", { element: TASK });
        vi.advanceTimersByTime(0);

        expect(isOpen(container, "Task_1-input-1")).toBe(false);
    });

    it("keeps nothing for a panel that showed several elements", () => {
        eventBus.fire("propertiesPanel.updated", { element: [TASK, OTHER_TASK] });
        reimport();
        vi.advanceTimersByTime(0);

        expect(isOpen(container, "Task_1-input-1")).toBe(false);
    });

    it("keeps the list items of the first root, which the panel draws without an update", () => {
        const firstBus = new EventBus();
        const firstPanel = document.createElement("div");
        document.body.append(firstPanel);
        new PanelListItemsCarry(firstBus, {
            _layoutConfig: undefined,
            _container: firstPanel,
            _render: () => {},
            _destroy: () => {},
        });
        firstBus.fire("root.added", { element: { id: "__implicitroot", isImplicit: true } });
        firstBus.fire("root.added", { element: ROOT });
        drawItems(firstPanel, ["Process_1-input-0"]);
        firstPanel
            .querySelector<HTMLElement>(".bio-properties-panel-collapsible-entry-header")!
            .click();

        firstBus.fire("diagram.clear");
        drawItems(firstPanel, ["Process_1-input-0"]);
        firstBus.fire("import.done", {});
        firstBus.fire("propertiesPanel.updated", { element: ROOT });
        vi.advanceTimersByTime(0);

        expect(isOpen(firstPanel, "Process_1-input-0")).toBe(true);
        firstPanel.remove();
    });

    it("opens nothing once the diagram is destroyed", () => {
        reimport();
        eventBus.fire("diagram.destroy");
        vi.advanceTimersByTime(0);

        expect(isOpen(container, "Task_1-input-1")).toBe(false);
    });

    it("is a module that starts with the panel", () => {
        expect(PanelListItemsCarryModule.__init__).toEqual(["propertiesPanelListItemsCarry"]);
        expect(PanelListItemsCarryModule.propertiesPanelListItemsCarry).toEqual([
            "type",
            PanelListItemsCarry,
        ]);
    });
});
