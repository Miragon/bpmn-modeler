import { EDITING_LOCK_CHANGED } from "@miragon/bpmn-modeler-types/domain";
import EventBus from "diagram-js/lib/core/EventBus";
import { describe, expect, it, onTestFinished } from "vitest";

import { PanelViewMemory } from "./panelViewMemory";

/** A panel with one list item, open or closed, and a field in it. */
function drawPanel({ open }: { open: boolean }): HTMLElement {
    const container = document.createElement("div");
    container.tabIndex = -1;
    container.innerHTML = `
      <div data-group-id="group-listeners">
        <div class="bio-properties-panel-collapsible-entry${open ? " open" : ""}" data-entry-id="listener-0">
          <div class="bio-properties-panel-collapsible-entry-header">
            <button type="button" class="bio-properties-panel-arrow"></button>
          </div>
          <input id="bio-properties-panel-listener-0-class" />
        </div>
      </div>`;
    document.body.append(container);
    onTestFinished(() => container.remove());
    return container;
}

function memoryOn(container: HTMLElement) {
    const eventBus = new EventBus();
    const memory = new PanelViewMemory(eventBus, container);
    // What the renderer does after a failed import: it draws the root, without the items.
    eventBus.on("import.done", ({ error }: { error?: unknown }) => {
        if (error) container.innerHTML = "";
    });
    return { eventBus, memory };
}

describe("PanelViewMemory", () => {
    it("keeps the view from before a failed import for the lock change it causes", () => {
        const container = drawPanel({ open: true });
        container.querySelector<HTMLElement>(".bio-properties-panel-arrow")!.focus();
        const { eventBus, memory } = memoryOn(container);

        eventBus.fire("import.done", { error: new Error("unreadable") });
        eventBus.fire(EDITING_LOCK_CHANGED, { locked: true });

        expect(memory.takeViewBeforeLockChange()).toEqual({
            openEntryIds: ["listener-0"],
            focusTargets: [
                '.bio-properties-panel-collapsible-entry[data-entry-id="listener-0"] > .bio-properties-panel-collapsible-entry-header > .bio-properties-panel-arrow',
                '[data-group-id="group-listeners"] > .bio-properties-panel-group-header .bio-properties-panel-arrow',
            ],
        });
    });

    it.each([
        { name: "a successful import", event: "import.done", payload: { error: null } },
        { name: "a selection", event: "selection.changed", payload: {} },
    ])("forgets the view from before a failed import after $name", ({ event, payload }) => {
        const container = drawPanel({ open: true });
        const { eventBus, memory } = memoryOn(container);
        eventBus.fire("import.done", { error: new Error("unreadable") });

        eventBus.fire(event, payload);
        eventBus.fire(EDITING_LOCK_CHANGED, { locked: true });

        expect(memory.takeViewBeforeLockChange().openEntryIds).toEqual([]);
    });

    it("takes no focus back that left the panel after the failed import", () => {
        const container = drawPanel({ open: true });
        container.querySelector<HTMLElement>("input")!.focus();
        const { eventBus, memory } = memoryOn(container);
        const canvas = document.createElement("button");
        document.body.append(canvas);
        onTestFinished(() => canvas.remove());

        eventBus.fire("import.done", { error: new Error("unreadable") });
        canvas.focus();
        eventBus.fire(EDITING_LOCK_CHANGED, { locked: true });

        expect(memory.takeViewBeforeLockChange()).toEqual({
            openEntryIds: ["listener-0"],
            focusTargets: [],
        });
    });

    it("reads the view at a lock change that no failed import preceded, once", () => {
        const container = drawPanel({ open: true });
        const { eventBus, memory } = memoryOn(container);

        eventBus.fire(EDITING_LOCK_CHANGED, { locked: true });
        const first = memory.takeViewBeforeLockChange();
        container.querySelector(".open")!.classList.remove("open");

        expect(first.openEntryIds).toEqual(["listener-0"]);
        expect(memory.takeViewBeforeLockChange().openEntryIds).toEqual([]);
    });
});
