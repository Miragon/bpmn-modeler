import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { FrameLocator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";

import {
    DIFF_LEGEND_SLOTS,
    compareFixtures,
    copyCompareFixture,
    expectMarked,
    expectNoChanges,
    legendSlots,
} from "./support/diff";
import { runGit } from "./support/git";
import { fileUri } from "./support/vscodeDriver";
import { diagramRendered, selectElement, settle } from "./support/modeler";
import { smokeSuite } from "./support/smokeSuite";

const BEFORE_FILE = "example.bpmn";
const AFTER_FILE = "example-v2.bpmn";
/** A Camunda 8 process whose two tasks change only in their zeebe extension elements. */
const XML_DIFF_BEFORE_FILE = "invoice.bpmn";
const XML_DIFF_AFTER_FILE = "invoice-v2.bpmn";
const CHECK_INVOICE_TASK_ID = "Activity_check_invoice";
const APPROVE_INVOICE_TASK_ID = "Activity_approve_invoice";
/** A Camunda 8 process with a templated task whose icon the XML stores, and a renamed task. */
const TEMPLATED_BEFORE_FILE = "templated.bpmn";
const TEMPLATED_AFTER_FILE = "templated-v2.bpmn";
const TEMPLATED_TASK_ID = "Task_DataIcon";
const RENAMED_TASK_ID = "Task_Check";
const SHOW_XML_CHANGES_ENTRY = '.djs-context-pad [data-action="element-xml-changes"]';
/** Rounding of fractional zoom offsets apart, the two panes of a synchronised viewport place an element alike. */
const PANE_ALIGNMENT_TOLERANCE_PX = 2;
/** A Git repository in the workspace whose committed process has a change in the working tree. */
const SCM_REPOSITORY_FOLDER = "scm-repository";
const SCM_FOLLOWING_REPOSITORY_FOLDER = "scm-following-repository";
const SCM_COMMITS_REPOSITORY_FOLDER = "scm-commits-repository";
const SCM_RESTORED_REPOSITORY_FOLDER = "scm-restored-repository";
const SCM_BRANCHES_REPOSITORY_FOLDER = "scm-branches-repository";
/** A file beside the process that changes too, so a comparison of branches is more than the diagram. */
const SCM_NOTES_FILE = "notes.txt";
const SCM_DIFF_FILE = "order.bpmn";
/** VS Code names a working-tree change in Source Control by its newer side only. */
const SCM_XML_DIFF_VERSIONS = `${SCM_DIFF_FILE} (Working Tree)`;

interface EditorGroupInWorkbench {
    top: number;
    bottom: number;
    tabs: string;
}

/** The workbench's editor groups from top to bottom, each with the text of its tabs. */
function editorGroupsTopToBottom(page: Page): Promise<EditorGroupInWorkbench[]> {
    return page.locator(".part.editor .editor-group-container").evaluateAll((groups) =>
        groups
            .map((group) => {
                const box = group.getBoundingClientRect();
                const tabs = [...group.querySelectorAll(".tabs-container .tab")];
                return {
                    top: box.top,
                    bottom: box.bottom,
                    tabs: tabs.map((tab) => tab.textContent ?? "").join(" | "),
                };
            })
            .sort((upper, lower) => upper.top - lower.top),
    );
}

interface ElementInPane {
    inView: boolean;
    left: number;
    top: number;
}

/** Where the element sits in the pane's canvas, relative to its top-left corner. */
function elementInPane(webview: FrameLocator, elementId: string): Promise<ElementInPane> {
    return webview.locator(".djs-container").evaluate((container, id) => {
        const view = container.getBoundingClientRect();
        const shape = container.querySelector(`.djs-shape[data-element-id="${id}"]`);
        if (!shape) throw new Error(`no shape ${id} on the canvas`);
        const box = shape.getBoundingClientRect();
        return {
            inView:
                box.left >= view.left &&
                box.right <= view.right &&
                box.top >= view.top &&
                box.bottom <= view.bottom,
            left: box.left - view.left,
            top: box.top - view.top,
        };
    }, elementId);
}

async function paneAlignment(
    before: FrameLocator,
    after: FrameLocator,
    elementId: string,
): Promise<{ inViewBefore: boolean; inViewAfter: boolean; aligned: boolean }> {
    const [inBefore, inAfter] = await Promise.all([
        elementInPane(before, elementId),
        elementInPane(after, elementId),
    ]);
    return {
        inViewBefore: inBefore.inView,
        inViewAfter: inAfter.inView,
        aligned:
            Math.abs(inBefore.left - inAfter.left) <= PANE_ALIGNMENT_TOLERANCE_PX &&
            Math.abs(inBefore.top - inAfter.top) <= PANE_ALIGNMENT_TOLERANCE_PX,
    };
}

function templateIconOnCanvas(webview: FrameLocator, elementId: string): Promise<string | null> {
    return webview
        .locator(`.djs-shape[data-element-id="${elementId}"] .djs-visual image`)
        .first()
        .getAttribute("href");
}

function selectedElementIds(webview: FrameLocator): Promise<string[]> {
    return webview
        .locator(".djs-shape.selected, .djs-connection.selected")
        .evaluateAll((elements) =>
            elements.map((element) => element.getAttribute("data-element-id") ?? ""),
        );
}

/** Monaco renders each space as a no-break space. */
async function textDiffLines(page: Page): Promise<string> {
    const sides = await page
        .locator(".part.editor .monaco-diff-editor .view-lines")
        .allTextContents();
    return sides.join("\n").replaceAll(" ", " ");
}

/**
 * Whether the pane's open context pad sits where it belongs: right of a
 * selected shape, level with its top, or centred just above a selected
 * connection's middle, and never over another shape. No pad and no selection
 * count as placed.
 */
function padPlacement(webview: FrameLocator): Promise<string> {
    return webview.locator("body").evaluate(() => {
        const entries = [...document.querySelectorAll(".djs-context-pad.open .entry")];
        const selected = document.querySelector(".djs-element.selected");
        if (!selected) return entries.length > 0 ? "a pad without a selection" : "placed";
        if (entries.length === 0) return "no pad on the selection";
        const pad = entries
            .map((entry) => entry.getBoundingClientRect())
            .map(({ left, top, right, bottom }) => ({ left, top, right, bottom }))
            .reduce((all, box) => ({
                left: Math.min(all.left, box.left),
                top: Math.min(all.top, box.top),
                right: Math.max(all.right, box.right),
                bottom: Math.max(all.bottom, box.bottom),
            }));
        const box = selected.getBoundingClientRect();
        const covered = [...document.querySelectorAll(".djs-shape:not(.djs-label)")]
            .filter((shape) => shape !== selected)
            .map((shape) => shape.querySelector(".djs-visual")!.getBoundingClientRect())
            .some(
                (shape) =>
                    shape.width > 0 &&
                    pad.left < shape.right &&
                    shape.left < pad.right &&
                    pad.top < shape.bottom &&
                    shape.top < pad.bottom,
            );
        if (covered) return "over another shape";
        const round = (value: number) => Math.round(value);
        if (selected.classList.contains("djs-connection")) {
            // The first path in the visual is the arrowhead in the connection's own defs.
            const line = selected.querySelector<SVGPathElement>(".djs-visual > path")!;
            const half = line.getPointAtLength(line.getTotalLength() / 2);
            const viewport = document.querySelector<SVGGElement>("svg > .viewport")!;
            const { a: scale, e, f } = viewport.transform.baseVal.consolidate()!.matrix;
            const svg = viewport.ownerSVGElement!.getBoundingClientRect();
            const middle = { x: svg.left + e + half.x * scale, y: svg.top + f + half.y * scale };
            const offCentre = (pad.left + pad.right) / 2 - middle.x;
            const gap = middle.y - pad.bottom;
            return Math.abs(offCentre) <= 4 && gap >= 0 && gap <= 16
                ? "placed"
                : `connection pad ${round(offCentre)} off centre, ${round(gap)} above the line`;
        }
        const dx = pad.left - box.right;
        const dy = pad.top - box.top;
        return dx >= 0 && dx <= 24 && Math.abs(dy) <= 4
            ? "placed"
            : `shape pad ${round(dx)} right of it, ${round(dy)} below its top`;
    });
}

const suite = smokeSuite({
    name: "bpmn-diff",
    workspace: compareFixtures({
        "example.bpmn": BEFORE_FILE,
        "example-b.bpmn": AFTER_FILE,
        "invoice.bpmn": XML_DIFF_BEFORE_FILE,
        "invoice-b.bpmn": XML_DIFF_AFTER_FILE,
        "templated.bpmn": TEMPLATED_BEFORE_FILE,
        "templated-b.bpmn": TEMPLATED_AFTER_FILE,
    }),
});
const { vscode } = suite;

/**
 * Compares two files from the Explorer's context menu, as a user does. The
 * first one is open by then: a webview that loads takes the focus, which
 * would close the menu.
 */
async function compareFromExplorer(beforeFile: string, afterFile: string) {
    await suite.open(beforeFile, diagramRendered);
    await vscode().runExplorerCommand([beforeFile, afterFile], "Compare Selected (BPMN)");
    return {
        before: await vscode().editorWebview('body[data-diff-side="before"]'),
        after: await vscode().editorWebview('body[data-diff-side="after"]'),
    };
}

/**
 * A Git repository in the workspace that committed the invoice process and
 * changed its Check invoice task in the working tree.
 */
async function repositoryWithWorkingTreeChange(folder: string): Promise<string> {
    const repository = suite.file(folder);
    await mkdir(repository);
    await copyCompareFixture("invoice.bpmn", join(repository, SCM_DIFF_FILE));
    await runGit(repository, "init", "-q");
    await runGit(repository, "add", SCM_DIFF_FILE);
    await runGit(repository, "commit", "-q", "--no-verify", "-m", "Add the order process");
    await copyCompareFixture("invoice-b.bpmn", join(repository, SCM_DIFF_FILE));
    return repository;
}

/**
 * A Git repository in the workspace whose `feature` branch changed the
 * invoice process's Check invoice task and a text file beside it, with a
 * working tree change of the text file, so Source Control lists the repository.
 */
async function repositoryWithBranchChange(folder: string): Promise<string> {
    const repository = suite.file(folder);
    await mkdir(repository);
    await copyCompareFixture("invoice.bpmn", join(repository, SCM_DIFF_FILE));
    await writeFile(join(repository, SCM_NOTES_FILE), "first\n");
    await runGit(repository, "init", "-q");
    await runGit(repository, "add", ".");
    await runGit(repository, "commit", "-q", "--no-verify", "-m", "Add the order process");
    await runGit(repository, "checkout", "-q", "-b", "feature");
    await copyCompareFixture("invoice-b.bpmn", join(repository, SCM_DIFF_FILE));
    await writeFile(join(repository, SCM_NOTES_FILE), "second\n");
    await runGit(repository, "commit", "-q", "--no-verify", "-am", "Change the order process");
    await writeFile(join(repository, SCM_NOTES_FILE), "third\n");
    return repository;
}

/** A file's version at `ref`, as the Git extension's `toGitUri` writes it. */
function gitUri(file: string, ref: string): { $uri: string } {
    return { $uri: `git:${file}?${encodeURIComponent(JSON.stringify({ path: file, ref }))}` };
}

/** Opens the diff of a file's last two commits, titled as the Source Control graph titles it, and returns the file. */
async function openDiffOfTwoCommits(folder: string): Promise<string> {
    const repository = await repositoryWithWorkingTreeChange(folder);
    await runGit(repository, "commit", "-q", "--no-verify", "-am", "Change the check");
    const file = join(repository, SCM_DIFF_FILE);
    // Git serves a version only once it has scanned the repository, which a listed change shows.
    await copyCompareFixture("invoice.bpmn", file);
    await vscode().setGitEnabled(true);
    await vscode().executeCommand("workbench.view.scm");
    await vscode()
        .page.locator(".scm-view .monaco-list-row .resource")
        .filter({ hasText: SCM_DIFF_FILE })
        .first()
        .waitFor();

    await vscode().executeCommand(
        "vscode.diff",
        gitUri(file, "HEAD~1"),
        gitUri(file, "HEAD"),
        `${SCM_DIFF_FILE} (HEAD~1) ↔ ${SCM_DIFF_FILE} (HEAD)`,
        { preview: false },
    );
    const after = await vscode().editorWebview('body[data-diff-side="after"]');
    await expectMarked(after, CHECK_INVOICE_TASK_ID, "diff-changed");
    return file;
}

describe("the BPMN visual diff in a real VS Code", () => {
    it("shows a BPMN file's changes in the visual diff under the shared legend", async () => {
        const { before, after } = await compareFromExplorer(BEFORE_FILE, AFTER_FILE);

        await expectMarked(after, "Activity_review", "diff-added");
        await expect.poll(() => after.locator(".diff-legend").textContent()).toContain("Added 2");
        await expect.poll(() => before.locator(".diff-side-label").textContent()).toBe(BEFORE_FILE);
        await expect.poll(() => after.locator(".diff-side-label").textContent()).toBe(AFTER_FILE);
        expect(await legendSlots(after)).toEqual(DIFF_LEGEND_SLOTS);
        expect(await after.locator(".diff-legend__swap-btn").isVisible()).toBe(true);

        // Next in one pane outlines the same change in both.
        await after.locator(".diff-legend__next-btn").click();
        await expect
            .poll(() => after.locator(".djs-element.diff-selected").count())
            .toBeGreaterThan(0);
        await settle(after);
        await suite.screenshot("bpmn-diff");
    });

    it("draws the element template icon a Camunda 8 model stores in both panes", async () => {
        const { before, after } = await compareFromExplorer(
            TEMPLATED_BEFORE_FILE,
            TEMPLATED_AFTER_FILE,
        );
        await expectMarked(after, RENAMED_TASK_ID, "diff-changed");

        for (const pane of [before, after]) {
            await expect
                .poll(() => templateIconOnCanvas(pane, TEMPLATED_TASK_ID))
                .toMatch(/^data:image\/svg\+xml/);
        }
        await settle(after);
        await suite.screenshot("bpmn-diff-template-icons");
    });

    it("opens the context pad of each change it steps to right of a shape or above a connection's middle, clear of every shape", async () => {
        const { before, after } = await compareFromExplorer(BEFORE_FILE, AFTER_FILE);
        await expectMarked(after, "Activity_review", "diff-added");

        for (let step = 1; step <= 5; step += 1) {
            await after.locator(".diff-legend__next-btn").click();
            for (const pane of [before, after]) {
                await expect.poll(() => padPlacement(pane)).toBe("placed");
            }
        }
    });

    it("shows an element's XML changes in a text diff below the BPMN diff that follows the selection", async () => {
        const page = vscode().page;
        const { before, after } = await compareFromExplorer(
            XML_DIFF_BEFORE_FILE,
            XML_DIFF_AFTER_FILE,
        );
        await expectMarked(after, CHECK_INVOICE_TASK_ID, "diff-changed");
        await expectMarked(after, APPROVE_INVOICE_TASK_ID, "diff-changed");
        expect(await editorGroupsTopToBottom(page)).toHaveLength(1);

        await selectElement(after, CHECK_INVOICE_TASK_ID);
        await after.locator(SHOW_XML_CHANGES_ENTRY).click();

        await expect
            .poll(async () => (await editorGroupsTopToBottom(page))[1]?.tabs ?? "")
            .toContain(CHECK_INVOICE_TASK_ID);
        const [diagramGroup, xmlGroup] = await editorGroupsTopToBottom(page);
        expect(diagramGroup.tabs).toContain(XML_DIFF_BEFORE_FILE);
        expect(diagramGroup.tabs).not.toContain(CHECK_INVOICE_TASK_ID);
        expect(xmlGroup.top).toBeGreaterThanOrEqual(diagramGroup.bottom - 1);
        await expect.poll(() => textDiffLines(page)).toContain("=invoice.totalAmount");
        const checkInvoiceDiff = await textDiffLines(page);
        expect(checkInvoiceDiff).toContain("=invoice.amount");
        expect(checkInvoiceDiff).toContain("rejectionReason");
        expect(checkInvoiceDiff).not.toContain("candidateGroups");
        // The group below shrinks both diagram panes; the selection stays in sight in both, alike.
        await expect
            .poll(() => paneAlignment(before, after, CHECK_INVOICE_TASK_ID))
            .toEqual({ inViewBefore: true, inViewAfter: true, aligned: true });
        await settle(after);
        await settle(page);
        await suite.screenshot("bpmn-diff-element-xml");

        await selectElement(after, APPROVE_INVOICE_TASK_ID);

        await expect
            .poll(async () => (await editorGroupsTopToBottom(page))[1]?.tabs ?? "")
            .toContain(APPROVE_INVOICE_TASK_ID);
        await expect.poll(() => textDiffLines(page)).toContain("accounting, management");
        expect(await textDiffLines(page)).not.toContain("=invoice.totalAmount");
        const groups = await editorGroupsTopToBottom(page);
        expect(groups).toHaveLength(2);
        expect(groups[1].tabs).not.toContain(CHECK_INVOICE_TASK_ID);
        await settle(after);
        await settle(page);
        await suite.screenshot("bpmn-diff-element-xml-follow");

        // A step selects the first change, Check invoice, in both panes, and the text diff follows it.
        await after.locator(".diff-legend__next-btn").click();

        await expect
            .poll(async () => (await editorGroupsTopToBottom(page))[1]?.tabs ?? "")
            .toContain(CHECK_INVOICE_TASK_ID);
        await expect.poll(() => textDiffLines(page)).toContain("=invoice.totalAmount");
        for (const pane of [before, after]) {
            await expect.poll(() => selectedElementIds(pane)).toEqual([CHECK_INVOICE_TASK_ID]);
        }
        expect(await after.locator(SHOW_XML_CHANGES_ENTRY).isVisible()).toBe(true);
        expect(await editorGroupsTopToBottom(page)).toHaveLength(2);
    });

    it("names both versions of a Source Control diff on its panes and in the title of an element's XML changes", async () => {
        const page = vscode().page;
        const repository = await repositoryWithWorkingTreeChange(SCM_REPOSITORY_FOLDER);

        await vscode().setGitEnabled(true);
        await vscode().openSourceControlChange(SCM_DIFF_FILE);
        const after = await vscode().editorWebview('body[data-diff-side="after"]');
        await expectMarked(after, CHECK_INVOICE_TASK_ID, "diff-changed");
        const before = await vscode().editorWebview('body[data-diff-side="before"]');
        await expect
            .poll(() => before.locator(".diff-side-label").textContent())
            .toBe("Old version: HEAD");
        await expect
            .poll(() => after.locator(".diff-side-label").textContent())
            .toBe("New version: Working Tree");

        await selectElement(after, CHECK_INVOICE_TASK_ID);
        await after.locator(SHOW_XML_CHANGES_ENTRY).click();

        await expect
            .poll(async () => (await editorGroupsTopToBottom(page))[1]?.tabs ?? "")
            .toContain(CHECK_INVOICE_TASK_ID);
        const [diagramGroup, xmlGroup] = await editorGroupsTopToBottom(page);
        expect(diagramGroup.tabs).toContain(SCM_DIFF_FILE);
        expect(xmlGroup.tabs).toContain("(XML)");
        expect(xmlGroup.tabs).toContain(SCM_DIFF_FILE);
        expect(xmlGroup.tabs).toContain(SCM_XML_DIFF_VERSIONS);
        await expect.poll(() => textDiffLines(page)).toContain("=invoice.totalAmount");
        expect(await textDiffLines(page)).toContain("=invoice.amount");
        await settle(after);
        await settle(page);
        await suite.screenshot("bpmn-scm-diff-element-xml");

        // Once the file has staged changes, Git reads a working tree change's base from the index.
        await runGit(repository, "add", SCM_DIFF_FILE);
        await copyCompareFixture("invoice.bpmn", join(repository, SCM_DIFF_FILE));
        for (const [change, oldVersion, newVersion] of [
            ["unstaged", "Old version: Index", "New version: Working Tree"],
            ["staged", "Old version: HEAD", "New version: Index"],
        ] as const) {
            // An open diff keeps the versions it opened with, so each change opens anew.
            await vscode().executeCommand("workbench.action.closeAllEditors");
            await vscode().openSourceControlChange(SCM_DIFF_FILE, change);
            const labelOf = async (side: "before" | "after") =>
                (await vscode().editorWebview(`body[data-diff-side="${side}"]`))
                    .locator(".diff-side-label")
                    .textContent();
            await expect.poll(() => labelOf("before")).toBe(oldVersion);
            await expect.poll(() => labelOf("after")).toBe(newVersion);
        }
    });

    it("opens a file as an editor beside the diff of two of its commits", async () => {
        const file = await openDiffOfTwoCommits(SCM_COMMITS_REPOSITORY_FOLDER);

        await vscode().executeCommand("vscode.open", fileUri(file), { preview: false });

        const modeler = await vscode().editorWebview(".djs-palette");
        expect(await modeler.locator("#js-properties-panel").count()).toBe(1);
    });

    it("restores a file as an editor beside its restored diff, which has no pane until it is shown", async () => {
        const file = await openDiffOfTwoCommits(SCM_RESTORED_REPOSITORY_FOLDER);
        await vscode().executeCommand("vscode.open", fileUri(file), { preview: false });
        await vscode().editorWebview(".djs-palette");

        await vscode().reloadWindow();

        const modeler = await vscode().editorWebview(".djs-palette");
        expect(await modeler.locator("#js-properties-panel").count()).toBe(1);
    });

    it("opens a diagram of a branch comparison, which VS Code shows as text, in the diagram diff from the editor title", async () => {
        const page = vscode().page;
        const repository = await repositoryWithBranchChange(SCM_BRANCHES_REPOSITORY_FOLDER);
        await vscode().setGitEnabled(true);
        await vscode().executeCommand("workbench.view.scm");
        await page
            .locator(".scm-view .monaco-list-row .resource")
            .filter({ hasText: SCM_NOTES_FILE })
            .first()
            .waitFor();
        const [diagram, notes] = [SCM_DIFF_FILE, SCM_NOTES_FILE].map((file) =>
            join(repository, file),
        );

        // As Git's Compare with… in the Source Control graph opens it: every file as a text diff in one tab.
        await vscode().executeCommand("vscode.changes", "main ↔ feature", [
            [fileUri(notes), gitUri(notes, "main"), gitUri(notes, "feature")],
            [fileUri(diagram), gitUri(diagram, "main"), gitUri(diagram, "feature")],
        ]);
        await page
            .locator(".editor-group-container.active .editor-actions")
            .locator('[aria-label^="Open Diagram Diff"]')
            .click();

        const after = await vscode().editorWebview('body[data-diff-side="after"]');
        await expectMarked(after, CHECK_INVOICE_TASK_ID, "diff-changed");
        const before = await vscode().editorWebview('body[data-diff-side="before"]');
        await expect
            .poll(() => before.locator(".diff-side-label").textContent())
            .toBe("Old version: main");
        await expect
            .poll(() => after.locator(".diff-side-label").textContent())
            .toBe("New version: feature");
        expect(await editorGroupsTopToBottom(page)).toEqual([
            expect.objectContaining({
                tabs: expect.stringContaining(
                    `${SCM_DIFF_FILE} (main) ↔ ${SCM_DIFF_FILE} (feature)`,
                ),
            }),
        ]);
        await settle(after);
        await suite.screenshot("bpmn-diff-from-branch-comparison");
    });

    it("follows its file's changes in an open Source Control diff: a restore, an edit on disk and a stage", async () => {
        const repository = await repositoryWithWorkingTreeChange(SCM_FOLLOWING_REPOSITORY_FOLDER);
        await vscode().setGitEnabled(true);
        await vscode().openSourceControlChange(SCM_DIFF_FILE);
        const after = await vscode().editorWebview('body[data-diff-side="after"]');
        await expectMarked(after, CHECK_INVOICE_TASK_ID, "diff-changed");

        await runGit(repository, "checkout", "--", SCM_DIFF_FILE);

        await expectNoChanges(after, CHECK_INVOICE_TASK_ID, "diff-changed");

        await copyCompareFixture("invoice-b.bpmn", join(repository, SCM_DIFF_FILE));

        await expectMarked(after, CHECK_INVOICE_TASK_ID, "diff-changed");

        // The old version of a working tree change is the index, which the stage moves to the new one.
        await runGit(repository, "add", SCM_DIFF_FILE);

        await expectNoChanges(after, CHECK_INVOICE_TASK_ID, "diff-changed");
    });

    // Theia hides a kept page with display: none, where an import may lay the diagram out wrong.
    it("imports a file changed while its diff was behind another tab only once the diff is shown", async () => {
        const { after } = await compareFromExplorer(BEFORE_FILE, AFTER_FILE);
        await expectMarked(after, "Activity_review", "diff-added");
        const afterFrame = await vscode().editorWebviewName('body[data-diff-side="after"]');
        const afterPath = suite.file(AFTER_FILE);
        await suite.open(XML_DIFF_BEFORE_FILE, diagramRendered);
        try {
            const beforeText = await readFile(suite.file(BEFORE_FILE), "utf8");
            await copyCompareFixture("example.bpmn", afterPath);
            await expect
                .poll(async () => {
                    const documents = await vscode().documentTexts("file");
                    return documents.find(({ path }) => path === afterPath)?.text;
                })
                .toBe(beforeText);
            // Longer than the diff's file change debounce: the hidden pane imports nothing.
            await new Promise((resolve) => setTimeout(resolve, 1_000));
            const addedReview = '.djs-element.diff-added[data-element-id="Activity_review"]';
            expect(await vscode().webviewNamed(afterFrame).locator(addedReview).count()).toBe(1);

            await vscode()
                .page.locator(".tabs-container .tab")
                .filter({ hasText: `${BEFORE_FILE} ↔ ${AFTER_FILE}` })
                .click();

            // The review task exists only in the changed version, so the shown pane drops it.
            const shown = vscode().webviewNamed(afterFrame);
            await expect
                .poll(() => shown.locator(".diff-legend__none").getAttribute("hidden"))
                .toBeNull();
            expect(
                await shown.locator('.djs-element[data-element-id="Activity_review"]').count(),
            ).toBe(0);
        } finally {
            await copyCompareFixture("example-b.bpmn", afterPath);
        }
    });
});
