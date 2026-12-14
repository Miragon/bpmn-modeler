import { EditorView } from "@codemirror/view";
import EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FlushableDebounceInput, InputFieldRestore } from "@miragon/bpmn-modeler-types";

import { FlushableDebounceInputModule, PANEL_INPUT_DEBOUNCE_MS } from "./flushableDebounceInput";
import { POPUP_POLL_MS, POPUP_POLL_TICKS } from "./panelFieldRestore";

type PanelDebounceInput = FlushableDebounceInput & InputFieldRestore;

const TASK = { elementId: "Task_1", fieldId: "name" };

function panelDebounceInput(eventBus: EventBus): PanelDebounceInput {
    const [, createService] = FlushableDebounceInputModule.debounceInput;
    return (createService as (eventBus: EventBus) => PanelDebounceInput)(eventBus);
}

function panelRoot(): HTMLElement {
    let panel = document.querySelector<HTMLElement>(".bio-properties-panel");
    if (!panel) {
        panel = document.createElement("div");
        panel.className = "bio-properties-panel";
        document.body.append(panel);
    }
    return panel;
}

interface DrawnField {
    readonly field: HTMLTextAreaElement;
    readonly entry: HTMLElement;
    /** The values the entry's debounced setter applied. */
    readonly applied: string[];
}

/**
 * Draws the panel for `elementId` as the panel does after an update: fresh nodes
 * with the same entry ids, then `propertiesPanel.updated`.
 */
function drawPanel(
    eventBus: EventBus,
    debounceInput: PanelDebounceInput,
    elementId: string,
    value: string,
    fieldId = "name",
): DrawnField {
    const panel = panelRoot();
    panel.replaceChildren();
    const entry = document.createElement("div");
    entry.dataset.entryId = fieldId;
    const field = document.createElement("textarea");
    field.id = `bio-properties-panel-${fieldId}`;
    field.value = value;
    const applied: string[] = [];
    const setValue = debounceInput((text: string) => applied.push(text));
    field.addEventListener("input", () => setValue(field.value));
    entry.append(field);
    panel.append(entry);
    eventBus.fire("propertiesPanel.updated", { element: { id: elementId } });
    return { field, entry, applied };
}

/** A key as the browser delivers it: keydown, then the text change and its input event. */
function typeInto(field: HTMLTextAreaElement | HTMLInputElement, text: string): void {
    for (const key of text) {
        field.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
        field.value += key;
        field.dispatchEvent(new Event("input", { bubbles: true }));
    }
}

function addPopupButton(entry: HTMLElement, onClick: () => void): void {
    const button = document.createElement("button");
    button.className = "bio-properties-panel-open-feel-popup";
    button.addEventListener("click", onClick);
    entry.append(button);
}

function openTextPopup(fieldId: string, value: string): HTMLTextAreaElement {
    const popup = document.createElement("div");
    popup.className = "bio-properties-panel-popup";
    const editor = document.createElement("textarea");
    editor.name = fieldId;
    editor.value = value;
    popup.append(editor);
    document.body.append(popup);
    return editor;
}

function holder(): HTMLElement | null {
    return document.querySelector(".miragon-panel-input-hold");
}

describe("putting dropped panel input back", () => {
    let eventBus: EventBus;
    let debounceInput: PanelDebounceInput;

    beforeEach(() => {
        vi.useFakeTimers();
        eventBus = new EventBus();
        debounceInput = panelDebounceInput(eventBus);
    });

    afterEach(() => {
        eventBus.fire("diagram.destroy");
        vi.useRealTimers();
        document.body.replaceChildren();
    });

    /** The user typed into Task_1's name, then an import cleared and redrew the panel. */
    function typedThenReimported(typed = " now", redrawnValue = "Ship order") {
        const before = drawPanel(eventBus, debounceInput, "Task_1", "Ship order");
        vi.advanceTimersByTime(0);
        before.field.focus();
        typeInto(before.field, typed);
        const focused = debounceInput.focusedField();
        const dropped = debounceInput.cancel();
        const after = drawPanel(eventBus, debounceInput, "Task_1", redrawnValue);
        return { before, after, focused, dropped };
    }

    it("names the start text, the field's text, its caret and the pop-up flag of the focused field", () => {
        const { focused, dropped } = typedThenReimported();

        expect(focused).toEqual({
            elementId: "Task_1",
            fieldId: "name",
            text: "Ship order now",
            selection: { start: 14, end: 14 },
            inPopup: false,
        });
        expect(dropped).toMatchObject([
            { origin: { elementId: "Task_1", fieldId: "name", startText: "Ship order" } },
        ]);
    });

    it("keeps the start text while the input waits and takes it anew once it was applied", () => {
        const { field } = drawPanel(eventBus, debounceInput, "Task_1", "Ship");
        field.focus();
        typeInto(field, " order");
        vi.advanceTimersByTime(PANEL_INPUT_DEBOUNCE_MS);
        typeInto(field, "s");

        expect(debounceInput.cancel()).toMatchObject([{ origin: { startText: "Ship order" } }]);
    });

    it("keeps the earlier start of a field whose value failed validation, which the panel never applied", () => {
        const { field, entry } = drawPanel(eventBus, debounceInput, "Task_1", "Task_1", "id");
        field.focus();
        field.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true }));
        field.value = "";
        field.dispatchEvent(new Event("input", { bubbles: true }));
        typeInto(field, "Ship order");
        vi.advanceTimersByTime(PANEL_INPUT_DEBOUNCE_MS);
        entry.classList.add("has-error");
        typeInto(field, "s");

        expect(debounceInput.cancel()).toMatchObject([{ origin: { startText: "Task_1" } }]);
    });

    it("holds the focus away from the page's body until the field is back", () => {
        typedThenReimported();

        expect(document.activeElement).toBe(holder());
        expect(document.activeElement).not.toBe(document.body);
    });

    it("waits until the panel drew the element again after the cancel and a task passed", () => {
        const before = drawPanel(eventBus, debounceInput, "Task_1", "Ship order");
        before.field.focus();
        debounceInput.cancel();

        expect(debounceInput.readField(TASK)).toEqual({ kind: "waiting" });
        drawPanel(eventBus, debounceInput, "Process_1", "");
        vi.advanceTimersByTime(0);
        expect(debounceInput.readField(TASK)).toEqual({ kind: "waiting" });
        drawPanel(eventBus, debounceInput, "Task_1", "Ship order");
        expect(debounceInput.readField(TASK), "rendered in a microtask after the event").toEqual({
            kind: "waiting",
        });
        vi.advanceTimersByTime(0);
        expect(debounceInput.readField(TASK)).toEqual({ kind: "found", text: "Ship order" });
    });

    it("does not read the field it took the focus from, which still shows the typed text", () => {
        const before = drawPanel(eventBus, debounceInput, "Task_1", "Ship order");
        before.field.focus();
        typeInto(before.field, " now");
        debounceInput.cancel();
        eventBus.fire("propertiesPanel.updated", { element: { id: "Task_1" } });
        vi.advanceTimersByTime(0);

        expect(debounceInput.readField(TASK)).toEqual({ kind: "waiting" });
    });

    it("reads a field in a closed list item as hidden and leaves the item as it is", () => {
        const { after } = typedThenReimported();
        const listItem = document.createElement("div");
        listItem.className = "bio-properties-panel-collapsible-entry";
        const header = document.createElement("div");
        header.className = "bio-properties-panel-collapsible-entry-header";
        header.addEventListener("click", () => listItem.classList.toggle("open"));
        after.entry.replaceWith(listItem);
        listItem.append(header, after.entry);
        vi.advanceTimersByTime(0);

        expect(debounceInput.readField(TASK)).toEqual({ kind: "hidden", text: "Ship order" });
        expect(listItem.classList).not.toContain("open");
        listItem.classList.add("open");
        expect(debounceInput.readField(TASK)).toEqual({ kind: "found", text: "Ship order" });
    });

    it("reads the field as absent when the panel drew the element without it", () => {
        typedThenReimported();
        panelRoot().replaceChildren();
        vi.advanceTimersByTime(0);

        expect(debounceInput.readField(TASK)).toEqual({ kind: "absent" });
    });

    it("reads a disabled field as absent", () => {
        const { after } = typedThenReimported();
        after.field.disabled = true;
        vi.advanceTimersByTime(0);

        expect(debounceInput.readField(TASK)).toEqual({ kind: "absent" });
        expect(
            debounceInput.writeField(TASK, { selection: { start: 0, end: 0 }, inPopup: false }),
        ).toBe(false);
    });

    it("waits while the field is drawn but not its editor", () => {
        typedThenReimported();
        panelRoot().querySelector("textarea")?.remove();
        vi.advanceTimersByTime(0);

        expect(debounceInput.readField(TASK)).toEqual({ kind: "waiting" });
    });

    it("writes the text back as typed input that commits through the debounce, focused, with its caret", () => {
        const { after } = typedThenReimported();
        vi.advanceTimersByTime(0);

        const written = debounceInput.writeField(TASK, {
            text: "Ship order now",
            selection: { start: 4, end: 4 },
            inPopup: false,
        });

        expect(written).toBe(true);
        expect(document.activeElement).toBe(after.field);
        expect(after.field.value).toBe("Ship order now");
        expect([after.field.selectionStart, after.field.selectionEnd]).toEqual([4, 4]);
        expect(holder()).toBeNull();
        vi.advanceTimersByTime(PANEL_INPUT_DEBOUNCE_MS - 1);
        expect(after.applied).toEqual([]);
        expect(debounceInput.cancel()).toMatchObject([
            { origin: { elementId: "Task_1", fieldId: "name", startText: "Ship order" } },
        ]);
    });

    it("commits the written text once the debounce ran", () => {
        const { after } = typedThenReimported();
        vi.advanceTimersByTime(0);

        debounceInput.writeField(TASK, {
            text: "Ship order now",
            selection: { start: 14, end: 14 },
            inPopup: false,
        });
        vi.advanceTimersByTime(PANEL_INPUT_DEBOUNCE_MS);

        expect(after.applied).toEqual(["Ship order now"]);
    });

    it("inserts the keys typed while the focus was held at the caret", () => {
        const { after } = typedThenReimported();
        const hold = holder() as HTMLTextAreaElement;
        hold.value = "ly";
        vi.advanceTimersByTime(0);

        debounceInput.writeField(TASK, {
            text: "Ship order now",
            selection: { start: 14, end: 14 },
            inPopup: false,
        });

        expect(after.field.value).toBe("Ship order nowly");
        expect([after.field.selectionStart, after.field.selectionEnd]).toEqual([16, 16]);
    });

    it("only gives the field the focus and caret when there is no text to write", () => {
        const before = drawPanel(eventBus, debounceInput, "Task_1", "Ship order");
        before.field.focus();
        debounceInput.cancel();
        const after = drawPanel(eventBus, debounceInput, "Task_1", "Ship order");
        vi.advanceTimersByTime(0);

        debounceInput.writeField(TASK, { selection: { start: 2, end: 5 }, inPopup: false });

        expect(document.activeElement).toBe(after.field);
        expect([after.field.selectionStart, after.field.selectionEnd]).toEqual([2, 5]);
        expect(debounceInput.hasPending()).toBe(false);
    });

    it("writes the caught keys into a field that only gets the focus back", () => {
        const before = drawPanel(eventBus, debounceInput, "Task_1", "Ship order");
        before.field.focus();
        debounceInput.cancel();
        (holder() as HTMLTextAreaElement).value = "s";
        const after = drawPanel(eventBus, debounceInput, "Task_1", "Ship order");
        vi.advanceTimersByTime(0);

        debounceInput.writeField(TASK, { selection: { start: 10, end: 10 }, inPopup: false });

        expect(after.field.value).toBe("Ship orders");
        expect(debounceInput.hasPending()).toBe(true);
    });

    it.each([
        { move: "clicked", act: () => document.body.dispatchEvent(new Event("pointerdown")) },
        {
            move: "moved the focus",
            act: () => {
                const search = document.createElement("input");
                document.body.append(search);
                search.focus();
            },
        },
    ])("writes nothing once the user $move during the wait", async ({ act }) => {
        const { after } = typedThenReimported();
        vi.advanceTimersByTime(0);
        act();
        await Promise.resolve();

        expect(debounceInput.readField(TASK)).toEqual({ kind: "moved" });
        expect(
            debounceInput.writeField(TASK, {
                text: "x",
                selection: { start: 1, end: 1 },
                inPopup: false,
            }),
        ).toBe(false);
        expect(after.field.value).toBe("Ship order");
        expect(holder()).toBeNull();
    });

    it("keeps the hold of an earlier import when the next one clears while it waits", () => {
        typedThenReimported();
        const firstHold = holder();

        debounceInput.cancel();

        expect(holder()).toBe(firstHold);
        expect(document.activeElement).toBe(firstHold);
    });

    it("leaves the focus alone when no panel field had it", () => {
        const search = document.createElement("input");
        document.body.append(search);
        search.focus();

        debounceInput.cancel();

        expect(document.activeElement).toBe(search);
        expect(holder()).toBeNull();
        expect(debounceInput.focusedField()).toBeUndefined();
    });

    it("opens the pop-up through the entry's button and writes into its editor", async () => {
        const { after } = typedThenReimported();
        let popupEditor: HTMLTextAreaElement | undefined;
        addPopupButton(after.entry, () => {
            setTimeout(() => {
                popupEditor = openTextPopup("name", after.field.value);
                popupEditor.focus();
            }, 20);
        });
        vi.advanceTimersByTime(0);

        const opening = debounceInput.openPopup(TASK, new AbortController().signal);
        await vi.advanceTimersByTimeAsync(40);

        expect(await opening).toBe(true);
        expect(holder(), "the pop-up taking the focus is not the user's move").not.toBeNull();
        expect(
            debounceInput.writeField(TASK, {
                text: "Ship order now",
                selection: { start: 14, end: 14 },
                inPopup: true,
            }),
        ).toBe(true);
        expect(popupEditor?.value).toBe("Ship order now");
        expect(document.activeElement).toBe(popupEditor);
    });

    it("gives up on a pop-up that does not open in time", async () => {
        const { after } = typedThenReimported();
        addPopupButton(after.entry, () => {});

        const opening = debounceInput.openPopup(TASK, new AbortController().signal);
        await vi.advanceTimersByTimeAsync(POPUP_POLL_MS * (POPUP_POLL_TICKS + 1));

        expect(await opening).toBe(false);
    });

    it("stops looking for the pop-up once aborted", async () => {
        const { after } = typedThenReimported();
        addPopupButton(after.entry, () => {});
        const abort = new AbortController();

        const opening = debounceInput.openPopup(TASK, abort.signal);
        abort.abort();
        await vi.advanceTimersByTimeAsync(POPUP_POLL_MS);

        expect(await opening).toBe(false);
    });

    it("opens no pop-up for an entry without a button", async () => {
        typedThenReimported();

        expect(await debounceInput.openPopup(TASK, new AbortController().signal)).toBe(false);
    });

    it("reads and writes a CodeMirror field, a FEEL editor's", () => {
        const panel = panelRoot();
        const entry = document.createElement("div");
        entry.dataset.entryId = "taskDefinitionType";
        panel.append(entry);
        const view = new EditorView({ doc: "shipOrder", parent: entry });
        view.contentDOM.id = "bio-properties-panel-taskDefinitionType";
        const target = { elementId: "Task_1", fieldId: "taskDefinitionType" };
        eventBus.fire("propertiesPanel.updated", { element: { id: "Task_1" } });
        vi.advanceTimersByTime(0);
        view.focus();
        view.dispatch({ selection: { anchor: 4 } });

        expect(debounceInput.focusedField()).toMatchObject({
            fieldId: "taskDefinitionType",
            text: "shipOrder",
            selection: { start: 4, end: 4 },
        });
        expect(debounceInput.readField(target)).toEqual({ kind: "found", text: "shipOrder" });
        expect(
            debounceInput.writeField(target, {
                text: "shipOrderNow",
                selection: { start: 12, end: 12 },
                inPopup: false,
            }),
        ).toBe(true);
        expect(view.state.doc.toString()).toBe("shipOrderNow");
        expect(view.state.selection.main.head).toBe(12);
        view.destroy();
    });

    function drawInputEntry(fieldId: string, type: string, value: string): HTMLInputElement {
        const entry = document.createElement("div");
        entry.dataset.entryId = fieldId;
        const input = document.createElement("input");
        input.type = type;
        input.id = `bio-properties-panel-${fieldId}`;
        input.value = value;
        entry.append(input);
        panelRoot().replaceChildren(entry);
        eventBus.fire("propertiesPanel.updated", { element: { id: "Task_1" } });
        vi.advanceTimersByTime(0);
        return input;
    }

    it.each(["checkbox", "radio"])(
        "neither names nor holds a focused %s, whose value is no typed text",
        (type) => {
            drawInputEntry("isExecutable", type, "on").focus();

            expect(debounceInput.focusedField()).toBeUndefined();
            debounceInput.cancel();
            expect(holder()).toBeNull();
        },
    );

    it("reads a field drawn again as a checkbox as absent and writes nothing into it", () => {
        const before = drawInputEntry("isExecutable", "text", "on");
        before.focus();
        debounceInput.cancel();
        const target = { elementId: "Task_1", fieldId: "isExecutable" };
        drawInputEntry("isExecutable", "checkbox", "on");

        expect(debounceInput.readField(target)).toEqual({ kind: "absent" });
        expect(
            debounceInput.writeField(target, {
                text: "on",
                selection: { start: 2, end: 2 },
                inPopup: false,
            }),
        ).toBe(false);
    });

    it("writes a number field's value back without the selection a number input lacks", () => {
        const before = drawInputEntry("retries", "number", "3");
        before.focus();
        debounceInput.cancel();
        const target = { elementId: "Task_1", fieldId: "retries" };
        const after = drawInputEntry("retries", "number", "3");

        expect(
            debounceInput.writeField(target, {
                text: "35",
                selection: { start: 2, end: 2 },
                inPopup: false,
            }),
        ).toBe(true);
        expect(after.value).toBe("35");
        expect(document.activeElement).toBe(after);
    });

    it("drops the hold when the modeler is destroyed", () => {
        typedThenReimported();

        eventBus.fire("diagram.destroy");

        expect(holder()).toBeNull();
    });
});
