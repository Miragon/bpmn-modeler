import { readdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import type { FrameLocator, Locator } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";

import { generateLargeC7Model } from "../../../../scripts/perf/largeBpmnModel.mjs";
import { diagramRendered, settle } from "./support/modeler";
import { fixtures, smokeSuite } from "./support/smokeSuite";
import { COMMAND_KEY } from "./vscodeSession";

const SMALL_FILE = "hidden-script.bpmn";
/** Imports slowly enough that the extension parks its page once it is hidden. */
const LARGE_FILE = "large-script.bpmn";
const LARGE_SHAPE = { rows: 60, perRow: 50 };
const SCRIPT_TASK_ID = "Task_Script";
const SCRIPT_FOLDER = join(".camunda", "tmp", "scripting");
const PAGE_REBUILT_HINT = "Undo history was reset when this editor was closed or reloaded.";
const DEPLOYMENT_TARGET = "Smoke engine";
const OUTSIDE_CHANGES = 20;

/** A Camunda 7 engine that takes every deployment and keeps the bodies it was sent. */
interface StubEngine {
    readonly server: Server;
    readonly deployments: string[];
}

let engine: StubEngine | undefined;

async function startStubEngine(): Promise<StubEngine> {
    const deployments: string[] = [];
    const server = createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on("data", (chunk: Buffer) => chunks.push(chunk));
        request.on("end", () => {
            if (request.method === "POST" && request.url?.endsWith("/deployment/create")) {
                deployments.push(Buffer.concat(chunks).toString("utf8"));
            }
            response.writeHead(200, { "Content-Type": "application/json" });
            response.end(JSON.stringify({ id: `deployment-${deployments.length}` }));
        });
    });
    await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
    return { server, deployments };
}

async function writeDeploymentTarget(directory: string, { port }: AddressInfo): Promise<void> {
    const targets = {
        targets: [
            {
                name: DEPLOYMENT_TARGET,
                engine: "c7",
                endpoint: `http://127.0.0.1:${port}/engine-rest`,
                auth: { type: "none" },
            },
        ],
    };
    await writeFile(
        join(directory, ".camunda", "deployment-targets.json"),
        JSON.stringify(targets, undefined, 2),
    );
}

/** The large perf model with a JavaScript script task below its last row. */
async function writeLargeDiagram(directory: string): Promise<void> {
    const { xml } = generateLargeC7Model(LARGE_SHAPE);
    const scriptTop = 80 + LARGE_SHAPE.rows * 140;
    const withScript = xml
        .replace(
            "  </bpmn:process>",
            `    <bpmn:scriptTask id="${SCRIPT_TASK_ID}" name="Sum" scriptFormat="javascript"><bpmn:script>var sum = 1 + 1;</bpmn:script></bpmn:scriptTask>\n  </bpmn:process>`,
        )
        .replace(
            "    </bpmndi:BPMNPlane>",
            `      <bpmndi:BPMNShape id="${SCRIPT_TASK_ID}_di" bpmnElement="${SCRIPT_TASK_ID}"><dc:Bounds x="100" y="${scriptTop}" width="100" height="80" /></bpmndi:BPMNShape>\n    </bpmndi:BPMNPlane>`,
        );
    await writeFile(join(directory, LARGE_FILE), withScript);
}

async function largeDiagramRendered(webview: FrameLocator): Promise<boolean> {
    return (await webview.locator(`.djs-shape[data-element-id="${SCRIPT_TASK_ID}"]`).count()) > 0;
}

function nameInText(text: string | undefined, elementId: string): string | undefined {
    return text?.match(new RegExp(`id="${elementId}" name="([^"]*)"`))?.[1];
}

const suite = smokeSuite({
    name: "hidden-diagram",
    workspace: async (directory) => {
        await fixtures(SMALL_FILE, ".camunda")(directory);
        await writeLargeDiagram(directory);
        engine = await startStubEngine();
        await writeDeploymentTarget(directory, engine.server.address() as AddressInfo);
    },
});
const { vscode } = suite;

afterAll(async () => {
    const server = engine?.server;
    if (server) await new Promise((closed) => server.close(closed));
});

async function documentText(file: string): Promise<string | undefined> {
    return (await vscode().documentTexts("file")).find((document) => document.path === file)?.text;
}

async function scriptFile(): Promise<string | undefined> {
    const folder = suite.file(SCRIPT_FOLDER);
    const entries = await readdir(folder, { recursive: true }).catch(() => []);
    const file = entries.find((entry) =>
        entry.endsWith(join(SCRIPT_TASK_ID, "script-task", `${SCRIPT_TASK_ID}.js`)),
    );
    return file === undefined ? undefined : join(folder, file);
}

/**
 * Opens the diagram, has the extension write its script task's file, and
 * opens that file in the diagram's group, as a user does from the Explorer:
 * the diagram's page stays behind the script tab.
 */
async function hideBehindScriptTab(
    fileName: string,
    isRendered: (webview: FrameLocator) => Promise<boolean>,
): Promise<string> {
    await suite.open(fileName, isRendered);
    const frameName = await vscode().visibleWebviewName();
    await vscode().runCommand("Generate Script Files for Script Tasks");
    await expect.poll(scriptFile).toBeDefined();
    const script = (await scriptFile()) as string;
    await vscode().openFile(script);
    const scriptLines = vscode().page.locator(
        ".editor-group-container.active .monaco-editor .view-lines",
    );
    // Monaco draws spaces as no-break spaces.
    await expect.poll(() => scriptLines.textContent()).toContain("sum");
    await expect.poll(() => vscode().editorFrames().filter({ visible: true }).count()).toBe(0);
    await scriptLines.click();
    return frameName;
}

/** Types at the end of the script tab that holds the keyboard. */
async function typeInScript(text: string): Promise<void> {
    await vscode().page.keyboard.press(`${COMMAND_KEY}+End`);
    await vscode().page.keyboard.type(text);
}

async function documentHolds(file: string, ...texts: string[]): Promise<boolean> {
    const text = (await documentText(file)) ?? "";
    return texts.every((part) => text.includes(part));
}

function diagramLoaded(frameName: string): Promise<number> {
    return vscode().webviewNamed(frameName).locator(".djs-container").count();
}

/** bpmn-js draws an event's name as an external label element. */
function labelText(webview: FrameLocator, elementId: string): Promise<string | null> {
    return webview.locator(`.djs-element[data-element-id="${elementId}_label"] text`).textContent();
}

/** The plane of a diagram's text: what a layout of the diagram changes. */
function diagramInterchange(text: string | undefined): string | undefined {
    return text?.match(/<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>/)?.[0];
}

function quickPick(): Locator {
    return vscode().page.locator(".quick-input-widget");
}

async function scriptTabs(): Promise<string[]> {
    return (await vscode().tabsByGroup())
        .flat()
        .map(({ label }) => label)
        .filter((label) => label.endsWith(".js"));
}

function dialog(): Locator {
    return vscode().page.locator(".monaco-dialog-box");
}

/** Closes a diagram's tab with its close button, as a user does, and saves at the prompt. */
async function closeAndSave(fileName: string): Promise<void> {
    const tab = vscode().page.locator(".tabs-container .tab").filter({ hasText: fileName }).first();
    await tab.hover();
    await tab.locator(".tab-actions .action-label").first().click();
    await dialog()
        .getByRole("button", { name: /^Save$/ })
        .click();
    await tab.waitFor({ state: "detached" });
}

async function clickEmptyCanvas(webview: FrameLocator): Promise<void> {
    const canvas = await webview.locator(".djs-container").boundingBox();
    if (!canvas) throw new Error("The canvas is not visible");
    await vscode().page.mouse.click(canvas.x + canvas.width - 80, canvas.y + canvas.height - 80);
}

describe("a BPMN diagram hidden behind its script tab in a real VS Code", () => {
    it("writes typing in the script tab into the .bpmn within a second", async () => {
        const file = suite.file(SMALL_FILE);
        await hideBehindScriptTab(SMALL_FILE, diagramRendered);

        await typeInScript(" // typed while hidden");

        await expect
            .poll(() => documentHolds(file, "// typed while hidden"), { timeout: 1_000 })
            .toBe(true);
        await suite.open(SMALL_FILE, diagramRendered);
        expect(await documentHolds(file, "// typed while hidden")).toBe(true);
    });

    it("keeps an outside change and the typing after it", async () => {
        const file = suite.file(SMALL_FILE);
        const frameName = await hideBehindScriptTab(SMALL_FILE, diagramRendered);

        // A WorkspaceEdit of another extension, as designIQ applies a peer's change.
        await vscode().replaceInDocuments("file", 'name="Check order"', 'name="Check stock"');
        await expect
            .poll(async () => nameInText(await documentText(file), "Task_Check"))
            .toBe("Check stock");
        await typeInScript(" // typed after an outside change");

        await expect.poll(() => documentHolds(file, "// typed after an outside change")).toBe(true);
        // A small page imports quickly, so it keeps importing while hidden.
        expect(await diagramLoaded(frameName)).toBe(1);
        const webview = await suite.open(SMALL_FILE, diagramRendered);
        await settle(webview);
        const text = await documentText(file);
        expect(nameInText(text, "Task_Check")).toBe("Check stock");
        expect(text).toContain("// typed after an outside change");
    });

    it("parks a large hidden diagram, which boots with every edit once shown", async () => {
        const file = suite.file(LARGE_FILE);
        const frameName = await hideBehindScriptTab(LARGE_FILE, largeDiagramRendered);
        await typeInScript(" // typed before the park");
        await expect.poll(() => documentHolds(file, "// typed before the park")).toBe(true);
        expect(await diagramLoaded(frameName)).toBe(1);

        await vscode().replaceInDocuments("file", 'name="Start 0"', 'name="Start zero"');

        await expect.poll(() => diagramLoaded(frameName)).toBe(0);
        await typeInScript(" // typed while parked");
        await expect
            .poll(() =>
                documentHolds(
                    file,
                    'name="Start zero"',
                    "// typed before the park",
                    "// typed while parked",
                ),
            )
            .toBe(true);

        const webview = await suite.open(LARGE_FILE, async (shown) =>
            ((await labelText(shown, "start_0")) ?? "").includes("Start zero"),
        );
        await settle(webview);
        expect(await documentHolds(file, "// typed before the park", "// typed while parked")).toBe(
            true,
        );
        await vscode().takeDocumentChanges(file);
        await clickEmptyCanvas(webview);
        await vscode().page.keyboard.press(`${COMMAND_KEY}+z`);

        await webview
            .locator(".undo-history-hint[role='status']", { hasText: PAGE_REBUILT_HINT })
            .waitFor({ state: "visible" });
        await settle(webview);
        expect(await vscode().takeDocumentChanges(file)).toEqual([]);
    });

    it("saves an edit typed while the large diagram is parked", async () => {
        const file = suite.file(LARGE_FILE);
        const frameName = await hideBehindScriptTab(LARGE_FILE, largeDiagramRendered);
        expect(await diagramLoaded(frameName)).toBe(1);
        await vscode().replaceInDocuments("file", 'name="Start 0"', 'name="Start zero"');
        await expect.poll(() => diagramLoaded(frameName)).toBe(0);
        await typeInScript(" // typed while parked");
        await expect.poll(() => documentHolds(file, "// typed while parked")).toBe(true);

        await vscode().runCommand("File: Save All");

        await expect
            .poll(async () => {
                const saved = await readFile(file, "utf8");
                return saved.includes("// typed while parked") && saved.includes("Start zero");
            })
            .toBe(true);
        expect(await documentHolds(file, "// typed while parked")).toBe(true);
    });

    it("merges an edit typed after twenty outside changes", async () => {
        const file = suite.file(SMALL_FILE);
        const frameName = await hideBehindScriptTab(SMALL_FILE, diagramRendered);

        let name = "Check order";
        for (let change = 1; change <= OUTSIDE_CHANGES; change++) {
            const next = `Check ${change}`;
            await vscode().replaceInDocuments("file", `name="${name}"`, `name="${next}"`);
            name = next;
        }
        await expect
            .poll(async () => nameInText(await documentText(file), "Task_Check"))
            .toBe(name);
        await typeInScript(" // typed after twenty outside changes");

        await expect
            .poll(() =>
                documentHolds(file, `name="${name}"`, "// typed after twenty outside changes"),
            )
            .toBe(true);
        expect(await diagramLoaded(frameName)).toBe(1);
        const webview = await suite.open(SMALL_FILE, async (shown) =>
            (
                (await shown
                    .locator('.djs-element[data-element-id="Task_Check"] text')
                    .textContent()) ?? ""
            ).includes(name),
        );
        await settle(webview);
        expect(
            await documentHolds(file, `name="${name}"`, "// typed after twenty outside changes"),
        ).toBe(true);
    });

    it("formats the script tab, not the diagram behind it", async () => {
        const file = suite.file(SMALL_FILE);
        await hideBehindScriptTab(SMALL_FILE, diagramRendered);
        await typeInScript("\nvar   later=2");
        await expect.poll(() => documentHolds(file, "var   later=2")).toBe(true);
        const before = diagramInterchange(await documentText(file));

        // The diagram's format key; on Linux its Alt opens the menu bar, which Escape closes.
        await vscode().page.keyboard.press("Shift+Alt+F");
        await vscode().page.keyboard.press("Escape");
        await vscode().runCommand("Format Document");

        await expect
            .poll(() => documentHolds(file, "var later = 2"), { timeout: 20_000 })
            .toBe(true);
        expect(diagramInterchange(await documentText(file))).toBe(before);
    });

    it("deploys an edit typed while the diagram is hidden", async () => {
        const file = suite.file(SMALL_FILE);
        await hideBehindScriptTab(SMALL_FILE, diagramRendered);
        await typeInScript(" // typed before the deploy");
        await expect.poll(() => documentHolds(file, "// typed before the deploy")).toBe(true);
        const deployed = engine?.deployments.length ?? 0;

        await vscode().runCommand("Deploy Diagram");

        // A retry finds the target its first attempt picked kept, and no picker.
        const target = quickPick()
            .locator(".monaco-list-row")
            .filter({ hasText: DEPLOYMENT_TARGET });
        await expect
            .poll(async () => {
                if (await target.isVisible()) await target.click();
                return engine?.deployments.length;
            })
            .toBe(deployed + 1);
        expect(engine?.deployments.at(-1)).toContain("// typed before the deploy");
        expect(await readFile(file, "utf8")).toContain("// typed before the deploy");
    });

    it("saves an edit typed while the diagram is hidden when its tab is closed", async () => {
        const file = suite.file(SMALL_FILE);
        await hideBehindScriptTab(SMALL_FILE, diagramRendered);
        await typeInScript(" // typed before the close");
        await expect.poll(() => documentHolds(file, "// typed before the close")).toBe(true);

        await closeAndSave(SMALL_FILE);

        await expect.poll(() => scriptTabs()).toEqual([]);
        expect(await readFile(file, "utf8")).toContain("// typed before the close");
    });
});
