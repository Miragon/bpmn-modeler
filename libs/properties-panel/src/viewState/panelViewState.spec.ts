import { describe, expect, it, onTestFinished } from "vitest";

import {
    openListItemsAround,
    readOpenListItems,
    readPanelViewState,
    reopenListItems,
    restorePanelViewState,
} from "./panelViewState";

const item = (id: string) => `
    <div class="bio-properties-panel-list-item">
      <div class="bio-properties-panel-collapsible-entry" data-entry-id="${id}">
        <div class="bio-properties-panel-collapsible-entry-header">
          <button type="button" class="bio-properties-panel-arrow"></button>
        </div>
        <div class="bio-properties-panel-collapsible-entry-entries">
          <input id="bio-properties-panel-${id}-target" />
        </div>
      </div>
    </div>`;

/** A panel as the renderer draws it, whose list item headers toggle the item as upstream's do. */
function drawPanel(): HTMLElement {
    const container = document.createElement("div");
    container.tabIndex = -1;
    container.innerHTML = `
      <div class="bio-properties-panel-group" data-group-id="group-inputs">
        <div class="bio-properties-panel-group-header">
          <div class="bio-properties-panel-group-header-buttons">
            <button type="button" class="bio-properties-panel-arrow"></button>
          </div>
        </div>
        <div class="bio-properties-panel-list">${item("input-0")}${item("input-1")}</div>
      </div>`;
    for (const entry of container.querySelectorAll(".bio-properties-panel-collapsible-entry")) {
        entry
            .querySelector(":scope > .bio-properties-panel-collapsible-entry-header")!
            .addEventListener("click", () => entry.classList.toggle("open"));
    }
    document.body.append(container);
    onTestFinished(() => container.remove());
    return container;
}

const query = (container: HTMLElement, selector: string) =>
    container.querySelector<HTMLElement>(selector)!;
const itemOf = (container: HTMLElement, id: string) => query(container, `[data-entry-id="${id}"]`);
const itemToggle = (container: HTMLElement, id: string) =>
    query(container, `[data-entry-id="${id}"] .bio-properties-panel-arrow`);
const groupToggle = (container: HTMLElement) =>
    query(container, ".bio-properties-panel-group-header .bio-properties-panel-arrow");
const field = (container: HTMLElement, id: string) =>
    query(container, `#bio-properties-panel-${id}-target`) as HTMLInputElement;

describe("the panel's view state across a redraw", () => {
    it("opens again the list items that were open, and only those", () => {
        const before = drawPanel();
        itemOf(before, "input-1").classList.add("open");
        const state = readPanelViewState(before);

        const after = drawPanel();
        restorePanelViewState(after, state);

        expect(itemOf(after, "input-0").classList).not.toContain("open");
        expect(itemOf(after, "input-1").classList).toContain("open");
    });

    it("focuses the same field again", () => {
        const before = drawPanel();
        field(before, "input-1").focus();
        const state = readPanelViewState(before);

        const after = drawPanel();
        restorePanelViewState(after, state);

        expect(document.activeElement).toBe(field(after, "input-1"));
    });

    it("focuses a field's list item toggle when the field cannot take the focus", () => {
        const before = drawPanel();
        field(before, "input-1").focus();
        const state = readPanelViewState(before);

        const after = drawPanel();
        field(after, "input-1").disabled = true;
        restorePanelViewState(after, state);

        expect(document.activeElement).toBe(itemToggle(after, "input-1"));
    });

    it("focuses the section toggle again", () => {
        const before = drawPanel();
        groupToggle(before).focus();
        const state = readPanelViewState(before);

        const after = drawPanel();
        restorePanelViewState(after, state);

        expect(document.activeElement).toBe(groupToggle(after));
    });

    it("keeps the focus in the panel when nothing it held is drawn again", () => {
        const before = drawPanel();
        field(before, "input-1").focus();
        const state = readPanelViewState(before);

        const after = drawPanel();
        after.innerHTML = "";
        restorePanelViewState(after, state);

        expect(document.activeElement).toBe(after);
    });

    it("leaves a focus outside the panel where it is", () => {
        const outside = document.createElement("button");
        document.body.append(outside);
        onTestFinished(() => outside.remove());
        const before = drawPanel();
        outside.focus();
        const state = readPanelViewState(before);

        restorePanelViewState(drawPanel(), state);

        expect(document.activeElement).toBe(outside);
    });
});

describe("the panel's list items", () => {
    it("are read by the ids of those shown open", () => {
        const panel = drawPanel();
        itemOf(panel, "input-1").classList.add("open");

        expect(readOpenListItems(panel)).toEqual(["input-1"]);
    });

    it("open again by id, leaving an open one open, and tell whether one was closed", () => {
        const panel = drawPanel();
        itemOf(panel, "input-1").classList.add("open");

        expect(reopenListItems(panel, ["input-0", "input-1"])).toBe(true);
        expect(itemOf(panel, "input-0").classList).toContain("open");
        expect(itemOf(panel, "input-1").classList).toContain("open");
        expect(reopenListItems(panel, ["input-0", "input-1", "input-gone"])).toBe(false);
    });

    it("around a field open, with the one it is nested in", () => {
        const panel = drawPanel();
        const outer = itemOf(panel, "input-0");
        outer.querySelector(".bio-properties-panel-collapsible-entry-entries")!.innerHTML =
            item("input-0-header-0");
        const inner = itemOf(panel, "input-0-header-0");
        inner
            .querySelector(":scope > .bio-properties-panel-collapsible-entry-header")!
            .addEventListener("click", () => inner.classList.toggle("open"));

        expect(openListItemsAround(field(panel, "input-0-header-0"))).toBe(true);
        expect(outer.classList).toContain("open");
        expect(inner.classList).toContain("open");
        expect(itemOf(panel, "input-1").classList).not.toContain("open");
        expect(openListItemsAround(field(panel, "input-0-header-0"))).toBe(false);
    });
});
