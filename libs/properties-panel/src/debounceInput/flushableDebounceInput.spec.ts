import EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FlushableDebounceInput } from "@miragon/bpmn-modeler-types";

import { FlushableDebounceInputModule, PANEL_INPUT_DEBOUNCE_MS } from "./flushableDebounceInput";

const eventBuses: EventBus[] = [];

function panelDebounceInput(eventBus = new EventBus()): FlushableDebounceInput {
    eventBuses.push(eventBus);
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

function enterText(input: HTMLInputElement, text: string): void {
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** A FEEL entry's CodeMirror editor: a focusable content-editable element, no input. */
function focusEntryEditor(entryId: string): HTMLElement {
    const entry = document.createElement("div");
    entry.dataset.entryId = entryId;
    const editor = document.createElement("div");
    editor.contentEditable = "true";
    editor.tabIndex = 0;
    entry.append(editor);
    panelContainer().append(entry);
    editor.focus();
    return editor;
}

function panelContainer(className = "bio-properties-panel"): HTMLElement {
    const container = document.createElement("div");
    container.className = className;
    document.body.append(container);
    return container;
}

/** The panel's pop-up service: it closes an open pop-up before it opens the requested one. */
function answerPopupRequests(eventBus: EventBus): void {
    let open = false;
    eventBus.on("propertiesPanel.openPopup", (_event: unknown, context: { entryId: string }) => {
        if (open) {
            eventBus.fire("propertiesPanelPopup.close");
        }
        open = true;
        eventBus.fire("propertiesPanelPopup.open", { config: { entryId: context.entryId } });
        return true;
    });
    eventBus.on("propertiesPanelPopup.close", () => {
        open = false;
    });
}

/**
 * The panel's own blur handler: it commits the field's value outside the debounce. preact/compat
 * registers an input's `onBlur` as a native `focusout` listener.
 */
function commitOnBlur(input: HTMLElement): string[] {
    const committed: string[] = [];
    input.addEventListener("focusout", () => committed.push("blur commit"));
    return committed;
}

describe("FlushableDebounceInputModule", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        eventBuses.splice(0).forEach((eventBus) => eventBus.fire("diagram.destroy"));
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
            {
                args: ["Approve invoice"],
                origin: { elementId: "Task_1", fieldId: "name", startText: "" },
                text: "Approve invoice",
            },
        ]);
    });

    it("names the open pop-up's entry for input typed into the pop-up", () => {
        const eventBus = new EventBus();
        answerPopupRequests(eventBus);
        const debounceInput = panelDebounceInput(eventBus);
        const setScript = debounceInput((_script: string) => {});
        eventBus.fire("propertiesPanel.updated", { element: { id: "Task_1" } });
        eventBus.fire("propertiesPanel.openPopup", { entryId: "scriptValue" });

        focusEntryInput("unrelated").remove();
        setScript('print("typed")');

        expect(debounceInput.cancel()).toMatchObject([
            { origin: { elementId: "Task_1", fieldId: "scriptValue" } },
        ]);
    });

    it("names the entry of a pop-up opened while another pop-up was open", () => {
        const eventBus = new EventBus();
        answerPopupRequests(eventBus);
        const debounceInput = panelDebounceInput(eventBus);
        const setScript = debounceInput((_script: string) => {});
        eventBus.fire("propertiesPanel.updated", { element: { id: "Task_1" } });
        eventBus.fire("propertiesPanel.openPopup", { entryId: "conditionExpression" });
        eventBus.fire("propertiesPanel.openPopup", { entryId: "scriptValue" });

        setScript('print("typed")');

        expect(debounceInput.cancel()).toMatchObject([
            { origin: { elementId: "Task_1", fieldId: "scriptValue" } },
        ]);
    });

    it.each([
        { call: "a field's value", args: ["Approve invoice"], text: "Approve invoice" },
        { call: "a number", args: [5], text: "5" },
        {
            call: "the field itself",
            args: [Object.assign(document.createElement("input"), { value: "5" })],
            text: "5",
        },
        { call: "a value that is no text", args: [{ priority: 5 }], text: undefined },
    ])("reads the dropped text from a call that passes $call", ({ args, text }) => {
        const debounceInput = panelDebounceInput();
        const apply = debounceInput((..._args: unknown[]) => {});

        apply(...args);

        expect(debounceInput.cancel()).toMatchObject([{ text }]);
    });

    it("forgets the pop-up's entry once the pop-up closed", () => {
        const eventBus = new EventBus();
        answerPopupRequests(eventBus);
        const debounceInput = panelDebounceInput(eventBus);
        const setName = debounceInput((_name: string) => {});
        eventBus.fire("propertiesPanel.updated", { element: { id: "Task_1" } });
        eventBus.fire("propertiesPanel.openPopup", { entryId: "scriptValue" });
        eventBus.fire("propertiesPanelPopup.close");

        setName("Approve invoice");

        expect(debounceInput.cancel()).toMatchObject([
            { origin: { elementId: "Task_1", fieldId: undefined } },
        ]);
    });

    it("names the root the panel draws first, which it shows without an update", () => {
        const eventBus = new EventBus();
        const debounceInput = panelDebounceInput(eventBus);
        const setName = debounceInput((_name: string) => {});
        eventBus.fire("root.added", { element: { id: "__implicitroot_1", isImplicit: true } });
        eventBus.fire("root.added", { element: { id: "Process_1" } });
        eventBus.fire("root.added", { element: { id: "SubProcess_1_plane" } });

        setName("Approve invoice");

        expect(debounceInput.cancel()).toMatchObject([{ origin: { elementId: "Process_1" } }]);
    });

    it("keeps the panel's element when an import adds a root", () => {
        const eventBus = new EventBus();
        const debounceInput = panelDebounceInput(eventBus);
        const setName = debounceInput((_name: string) => {});
        eventBus.fire("propertiesPanel.updated", { element: { id: "Task_1" } });
        eventBus.fire("root.added", { element: { id: "Process_1" } });

        setName("Approve invoice");

        expect(debounceInput.cancel()).toMatchObject([{ origin: { elementId: "Task_1" } }]);
    });

    it("names no element while the panel shows several", () => {
        const eventBus = new EventBus();
        const debounceInput = panelDebounceInput(eventBus);
        const setName = debounceInput((_name: string) => {});
        eventBus.fire("propertiesPanel.updated", { element: [{ id: "Task_1" }, { id: "Task_2" }] });

        focusEntryInput("name");
        setName("Approve invoice");

        expect(debounceInput.cancel()).toMatchObject([
            { origin: { elementId: undefined, fieldId: "name" } },
        ]);
    });

    it.each(["bio-properties-panel", "bio-properties-panel-popup"])(
        "takes the focus out of a field in .%s without its blur commit",
        (className) => {
            const debounceInput = panelDebounceInput();
            const setName = debounceInput((_name: string) => {});
            const input = focusEntryInput("name", panelContainer(className));
            const committed = commitOnBlur(input);
            enterText(input, "Approve invoice");
            setName("Approve invoice");

            debounceInput.cancel();

            expect(document.activeElement).not.toBe(input);
            expect(committed).toEqual([]);
            input.focus();
            enterText(input, "Approve order");
            input.blur();
            expect(committed).toEqual(["blur commit"]);
        },
    );

    it("holds back the blur commit of an unedited field until the diagram is destroyed", () => {
        const eventBus = new EventBus();
        panelDebounceInput(eventBus);
        const input = focusEntryInput("name");
        const committed = commitOnBlur(input);

        input.blur();
        expect(committed).toEqual([]);

        eventBus.fire("diagram.destroy");
        input.focus();
        input.blur();
        expect(committed).toEqual(["blur commit"]);
    });

    // The FEEL editor is CodeMirror, which listens to the native `blur`, not preact's `focusout`.
    it("takes the focus out of a CodeMirror field in the panel without its blur commit", () => {
        const debounceInput = panelDebounceInput();
        const setExpression = debounceInput((_expression: string) => {});
        const editor = focusEntryEditor("conditionExpression");
        const committed: string[] = [];
        editor.addEventListener("blur", () => committed.push("blur commit"));
        setExpression("=amount > 100");

        debounceInput.cancel();

        expect(document.activeElement).not.toBe(editor);
        expect(committed).toEqual([]);
    });

    // An applied value with an edge space still commits on blur, trimmed.
    it("takes the focus out of a panel field without its blur commit when nothing was dropped", () => {
        const debounceInput = panelDebounceInput();
        const input = focusEntryInput("name");
        const committed = commitOnBlur(input);
        enterText(input, "Approve invoice ");

        expect(debounceInput.cancel()).toEqual([]);

        expect(document.activeElement).not.toBe(input);
        expect(committed).toEqual([]);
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
