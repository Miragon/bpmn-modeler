import type { Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withBpmnTask, withoutExecutionPlatform } from "../fixtures/agentWrites";
import { BLANK_POINT, BPMN_DELETION } from "../fixtures/smokePoints";
import { EditorPage, fixture, launch } from "./orcaEditorPage";

const smoke = fixture("smoke.bpmn");
let browser: Browser;

beforeAll(async () => {
    browser = await launch();
});

afterAll(() => browser.close());

const open = (
    options: { text?: string; readOnly?: boolean; colorScheme?: "light" | "dark" } = {},
) => EditorPage.open(browser, { editor: "bpmn", text: smoke, ...options });

async function deletePlaceOrder(editor: EditorPage): Promise<void> {
    await editor.page.mouse.click(...BPMN_DELETION.at);
    await editor.page.keyboard.press("Delete");
}

const modeSwitches = (editor: EditorPage): Promise<number> =>
    editor.page.locator(".mode-strip, .mode-chip, .mode-tabs, [role=tablist]").count();

/** Whether "Place Order" shows the engine's own group in the properties panel, which only Implement offers. */
async function showsEngineProperties(editor: EditorPage): Promise<boolean> {
    await editor.page.mouse.click(...BPMN_DELETION.at);
    const header = (title: string) =>
        editor.page.locator(".bio-properties-panel-group-header", { hasText: title });
    await header("General").waitFor({ state: "visible" });
    return (await header("Task definition").count()) > 0;
}

describe("the BPMN editor in Orca", () => {
    it("opens under Orca's frame policy without an error and without writing", async () => {
        const editor = await open();
        await editor.settle();
        const state = await editor.stub();
        expect(state.cspViolations).toBe(0);
        expect([
            await editor.hasFont("Geist Variable"),
            await editor.hasFont("Geist Mono Variable"),
        ]).toEqual([true, true]);
        expect(state.errors).toEqual([]);
        expect(state.edits).toBe(0);
        expect(state.dirty).toBe(false);
        expect(await editor.page.locator(".djs-palette").count()).toBe(1);
    });

    it("shows Simulate and the lint chip in the canvas's bottom-left corner", async () => {
        const editor = await open();
        const chip = editor.page.locator(".modeler-canvas-corner .lint-chip");
        await chip.waitFor({ state: "visible" });
        const simulating = () => editor.page.locator(".bjs-container.simulation").count();

        await editor.page.locator(".simulate-island .bts-toggle-mode").click();
        expect(await simulating()).toBe(1);
        await editor.page.locator(".simulate-island .bts-toggle-mode").click();
        expect(await simulating()).toBe(0);

        await editor.page.locator(".lint-switch").click();
        expect(await chip.getAttribute("data-state")).toBe("off");
        await editor.page.locator(".lint-switch").click();
        expect(await chip.getAttribute("data-state")).toBe("on");
    });

    it("zooms and fits from the view island in the canvas's bottom-right corner", async () => {
        const editor = await open();
        const level = editor.page.locator(
            '.modeler-canvas-corner[data-corner="bottom-right"] .zoom-level',
        );
        await level.waitFor({ state: "visible" });

        await level.click();
        await expect.poll(() => level.textContent()).toBe("100%");
        await editor.page.locator(".view-island .zoom-in").click();
        await expect.poll(() => level.textContent()).toBe("135%");
        await editor.page.locator(".view-island .fit-viewport-button").click();

        await expect
            .poll(async () => parseInt((await level.textContent()) ?? "", 10))
            .toBeLessThanOrEqual(100);
        expect((await editor.stub()).edits).toBe(0);
    });

    it("finds the smoke test's elements where it clicks", async () => {
        const editor = await open();
        expect(await editor.elementAt(BPMN_DELETION.at)).toBe(BPMN_DELETION.id);
        expect(await editor.elementAt(BLANK_POINT)).toMatch(/^Process_/);
    });

    it("saves a delete, and its undo", async () => {
        const editor = await open();
        await deletePlaceOrder(editor);
        await editor.settle();
        await editor.save();
        expect((await editor.stub()).disk).not.toContain(BPMN_DELETION.label);

        await editor.page.mouse.click(...BLANK_POINT);
        await editor.page.keyboard.press("ControlOrMeta+z");
        await editor.settle();
        await editor.save();
        expect((await editor.stub()).disk).toContain(BPMN_DELETION.label);
    });

    it("saves the name still typed into the properties panel", async () => {
        const editor = await open();
        await editor.page.mouse.click(...BPMN_DELETION.at);
        await editor.page
            .locator(".bio-properties-panel-group-header", { hasText: "General" })
            .click();
        const name = editor.page.locator("#bio-properties-panel-name");
        await name.fill("Order placed");
        await editor.save();
        expect((await editor.stub()).disk).toContain('name="Order placed"');
    });

    it("shows an agent's write to the clean tab", async () => {
        const editor = await open();
        await editor.replace(withBpmnTask(smoke, "Added by an agent"));
        await editor.page.locator('[data-element-id="Task_Agent"]').waitFor({ state: "visible" });
        await editor.settle();
        expect((await editor.stub()).edits).toBe(0);
    });

    it("keeps the canvas read-only while an agent's text cannot be read, and editable with the next valid one", async () => {
        const editor = await open();
        const banner = editor.page.locator(".read-only-banner[role='alert']");
        const [x, y] = BPMN_DELETION.at;
        await editor.replace(smoke.replace("</bpmn:definitions>", ""));
        await banner.waitFor({ state: "visible" });

        await editor.page.mouse.move(x, y);
        await editor.page.mouse.down();
        await editor.page.mouse.move(x, y + 60, { steps: 5 });
        await editor.page.mouse.move(x, y + 120, { steps: 5 });
        await editor.page.mouse.up();
        await editor.settle();
        expect(await editor.elementAt(BPMN_DELETION.at)).toBe(BPMN_DELETION.id);
        expect((await editor.stub()).edits).toBe(0);

        await editor.replace(smoke);
        await banner.waitFor({ state: "detached" });
        await deletePlaceOrder(editor);
        await editor.settle();
        expect((await editor.stub()).edits).toBeGreaterThan(0);
    });

    it("keeps the last diagram read-only while an agent emptied the file, and editable with the next valid text", async () => {
        const editor = await open();
        const banner = editor.page.locator(".read-only-banner[role='alert']");
        const [x, y] = BPMN_DELETION.at;
        await editor.replace("");
        await banner.waitFor({ state: "visible" });
        expect(await banner.textContent()).toContain("This file is empty right now.");

        await editor.page.mouse.move(x, y);
        await editor.page.mouse.down();
        await editor.page.mouse.move(x, y + 60, { steps: 5 });
        await editor.page.mouse.move(x, y + 120, { steps: 5 });
        await editor.page.mouse.up();
        await editor.settle();
        expect(await editor.elementAt(BPMN_DELETION.at)).toBe(BPMN_DELETION.id);
        expect((await editor.stub()).edits).toBe(0);

        await editor.replace(smoke);
        await banner.waitFor({ state: "detached" });
        await deletePlaceOrder(editor);
        await editor.settle();
        expect((await editor.stub()).edits).toBeGreaterThan(0);
    });

    it("copies and pastes an element inside the editor", async () => {
        const editor = await open();
        await editor.page.mouse.click(...BPMN_DELETION.at);
        await editor.page.keyboard.press("ControlOrMeta+c");
        await editor.page.mouse.move(...BLANK_POINT);
        await editor.page.keyboard.press("ControlOrMeta+v");
        await editor.page.mouse.click(...BLANK_POINT);
        await editor.settle();
        await editor.save();
        expect((await editor.stub()).disk.match(/name="Place Order"/g)).toHaveLength(2);
    });

    it("opens a model with an execution platform in Implement, without a mode switch", async () => {
        const editor = await open();
        expect(await modeSwitches(editor)).toBe(0);
        expect(await showsEngineProperties(editor)).toBe(true);
    });

    it("opens a model without an execution platform in Design, without a mode switch", async () => {
        const editor = await open({ text: withoutExecutionPlatform(smoke) });
        expect(await modeSwitches(editor)).toBe(0);
        await editor.page.locator(".djs-palette").waitFor({ state: "visible" });
        expect(await showsEngineProperties(editor)).toBe(false);
    });

    it("saves an edit to a model without an execution platform", async () => {
        const editor = await open({ text: withoutExecutionPlatform(smoke) });
        await deletePlaceOrder(editor);
        await editor.settle();
        await editor.save();
        const disk = (await editor.stub()).disk;
        expect(disk).not.toContain(BPMN_DELETION.label);
        expect(disk).toContain("zeebe:taskDefinition");
    });

    it("moves to Implement when an agent gives the model an execution platform", async () => {
        const editor = await open({ text: withoutExecutionPlatform(smoke) });
        await editor.replace(smoke);
        await editor.settle();
        expect(await showsEngineProperties(editor)).toBe(true);
        expect((await editor.stub()).edits).toBe(0);
    });

    it("follows Orca between dark and light", async () => {
        const editor = await open({ colorScheme: "dark" });
        const theme = () =>
            editor.page.evaluate(() => document.documentElement.getAttribute("data-bpmn-theme"));
        expect(await theme()).toBe("dark");
        await editor.setColorScheme("light");
        expect(await theme()).toBe("light");
    });

    it("only shows a read-only tab", async () => {
        const editor = await open({ readOnly: true });
        expect(await modeSwitches(editor)).toBe(0);
        expect(await editor.page.locator(".djs-palette").count()).toBe(0);
        await deletePlaceOrder(editor);
        await editor.settle();
        expect(await editor.elementAt(BPMN_DELETION.at)).toBe(BPMN_DELETION.id);
        expect((await editor.stub()).edits).toBe(0);
    });

    it("draws no focus ring and selects no text on the canvas of a read-only tab", async () => {
        const editor = await open({ readOnly: true });
        expect(await editor.canvasSvgStyle()).toEqual({ outlineStyle: "none", userSelect: "none" });
    });

    it("scrolls the properties panel inside the page, down to its last group", async () => {
        const editor = await open();
        expect(await showsEngineProperties(editor)).toBe(true);
        await editor.page.setViewportSize({ width: 1200, height: 240 });

        const layout = await editor.page.evaluate(() => {
            const host = document.getElementById("js-properties-panel")!;
            const scrolling = [host, ...host.querySelectorAll<HTMLElement>("*")].find(
                (element) =>
                    element.scrollHeight > element.clientHeight &&
                    /auto|scroll/.test(getComputedStyle(element).overflowY),
            );
            if (scrolling) scrolling.scrollTop = scrolling.scrollHeight;
            const groups = host.querySelectorAll(".bio-properties-panel-group");
            const lastGroup = groups[groups.length - 1].getBoundingClientRect();
            const hostBox = host.getBoundingClientRect();
            return {
                scrolls: scrolling !== undefined,
                hostFitsPage: hostBox.bottom <= window.innerHeight,
                lastGroupVisible: lastGroup.bottom <= hostBox.bottom,
            };
        });

        expect(layout).toEqual({ scrolls: true, hostFitsPage: true, lastGroupVisible: true });
    });

    it("closes and reopens the properties panel with Shift+P", async () => {
        const editor = await open();
        await editor.page.mouse.click(...BLANK_POINT);
        const panel = editor.page.locator("#js-properties-panel");

        await editor.page.keyboard.press("Shift+P");
        await expect.poll(() => panel.getAttribute("class")).toContain("collapsed");

        await editor.page.keyboard.press("Shift+P");
        await expect.poll(() => panel.getAttribute("class")).not.toContain("collapsed");
    });

    it("closes the properties panel from its header and reopens it from the edge button", async () => {
        const editor = await open();
        const panel = editor.page.locator("#js-properties-panel");
        const edge = editor.page.locator(".panel-edge-toggle");

        await editor.page.getByRole("button", { name: "Close properties panel" }).click();
        await expect.poll(() => panel.getAttribute("class")).toContain("collapsed");
        await expect.poll(() => edge.isVisible()).toBe(true);

        await edge.click();
        await expect.poll(() => panel.getAttribute("class")).not.toContain("collapsed");
        expect(await edge.isVisible()).toBe(false);
    });

    it("moves focus from the canvas into the properties panel with p", async () => {
        const editor = await open();
        await editor.page.mouse.click(...BLANK_POINT);

        await editor.page.keyboard.press("p");

        await expect.poll(() => editor.focusIsIn("#js-properties-panel-mount")).toBe(true);
    });

    it("starts an empty file with a new diagram and writes nothing until an edit", async () => {
        const editor = await open({ text: "" });
        await editor.settle();
        expect(await editor.page.locator(".djs-shape").count()).toBeGreaterThan(0);
        expect((await editor.stub()).edits).toBe(0);
    });
});
