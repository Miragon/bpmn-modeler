import { copyFile, readFile } from "node:fs/promises";

import { BpmnModdle } from "bpmn-moddle";
import type { FrameLocator, Locator } from "playwright-core";
import { describe, expect, it } from "vitest";

import { diagramRendered, selectElement, settle, switchMode } from "./support/modeler";
import { fixtures, smokeSuite } from "./support/smokeSuite";
import { COMMAND_KEY } from "./vscodeSession";

const BPMN_FILE = "smoke.bpmn";
/** A process with a script task and two tasks whose element templates carry an icon. */
const TEMPLATED_FILE = "smoke-csp.bpmn";
const HTTPS_ICON = "https://icons.invalid/smoke-template.svg";
const TASK_ID = "Task_Check";
const ORIGINAL_TASK_NAME = "Check order";
const RENAMED_TASK_NAME = "Ship order";
const END_EVENT_ID = "End_Order";
const OUTSIDE_CHANGE_HINT = "Undo history was reset by a change made outside this editor.";
const PAGE_REBUILT_HINT = "Undo history was reset when this editor was closed or reloaded.";
const FOCUS_DIAGRAM_HINT = "Focus a BPMN diagram tab, then run the command again.";
/** The Deploy view's field the core fills with the active diagram's file name. */
const DEPLOYMENT_NAME_FIELD = "#deployment-name";

async function taskNameInFile(file: string): Promise<string | undefined> {
    try {
        const { elementsById } = await BpmnModdle().fromXML(await readFile(file, "utf8"));
        return elementsById[TASK_ID]?.name as string | undefined;
    } catch {
        // VS Code may be halfway through writing the file.
        return undefined;
    }
}

/** bpmn-js wraps a label into one `<tspan>` per line. */
function taskLabel(webview: FrameLocator): Promise<string> {
    return webview
        .locator(`.djs-shape[data-element-id="${TASK_ID}"] .djs-visual text`)
        .evaluate((text) =>
            [...text.querySelectorAll("tspan")].map((line) => line.textContent).join(" "),
        );
}

async function diagramInView(webview: FrameLocator): Promise<boolean> {
    return webview.locator(".djs-container").evaluate((container) => {
        const view = container.getBoundingClientRect();
        return [...container.querySelectorAll(".djs-element.djs-shape")].every((shape) => {
            const box = shape.getBoundingClientRect();
            const onAnotherPlane = box.width === 0;
            return (
                onAnotherPlane ||
                (box.left >= view.left &&
                    box.right <= view.right &&
                    box.top >= view.top &&
                    box.bottom <= view.bottom)
            );
        });
    });
}

function nameInText(text: string | undefined, elementId: string): string | undefined {
    return text?.match(new RegExp(`id="${elementId}" name="([^"]*)"`))?.[1];
}

/** Renames the task through direct editing, as a user does, and waits until the document holds it. */
async function renameTask(webview: FrameLocator, file: string, name: string): Promise<void> {
    await webview.locator(`.djs-shape[data-element-id="${TASK_ID}"] > .djs-hit`).dblclick();
    const textBox = webview.locator(".djs-direct-editing-content");
    await textBox.waitFor({ state: "visible" });
    await textBox.fill(name);
    await vscode().page.keyboard.press("Enter");
    await textBox.waitFor({ state: "hidden" });
    await expect.poll(async () => nameInText(await documentText(file), TASK_ID)).toBe(name);
}

/** A WorkspaceEdit of another extension, as designIQ applies a peer's change. */
async function renameEndEventLikeAPeer(webview: FrameLocator): Promise<void> {
    await vscode().replaceInDocuments("file", 'name="Order checked"', 'name="Order verified"');
    await expect
        .poll(() =>
            webview
                .locator(`.djs-element[data-element-id="${END_EVENT_ID}_label"] text`)
                .textContent(),
        )
        .toContain("Order verified");
}

const PEER_TASK_NAME = "Ship parcel";

/** A peer's rename of the task we renamed: the undo step that holds it goes, so the history owes the hint. */
async function renameTaskLikeAPeer(webview: FrameLocator): Promise<void> {
    await vscode().replaceInDocuments(
        "file",
        `name="${RENAMED_TASK_NAME}"`,
        `name="${PEER_TASK_NAME}"`,
    );
    await expect.poll(() => taskLabel(webview)).toBe(PEER_TASK_NAME);
}

async function documentText(file: string): Promise<string | undefined> {
    return (await vscode().documentTexts("file")).find((document) => document.path === file)?.text;
}

/** Gives the keyboard to the canvas with a click on an empty spot. */
async function clickEmptyCanvas(webview: FrameLocator): Promise<void> {
    const canvas = await webview.locator(".djs-container").boundingBox();
    if (!canvas) throw new Error("The canvas is not visible");
    await vscode().page.mouse.click(canvas.x + canvas.width - 80, canvas.y + canvas.height - 80);
}

function undoHistoryHint(webview: FrameLocator, text: string): Locator {
    return webview.locator(".undo-history-hint[role='status']", { hasText: text });
}

function canvasFocusMarked(container: Locator): Promise<boolean> {
    return container.locator(".fit-viewport-button[data-canvas-focused]").isVisible();
}

/** The canvas's zoom as the view island shows it. */
function zoomLevel(webview: FrameLocator): Promise<string | null> {
    return webview.locator(".view-island .zoom-level").textContent();
}

/** The workbench's own zoom: VS Code zooms its window through the device pixel ratio. */
function workbenchZoom(): Promise<number> {
    return vscode().page.evaluate(() => window.devicePixelRatio);
}

/** Whether VS Code's "Focus Primary Side Bar" ran: its own Ctrl/⌘ 0. */
function sideBarFocused(): Promise<boolean> {
    return vscode().page.evaluate(() => document.activeElement?.closest(".part.sidebar") != null);
}

function panelFocused(): Promise<boolean> {
    return vscode().page.evaluate(() => document.activeElement?.closest(".part.panel") != null);
}

function templateIconOnCanvas(webview: FrameLocator, elementId: string): Promise<string | null> {
    return webview
        .locator(`.djs-shape[data-element-id="${elementId}"] .djs-visual image`)
        .first()
        .getAttribute("href");
}

const suite = smokeSuite({
    name: "bpmn-editor",
    workspace: fixtures(BPMN_FILE, TEMPLATED_FILE, ".camunda"),
});
const { vscode } = suite;

const openTemplatedDiagram = () =>
    suite.open(
        TEMPLATED_FILE,
        async (webview) => (await templateIconOnCanvas(webview, "Task_HttpsIcon")) !== null,
    );

describe("the BPMN editor of the packaged extension in a real VS Code", () => {
    it("opens a BPMN file in the BPMN custom editor and renders its diagram", async () => {
        const webview = await suite.open(BPMN_FILE, diagramRendered);

        expect(await taskLabel(webview)).toBe(ORIGINAL_TASK_NAME);
    });

    it("renames a task through direct editing, saves it and undoes the rename in the file", async () => {
        const file = suite.file(BPMN_FILE);
        const webview = await suite.open(BPMN_FILE, diagramRendered);
        await webview.locator(`.djs-shape[data-element-id="${TASK_ID}"] > .djs-hit`).dblclick();
        const textBox = webview.locator(".djs-direct-editing-content");
        await textBox.waitFor({ state: "visible" });
        await textBox.fill(RENAMED_TASK_NAME);
        await vscode().page.keyboard.press("Enter");
        await textBox.waitFor({ state: "hidden" });
        await expect.poll(() => taskLabel(webview)).toBe(RENAMED_TASK_NAME);
        await expect.poll(() => vscode().isActiveTabDirty()).toBe(true);

        await vscode().page.keyboard.press(`${COMMAND_KEY}+s`);

        await expect.poll(() => vscode().isActiveTabDirty()).toBe(false);
        await expect.poll(() => taskNameInFile(file)).toBe(RENAMED_TASK_NAME);

        await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);

        await expect.poll(() => taskLabel(webview)).toBe(ORIGINAL_TASK_NAME);
        await expect.poll(() => vscode().isActiveTabDirty()).toBe(true);
        await vscode().page.keyboard.press(`${COMMAND_KEY}+s`);
        await expect.poll(() => taskNameInFile(file)).toBe(ORIGINAL_TASK_NAME);
    });

    it("undoes an own edit once by Ctrl+Z, on the editor's own history, and redoes it by Ctrl+Y", async () => {
        const file = suite.file(BPMN_FILE);
        const webview = await suite.open(BPMN_FILE, diagramRendered);
        await renameTask(webview, file, RENAMED_TASK_NAME);
        await renameTask(webview, file, "Pack order");
        await vscode().takeDocumentChanges(file);
        await clickEmptyCanvas(webview);

        await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);

        await expect.poll(() => taskLabel(webview)).toBe(RENAMED_TASK_NAME);
        await settle(webview);
        expect(nameInText(await documentText(file), TASK_ID)).toBe(RENAMED_TASK_NAME);
        // VS Code's document undo would report "undo"; the editor's own undo is a normal edit.
        expect(await vscode().takeDocumentChanges(file)).toEqual([{ reason: "edit" }]);

        await vscode().page.keyboard.press(`${COMMAND_KEY}+y`);

        await expect.poll(() => taskLabel(webview)).toBe("Pack order");
        await settle(webview);
        expect(await vscode().takeDocumentChanges(file)).toEqual([{ reason: "edit" }]);
    });

    it("takes back nothing by Ctrl+Z after a peer-like rename of the element it renamed, and says once why", async () => {
        const file = suite.file(BPMN_FILE);
        const webview = await suite.open(BPMN_FILE, diagramRendered);
        await renameTask(webview, file, RENAMED_TASK_NAME);
        await renameTaskLikeAPeer(webview);
        await vscode().takeDocumentChanges(file);
        await clickEmptyCanvas(webview);

        await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);

        await undoHistoryHint(webview, OUTSIDE_CHANGE_HINT).waitFor({ state: "visible" });
        await vscode().page.keyboard.press(`${COMMAND_KEY}+y`);
        await settle(webview);
        expect(nameInText(await documentText(file), TASK_ID)).toBe(PEER_TASK_NAME);
        expect(await vscode().takeDocumentChanges(file)).toEqual([]);
    });

    it("undoes its own edit by Ctrl+Z after a peer-like rename of another element, keeps the peer's, and says nothing", async () => {
        const file = suite.file(BPMN_FILE);
        const webview = await suite.open(BPMN_FILE, diagramRendered);
        await renameTask(webview, file, RENAMED_TASK_NAME);
        await renameEndEventLikeAPeer(webview);
        await vscode().takeDocumentChanges(file);
        await clickEmptyCanvas(webview);

        await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);

        await expect.poll(() => taskLabel(webview)).toBe(ORIGINAL_TASK_NAME);
        await settle(webview);
        const text = await documentText(file);
        expect(nameInText(text, TASK_ID)).toBe(ORIGINAL_TASK_NAME);
        expect(nameInText(text, END_EVENT_ID)).toBe("Order verified");
        expect(await vscode().takeDocumentChanges(file)).toEqual([{ reason: "edit" }]);
        expect(await webview.locator(".undo-history-hint").isVisible()).toBe(false);
    });

    it("takes back no outside change by Ctrl+Z or Ctrl+Y with the focus in the Problems view", async () => {
        const file = suite.file(BPMN_FILE);
        const webview = await suite.open(BPMN_FILE, diagramRendered);
        await renameTask(webview, file, RENAMED_TASK_NAME);
        await renameTaskLikeAPeer(webview);
        await vscode().takeDocumentChanges(file);
        await vscode().executeCommand("workbench.panel.markers.view.focus");
        await expect.poll(panelFocused).toBe(true);

        await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);

        await undoHistoryHint(webview, OUTSIDE_CHANGE_HINT).waitFor({ state: "visible" });
        await vscode().page.keyboard.press(`${COMMAND_KEY}+y`);
        await settle(webview);
        expect(nameInText(await documentText(file), TASK_ID)).toBe(PEER_TASK_NAME);
        expect(await vscode().takeDocumentChanges(file)).toEqual([]);
        expect(await panelFocused()).toBe(true);
    });

    it("undoes the typing in a Deploy view field, not the diagram, while the BPMN tab is active", async () => {
        const file = suite.file(BPMN_FILE);
        const webview = await suite.open(BPMN_FILE, diagramRendered);
        await renameTask(webview, file, RENAMED_TASK_NAME);
        await vscode().takeDocumentChanges(file);
        await vscode().executeCommand("bpmn-modeler.deploymentView.focus");
        const deploy = await vscode().viewWebview(DEPLOYMENT_NAME_FIELD);
        const field = deploy.locator(DEPLOYMENT_NAME_FIELD);
        await expect.poll(() => field.inputValue()).toBe("smoke");
        await field.click();
        await vscode().page.keyboard.press("End");
        await vscode().page.keyboard.type("-order");
        await expect.poll(() => field.inputValue()).toBe("smoke-order");

        await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);

        await expect.poll(() => field.inputValue()).toBe("smoke");
        await settle(webview);
        expect(nameInText(await documentText(file), TASK_ID)).toBe(RENAMED_TASK_NAME);
        expect(await vscode().takeDocumentChanges(file)).toEqual([]);
    });

    it("undoes an own edit from the palette's Undo in Diagram", async () => {
        const file = suite.file(BPMN_FILE);
        const webview = await suite.open(BPMN_FILE, diagramRendered);
        await renameTask(webview, file, RENAMED_TASK_NAME);
        await vscode().takeDocumentChanges(file);

        await vscode().runCommand("Undo in Diagram");

        await expect
            .poll(async () => nameInText(await documentText(file), TASK_ID))
            .toBe(ORIGINAL_TASK_NAME);
        expect(await vscode().takeDocumentChanges(file)).toEqual([{ reason: "edit" }]);
    });

    // VS Code's built-in undo and redo, which Ctrl+Z's binding does not reach.
    it.each([
        [
            "Edit > Undo and Redo in the menu bar",
            () => vscode().runMenuBarItem("Edit", "Undo"),
            () => vscode().runMenuBarItem("Edit", "Redo"),
        ],
        [
            "the palette's built-in Undo and Redo",
            () => vscode().runCommand("Undo", { exact: true }),
            () => vscode().runCommand("Redo", { exact: true }),
        ],
    ])(
        "takes back nothing by %s after a peer-like rename of the element it renamed, and says once why",
        async (_, undo, redo) => {
            const file = suite.file(BPMN_FILE);
            const webview = await suite.open(BPMN_FILE, diagramRendered);
            await renameTask(webview, file, RENAMED_TASK_NAME);
            await renameTaskLikeAPeer(webview);
            await vscode().takeDocumentChanges(file);

            await undo();

            await undoHistoryHint(webview, OUTSIDE_CHANGE_HINT).waitFor({ state: "visible" });
            await redo();
            await settle(webview);
            expect(nameInText(await documentText(file), TASK_ID)).toBe(PEER_TASK_NAME);
            expect(await vscode().takeDocumentChanges(file)).toEqual([]);
        },
    );

    it("undoes an own edit by Edit > Undo, on the editor's own history, and redoes it by Edit > Redo", async () => {
        const file = suite.file(BPMN_FILE);
        const webview = await suite.open(BPMN_FILE, diagramRendered);
        await renameTask(webview, file, RENAMED_TASK_NAME);
        await vscode().takeDocumentChanges(file);

        await vscode().runMenuBarItem("Edit", "Undo");

        await expect.poll(() => taskLabel(webview)).toBe(ORIGINAL_TASK_NAME);
        await settle(webview);
        expect(nameInText(await documentText(file), TASK_ID)).toBe(ORIGINAL_TASK_NAME);
        expect(await vscode().takeDocumentChanges(file)).toEqual([{ reason: "edit" }]);

        await vscode().runMenuBarItem("Edit", "Redo");

        await expect.poll(() => taskLabel(webview)).toBe(RENAMED_TASK_NAME);
        await settle(webview);
        expect(await vscode().takeDocumentChanges(file)).toEqual([{ reason: "edit" }]);
    });

    it("undoes the typing in the Search input by Ctrl+Z, not the diagram, while the BPMN tab is active", async () => {
        const file = suite.file(BPMN_FILE);
        const webview = await suite.open(BPMN_FILE, diagramRendered);
        await renameTask(webview, file, RENAMED_TASK_NAME);
        await vscode().takeDocumentChanges(file);
        await vscode().executeCommand("workbench.action.findInFiles");
        const search = vscode()
            .page.locator(".search-view .search-widget .search-container .monaco-inputbox .input")
            .first();
        await search.waitFor({ state: "visible" });
        const before = await search.inputValue();
        await vscode().page.keyboard.press("End");
        // One character: the Search textarea's undo takes back one typed character per step.
        await vscode().page.keyboard.type("o");
        await expect.poll(() => search.inputValue()).toBe(`${before}o`);

        await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);

        await expect.poll(() => search.inputValue()).toBe(before);
        await settle(webview);
        expect(nameInText(await documentText(file), TASK_ID)).toBe(RENAMED_TASK_NAME);
        expect(await vscode().takeDocumentChanges(file)).toEqual([]);
    });

    it("leaves Edit > Undo in the file's text tab VS Code's undo of the document", async () => {
        const file = suite.file(BPMN_FILE);
        await suite.open(BPMN_FILE, diagramRendered);
        await vscode().openFileWith(file, "default");
        const lines = vscode().page.locator(
            ".editor-group-container.active .monaco-editor .view-lines",
        );
        // The reset before the test can leave a change record of its own.
        await vscode().takeDocumentChanges(file);
        await lines.click();
        await vscode().page.keyboard.press(`${COMMAND_KEY}+End`);
        await vscode().page.keyboard.press("Enter");
        await expect.poll(() => vscode().takeDocumentChanges(file)).toEqual([{ reason: "edit" }]);

        await vscode().runMenuBarItem("Edit", "Undo");

        await expect.poll(() => vscode().takeDocumentChanges(file)).toEqual([{ reason: "undo" }]);
    });

    it("undoes and redoes an own edit after a tab switch, on the editor's own history", async () => {
        const file = suite.file(BPMN_FILE);
        let webview = await suite.open(BPMN_FILE, diagramRendered);
        await renameTask(webview, file, RENAMED_TASK_NAME);
        await openTemplatedDiagram();
        webview = await suite.open(
            BPMN_FILE,
            async (shown) => (await taskLabel(shown)) === RENAMED_TASK_NAME,
        );
        await vscode().takeDocumentChanges(file);
        await clickEmptyCanvas(webview);

        await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);

        await expect.poll(() => taskLabel(webview)).toBe(ORIGINAL_TASK_NAME);
        await settle(webview);
        expect(nameInText(await documentText(file), TASK_ID)).toBe(ORIGINAL_TASK_NAME);
        expect(await vscode().takeDocumentChanges(file)).toEqual([{ reason: "edit" }]);
        expect(await webview.locator(".undo-history-hint").isVisible()).toBe(false);

        await vscode().page.keyboard.press(`${COMMAND_KEY}+y`);

        await expect.poll(() => taskLabel(webview)).toBe(RENAMED_TASK_NAME);
        await settle(webview);
        expect(await vscode().takeDocumentChanges(file)).toEqual([{ reason: "edit" }]);
    });

    it("redoes an undone edit after a tab switch", async () => {
        const file = suite.file(BPMN_FILE);
        let webview = await suite.open(BPMN_FILE, diagramRendered);
        await renameTask(webview, file, RENAMED_TASK_NAME);
        await clickEmptyCanvas(webview);
        await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);
        await expect
            .poll(async () => nameInText(await documentText(file), TASK_ID))
            .toBe(ORIGINAL_TASK_NAME);
        await openTemplatedDiagram();
        webview = await suite.open(
            BPMN_FILE,
            async (shown) => (await taskLabel(shown)) === ORIGINAL_TASK_NAME,
        );
        await vscode().takeDocumentChanges(file);
        await clickEmptyCanvas(webview);

        await vscode().page.keyboard.press(`${COMMAND_KEY}+y`);

        await expect.poll(() => taskLabel(webview)).toBe(RENAMED_TASK_NAME);
        await settle(webview);
        expect(nameInText(await documentText(file), TASK_ID)).toBe(RENAMED_TASK_NAME);
        expect(await vscode().takeDocumentChanges(file)).toEqual([{ reason: "edit" }]);
    });

    it("draws an outside change made while the tab was hidden, and Ctrl+Z says why once it is shown", async () => {
        const file = suite.file(BPMN_FILE);
        let webview = await suite.open(BPMN_FILE, diagramRendered);
        await renameTask(webview, file, RENAMED_TASK_NAME);
        const bpmnFrame = await vscode().visibleWebviewName();
        await openTemplatedDiagram();

        // A WorkspaceEdit of another extension, as designIQ applies a peer's change.
        await vscode().replaceInDocuments(
            "file",
            `name="${RENAMED_TASK_NAME}"`,
            `name="${PEER_TASK_NAME}"`,
        );
        await expect
            .poll(async () => nameInText(await documentText(file), TASK_ID))
            .toBe(PEER_TASK_NAME);
        // The first push of a quiet period imports at once, at the hidden cadence too.
        await expect
            .poll(() => taskLabel(vscode().webviewNamed(bpmnFrame)), { timeout: 5_000 })
            .toBe(PEER_TASK_NAME);
        webview = await suite.open(
            BPMN_FILE,
            async (shown) => (await taskLabel(shown)) === PEER_TASK_NAME,
        );
        await vscode().takeDocumentChanges(file);
        await clickEmptyCanvas(webview);

        await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);

        await undoHistoryHint(webview, OUTSIDE_CHANGE_HINT).waitFor({ state: "visible" });
        await settle(webview);
        expect(nameInText(await documentText(file), TASK_ID)).toBe(PEER_TASK_NAME);
        expect(await vscode().takeDocumentChanges(file)).toEqual([]);
    });

    it("takes back nothing by Ctrl+Z after Reload Modeler, and says why", async () => {
        const file = suite.file(BPMN_FILE);
        let webview = await suite.open(BPMN_FILE, diagramRendered);
        await renameTask(webview, file, RENAMED_TASK_NAME);

        await vscode().executeCommand("bpmn-modeler.reloadModeler");
        webview = await suite.open(
            BPMN_FILE,
            async (shown) => (await taskLabel(shown)) === RENAMED_TASK_NAME,
        );
        await vscode().takeDocumentChanges(file);
        await clickEmptyCanvas(webview);
        await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);

        await undoHistoryHint(webview, PAGE_REBUILT_HINT).waitFor({ state: "visible" });
        await settle(webview);
        expect(nameInText(await documentText(file), TASK_ID)).toBe(RENAMED_TASK_NAME);
        expect(await vscode().takeDocumentChanges(file)).toEqual([]);
    });

    it("formats no diagram hidden behind its text tab, asks to focus it, and leaves Shift+Alt+F to the text tab", async () => {
        const file = suite.file(BPMN_FILE);
        await suite.open(BPMN_FILE, diagramRendered);
        await vscode().openFileWith(file, "default");
        const focusHint = vscode()
            .page.locator(".notifications-toasts .notification-toast")
            .filter({ hasText: FOCUS_DIAGRAM_HINT });
        await vscode().takeDocumentChanges(file);

        await vscode().executeCommand("bpmn-modeler.formatDiagram");

        await focusHint.first().waitFor({ state: "visible" });
        expect(await vscode().takeDocumentChanges(file)).toEqual([]);

        await vscode().executeCommand("notifications.clearAll");
        await focusHint.first().waitFor({ state: "detached" });
        await vscode().page.keyboard.press("Shift+Alt+KeyF");
        // Longer than a refusal takes to show its notice.
        await new Promise((resolve) => setTimeout(resolve, 1_000));
        expect(await focusHint.count()).toBe(0);
    });

    it("takes back nothing by Ctrl+Z after the tab is closed and the file reopened, and says why", async () => {
        // The extension remembers closed editors per file across tests; only this one closes this file.
        const reopenedFile = "reopened.bpmn";
        const file = suite.file(reopenedFile);
        await copyFile(suite.file(BPMN_FILE), file);
        let webview = await suite.open(reopenedFile, diagramRendered);
        await renameTask(webview, file, RENAMED_TASK_NAME);
        await vscode().page.keyboard.press(`${COMMAND_KEY}+s`);
        await expect.poll(() => vscode().isActiveTabDirty()).toBe(false);
        await vscode().closeEditorTab(/^reopened\.bpmn/);

        webview = await suite.open(
            reopenedFile,
            async (shown) => (await taskLabel(shown)) === RENAMED_TASK_NAME,
        );
        await vscode().takeDocumentChanges(file);
        await clickEmptyCanvas(webview);
        await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);

        await undoHistoryHint(webview, PAGE_REBUILT_HINT).waitFor({ state: "visible" });
        await settle(webview);
        expect(await taskLabel(webview)).toBe(RENAMED_TASK_NAME);
        expect(nameInText(await documentText(file), TASK_ID)).toBe(RENAMED_TASK_NAME);
        expect(await vscode().takeDocumentChanges(file)).toEqual([]);
    });

    it("keeps the history across a save with the final-newline and trim save participants on", async () => {
        const file = suite.file(BPMN_FILE);
        await vscode().setSetting("files.insertFinalNewline", true);
        await vscode().setSetting("files.trimTrailingWhitespace", true);
        try {
            const webview = await suite.open(BPMN_FILE, diagramRendered);
            await renameTask(webview, file, RENAMED_TASK_NAME);
            await vscode().takeDocumentChanges(file);
            await vscode().page.keyboard.press(`${COMMAND_KEY}+s`);
            await expect.poll(() => vscode().isActiveTabDirty()).toBe(false);
            // Our export ends with a line break and trims nothing, so the participants find no change.
            expect(await vscode().takeDocumentChanges(file)).toEqual([]);
            await clickEmptyCanvas(webview);

            await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);

            await expect.poll(() => taskLabel(webview)).toBe(ORIGINAL_TASK_NAME);
            await expect
                .poll(async () => nameInText(await documentText(file), TASK_ID))
                .toBe(ORIGINAL_TASK_NAME);
            expect(await vscode().takeDocumentChanges(file)).toEqual([{ reason: "edit" }]);
        } finally {
            await vscode().setSetting("files.insertFinalNewline", false);
            await vscode().setSetting("files.trimTrailingWhitespace", false);
        }
    });

    it("asks nothing and writes nothing when a text edit beside empties the diagram, says it is empty, and draws the restored text", async () => {
        const file = suite.file(BPMN_FILE);
        const original = await readFile(file, "utf8");
        const webview = await suite.open(BPMN_FILE, diagramRendered);
        const picker = vscode().page.locator(".quick-input-widget");
        const emptyBanner = webview.locator(".read-only-banner[role='alert']", {
            hasText: "This file is empty right now.",
        });
        const documentText = async () =>
            (await vscode().documentTexts("file")).find((document) => document.path === file)?.text;

        for (let attempt = 1; attempt <= 5; attempt++) {
            await vscode().setDocumentText(file, "");
            // The banner waits out its delay; a platform pick would have opened within 50 ms.
            await emptyBanner.waitFor({ state: "visible" });
            expect(await webview.locator("[data-read-only-shown]").count()).toBe(1);
            expect(await picker.isVisible()).toBe(false);
            expect(await documentText()).toBe("");

            const restoredName = `Restored ${attempt}`;
            await vscode().setDocumentText(
                file,
                original.replace(`name="${ORIGINAL_TASK_NAME}"`, `name="${restoredName}"`),
            );

            await expect.poll(() => taskLabel(webview)).toBe(restoredName);
            await emptyBanner.waitFor({ state: "detached" });
            expect(await picker.isVisible()).toBe(false);
        }
    });

    it("fits the panned-away diagram back into view from the canvas button", async () => {
        const webview = await suite.open(BPMN_FILE, diagramRendered);
        const canvas = await webview.locator(".djs-container").boundingBox();
        if (!canvas) throw new Error("The canvas is not visible");
        await vscode().page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
        await vscode().page.mouse.wheel(2000, 1500);
        await expect.poll(() => diagramInView(webview)).toBe(false);
        await settle(webview);
        await suite.screenshot("bpmn-fit-before");

        await webview.getByRole("button", { name: "Fit to view" }).click();

        await expect.poll(() => diagramInView(webview)).toBe(true);
        await settle(webview);
        await suite.screenshot("bpmn-fit-after");
    });

    it("zooms the canvas, and never the workbench, by the zoom keys, and leaves the IDE its 0 outside the canvas", async () => {
        const webview = await suite.open(BPMN_FILE, diagramRendered);
        const workbench = await workbenchZoom();
        // The control: where the webview does not hold the key, the workbench zooms by it.
        await vscode().executeCommand("workbench.action.focusSideBar");
        await vscode().page.keyboard.press(`${COMMAND_KEY}+Equal`);
        await expect.poll(workbenchZoom).toBeGreaterThan(workbench);
        await vscode().executeCommand("workbench.action.zoomReset");
        await expect.poll(workbenchZoom).toBe(workbench);

        await webview.getByRole("button", { name: /^Zoom to 100%/ }).click();
        await expect.poll(() => zoomLevel(webview)).toBe("100%");
        await vscode().page.keyboard.press(`${COMMAND_KEY}+Equal`);
        await expect.poll(() => zoomLevel(webview)).toBe("135%");
        await vscode().page.keyboard.press(`${COMMAND_KEY}+Digit0`);
        await expect.poll(() => zoomLevel(webview)).toBe("100%");
        await settle(webview);
        expect(await workbenchZoom()).toBe(workbench);
        expect(await sideBarFocused()).toBe(false);

        // A real click: a script's focus() would not give the frame the keyboard.
        await webview
            .locator("#js-properties-panel .bio-properties-panel-group-header")
            .first()
            .click();
        await webview
            .locator("#js-properties-panel input.bio-properties-panel-input:visible")
            .first()
            .click();
        await vscode().page.keyboard.press(`${COMMAND_KEY}+Equal`);
        await settle(webview);
        expect(await workbenchZoom()).toBe(workbench);
        await vscode().page.keyboard.press(`${COMMAND_KEY}+Digit0`);

        await expect.poll(sideBarFocused).toBe(true);
        expect(await zoomLevel(webview)).toBe("100%");
    });

    it("marks the fit button once Escape hands the canvas the keyboard from the properties panel", async () => {
        const webview = await suite.open(BPMN_FILE, diagramRendered);
        const container = webview.locator(".bjs-container .djs-container");
        await webview
            .locator("#js-properties-panel .bio-properties-panel-group-header")
            .first()
            .click();
        expect(await canvasFocusMarked(container)).toBe(false);

        await vscode().page.keyboard.press("Escape");

        await expect.poll(() => canvasFocusMarked(container)).toBe(true);
        await settle(webview);
        await suite.screenshot("bpmn-canvas-focus");
    });

    it("renders data: and https: element-template icons", async () => {
        const webview = await openTemplatedDiagram();

        expect(await templateIconOnCanvas(webview, "Task_DataIcon")).toMatch(
            /^data:image\/svg\+xml/,
        );
        expect(await templateIconOnCanvas(webview, "Task_HttpsIcon")).toBe(HTTPS_ICON);
        await selectElement(webview, "Task_HttpsIcon");
        await webview
            .locator(`#js-properties-panel img[src="${HTTPS_ICON}"]`)
            .first()
            .waitFor({ state: "attached" });
    });

    it("renders data: and https: element-template icons in View mode", async () => {
        const webview = await openTemplatedDiagram();

        await switchMode(webview, "view");

        await expect
            .poll(() => templateIconOnCanvas(webview, "Task_DataIcon"))
            .toMatch(/^data:image\/svg\+xml/);
        await expect.poll(() => templateIconOnCanvas(webview, "Task_HttpsIcon")).toBe(HTTPS_ICON);
        await settle(webview);
        await suite.screenshot("bpmn-view-template-icons");
    });

    it("switches between View, Design and Implement", async () => {
        const webview = await suite.open(BPMN_FILE, diagramRendered);

        for (const mode of ["view", "design", "implement"]) {
            await switchMode(webview, mode);
            expect(await diagramRendered(webview)).toBe(true);
        }
    });

    it("edits a script task's expression in the FEEL editor", async () => {
        const webview = await openTemplatedDiagram();
        await switchMode(webview, "implement");
        await selectElement(webview, "Task_Script");
        const expression = webview.locator('[data-entry-id="scriptExpression"] .cm-content');
        if (!(await expression.isVisible())) {
            await webview
                .locator('[data-group-id="group-script"] .bio-properties-panel-group-header')
                .click();
        }

        await expression.click();
        await vscode().page.keyboard.press("Control+Space");
        await vscode().page.keyboard.press("Escape");

        expect(await expression.textContent()).toContain("1 + 1");
    });

    it("copies the diagram as SVG from the command palette", async () => {
        await openTemplatedDiagram();

        await vscode().runCommand("Copy Diagram as SVG");

        await expect
            .poll(() => vscode().clipboardText())
            .toContain('data-element-id="Task_Script"');
    });

    // Proves the collector sees violations, so a test that reports none means something.
    it("reports a script the BPMN webview's policy blocks", async () => {
        const webview = await suite.open(BPMN_FILE, diagramRendered);

        await webview.locator("html").evaluate(() => {
            const injectedScript = document.createElement("script");
            injectedScript.textContent = "document.body.dataset.cspProbe = 'ran'";
            document.head.append(injectedScript);
        });

        await expect.poll(() => vscode().cspViolations.join("\n")).toContain("script-src");
        expect(await webview.locator("body").getAttribute("data-csp-probe")).toBeNull();
        // The suite fails a test that leaves a violation behind; this one made its own.
        vscode().takeCspViolations();
    });
});
