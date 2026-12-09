import EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FlushableDebounceInput } from "@miragon/bpmn-modeler-types";

import { FlushableDebounceInputModule, PANEL_INPUT_DEBOUNCE_MS } from "./flushableDebounceInput";

function panelDebounceInput(eventBus = new EventBus()): FlushableDebounceInput {
    const [, createService] = FlushableDebounceInputModule.debounceInput;
    return (createService as (eventBus: EventBus) => FlushableDebounceInput)(eventBus);
}

/** A panel entry's input as the panel renders it, inside its `[data-entry-id]` container. */
function focusEntryInput(entryId: string, container = panelContainer()): HTMLInputElement {
    const entry = document.createElement("div");
    entry.dataset.entryId = entryId;
    const input = document.createElement("input");
    entry.append(input);
    container.append(entry);
    input.focus();
    return input;
}

function panelContainer(className = "bio-properties-panel"): HTMLElement {
    const container = document.createElement("div");
    container.className = className;
    document.body.append(container);
    return container;
}

/** The panel's own blur handler: it commits the field's value outside the debounce. */
function commitOnBlur(input: HTMLElement): string[] {
    const committed: string[] = [];
    input.addEventListener("blur", () => committed.push("blur commit"));
    return committed;
}

describe("FlushableDebounceInputModule", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        document.body.replaceChildren();
    });

    it("keeps the panel's 600 ms input delay and reports the input waiting in it", () => {
        const debounceInput = panelDebounceInput();
        const appliedNames: string[] = [];
        const setName = debounceInput((name: string) => {
            appliedNames.push(name);
        });

        setName("Approve invoice");
        vi.advanceTimersByTime(599);
        expect(debounceInput.hasPending()).toBe(true);

        vi.advanceTimersByTime(1);
        expect(appliedNames).toEqual(["Approve invoice"]);
        expect(debounceInput.hasPending()).toBe(false);
        expect(PANEL_INPUT_DEBOUNCE_MS).toBe(600);
    });

    it("gives each modeler its own service", () => {
        // didi calls a factory once per injector; a value would be shared by every modeler.
        expect(FlushableDebounceInputModule.debounceInput[0]).toBe("factory");
        const firstModeler = panelDebounceInput();
        const secondModeler = panelDebounceInput();

        firstModeler(() => {})();

        expect(firstModeler.hasPending()).toBe(true);
        expect(secondModeler.hasPending()).toBe(false);
    });

    it("names the panel's element and the focused entry as where dropped input was typed", () => {
        const eventBus = new EventBus();
        const debounceInput = panelDebounceInput(eventBus);
        const setName = debounceInput((_name: string) => {});
        eventBus.fire("propertiesPanel.updated", { element: { id: "Task_1" } });

        focusEntryInput("name");
        setName("Approve invoice");

        expect(debounceInput.cancel()).toEqual([
            { args: ["Approve invoice"], origin: { elementId: "Task_1", fieldId: "name" } },
        ]);
    });

    it("names the open pop-up's entry for input typed into the pop-up", () => {
        const eventBus = new EventBus();
        // The panel's pop-up service answers the request, which ends the event for later listeners.
        eventBus.on("propertiesPanel.openPopup", () => true);
        const debounceInput = panelDebounceInput(eventBus);
        const setScript = debounceInput((_script: string) => {});
        eventBus.fire("propertiesPanel.updated", { element: { id: "Task_1" } });
        eventBus.fire("propertiesPanel.openPopup", { entryId: "scriptValue" });

        focusEntryInput("unrelated").remove();
        setScript('print("typed")');

        expect(debounceInput.cancel()).toEqual([
            { args: ['print("typed")'], origin: { elementId: "Task_1", fieldId: "scriptValue" } },
        ]);
    });

    it("forgets the pop-up's entry once the pop-up closed", () => {
        const eventBus = new EventBus();
        const debounceInput = panelDebounceInput(eventBus);
        const setName = debounceInput((_name: string) => {});
        eventBus.fire("propertiesPanel.updated", { element: { id: "Task_1" } });
        eventBus.fire("propertiesPanel.openPopup", { entryId: "scriptValue" });
        eventBus.fire("propertiesPanelPopup.close");

        setName("Approve invoice");

        expect(debounceInput.cancel()).toEqual([
            { args: ["Approve invoice"], origin: { elementId: "Task_1", fieldId: undefined } },
        ]);
    });

    it("names no element while the panel shows several", () => {
        const eventBus = new EventBus();
        const debounceInput = panelDebounceInput(eventBus);
        const setName = debounceInput((_name: string) => {});
        eventBus.fire("propertiesPanel.updated", { element: [{ id: "Task_1" }, { id: "Task_2" }] });

        focusEntryInput("name");
        setName("Approve invoice");

        expect(debounceInput.cancel()).toEqual([
            { args: ["Approve invoice"], origin: { elementId: undefined, fieldId: "name" } },
        ]);
    });

    it.each(["bio-properties-panel", "bio-properties-panel-popup"])(
        "takes the focus out of a field in .%s without its blur commit when input is dropped",
        (className) => {
            const debounceInput = panelDebounceInput();
            const setName = debounceInput((_name: string) => {});
            const input = focusEntryInput("name", panelContainer(className));
            const committed = commitOnBlur(input);
            setName("Approve invoice");

            debounceInput.cancel();

            expect(document.activeElement).not.toBe(input);
            expect(committed).toEqual([]);
            input.focus();
            input.blur();
            expect(committed).toEqual(["blur commit"]);
        },
    );

    it("leaves the focus in the panel when nothing was dropped", () => {
        const debounceInput = panelDebounceInput();
        const input = focusEntryInput("name");

        debounceInput.cancel();

        expect(document.activeElement).toBe(input);
    });

    it("leaves a focused element outside the panel alone", () => {
        const debounceInput = panelDebounceInput();
        const setName = debounceInput((_name: string) => {});
        const outside = focusEntryInput("search", document.body);
        setName("Approve invoice");

        debounceInput.cancel();

        expect(document.activeElement).toBe(outside);
    });

    it("builds the service with the modeler, so it hears the panel's first update", () => {
        expect(FlushableDebounceInputModule.__init__).toEqual(["debounceInput"]);
    });
});
