import assert from "node:assert/strict";
import {
    createWriteStream,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, URL } from "node:url";

import { _electron as electron } from "playwright-core";

const appDirectory = fileURLToPath(new URL("../../", import.meta.url));
const executable = path.join(unpackedDirectory(), "miragon-bpmn-modeler");
const results = path.resolve(appDirectory, "../../test-results/standalone-smoke");
const TIMEOUT_MS = 120_000;
const PROMPT_ATTEMPT_MS = 10_000;

/** electron-builder names the folder after the architecture except on x64: `linux-arm64-unpacked`. */
function unpackedDirectory() {
    if (process.env.STANDALONE_UNPACKED_DIR) return process.env.STANDALONE_UNPACKED_DIR;
    const dist = path.join(appDirectory, "dist");
    const folder = existsSync(dist)
        ? readdirSync(dist).find((name) => /^linux-(.+-)?unpacked$/.test(name))
        : undefined;
    return path.join(dist, folder ?? "linux-unpacked");
}

async function poll(describeWait, probe, timeoutMs = TIMEOUT_MS) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const value = await probe().catch(() => undefined);
        if (value) return value;
        if (Date.now() > deadline)
            throw new Error(`timed out after ${timeoutMs} ms: ${describeWait}`);
        await delay(250);
    }
}

/** Settles as `promise` does, or rejects after `ms`; the timer does not keep the process alive once it settled. */
async function within(ms, promise, message) {
    const timer = new globalThis.AbortController();
    try {
        return await Promise.race([
            promise,
            delay(ms, undefined, { signal: timer.signal }).then(() => {
                throw new Error(message);
            }),
        ]);
    } finally {
        timer.abort();
    }
}

/** Playwright starts Electron as the leader of its own process group; its renderer and GPU helpers die with it. */
function killProcessGroup(child) {
    try {
        process.kill(-child.pid, "SIGKILL");
    } catch {
        child.kill("SIGKILL");
    }
}

/** Theia opens a splash window first; the workbench is the window that renders the shell. */
function workbenchWindow(app) {
    return poll("the workbench window", async () => {
        for (const page of app.windows()) {
            if (!page.isClosed() && (await page.locator("#theia-app-shell").count()) > 0) {
                return page;
            }
        }
        return undefined;
    });
}

/** The modeler renders in a webview, an iframe nested in the editor's iframe. */
function bpmnCanvasFrame(page, other) {
    return poll("a webview frame with a BPMN shape", async () => {
        for (const frame of page.frames()) {
            if (frame === other) continue;
            if ((await frame.locator(".djs-container .djs-shape").count()) > 0) return frame;
        }
        return undefined;
    });
}

/** The native save dialog is out of Playwright's reach; it answers with the target instead. */
async function createBpmnModel(app, page, target) {
    await app.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        dialog.showSaveDialogSync = () => filePath;
    }, target);

    const quickInput = page.locator(".quick-input-widget");
    const engine = quickInput.locator(".monaco-list-row", { hasText: "Camunda 8" }).first();
    // A webview that is still loading can take the focus and close the prompt; it is asked again.
    await poll("the engine prompt of New BPMN Model", async () => {
        if (await engine.isVisible()) return true;
        await page.keyboard.press("Escape");
        await page.keyboard.press("F1");
        await quickInput.waitFor({ state: "visible", timeout: PROMPT_ATTEMPT_MS });
        await page.keyboard.type("New BPMN Model");
        await quickInput
            .locator(".monaco-list-row", { hasText: "New BPMN Model" })
            .first()
            .waitFor({ state: "visible", timeout: PROMPT_ATTEMPT_MS });
        await page.keyboard.press("Enter");
        await engine.waitFor({ state: "visible", timeout: PROMPT_ATTEMPT_MS });
        return true;
    });
    await engine.click();

    await poll(`${target} with a BPMN definition`, async () =>
        readFileSync(target, "utf8").includes("definitions"),
    );
}

function editorTab(page, fileName) {
    return page.locator("#theia-main-content-panel .lm-TabBar-tab", { hasText: fileName });
}

/** The start event's label as the page lays it out; `undefined` while it has none. */
async function startEventLabel(canvas) {
    const label = canvas.locator('.djs-element[data-element-id="StartEvent_1_label"] text');
    if ((await label.count()) === 0) return undefined;
    return label
        .first()
        .evaluate((text) => ({ text: text.textContent, width: text.getBBox().width }));
}

describe("the packaged standalone app", () => {
    let app;
    let page;
    let home;
    let workspace;

    before(async () => {
        assert.ok(existsSync(executable), `package the app first: no ${executable}`);
        rmSync(results, { recursive: true, force: true });
        mkdirSync(results, { recursive: true });
        home = mkdtempSync(path.join(tmpdir(), "standalone-smoke-home-"));
        workspace = mkdtempSync(path.join(tmpdir(), "standalone-smoke-workspace-"));

        app = await electron.launch({
            executablePath: executable,
            // The container runs as root, where Chromium refuses its sandbox.
            args: ["--no-sandbox", workspace],
            env: {
                ...process.env,
                HOME: home,
                XDG_CONFIG_HOME: path.join(home, "config"),
                XDG_DATA_HOME: path.join(home, "data"),
                XDG_CACHE_HOME: path.join(home, "cache"),
            },
            timeout: TIMEOUT_MS,
        });
        const log = createWriteStream(path.join(results, "main-process.log"));
        app.process().stdout?.pipe(log);
        app.process().stderr?.pipe(log);
        page = await workbenchWindow(app);
        page.setDefaultTimeout(TIMEOUT_MS);
        page.on("console", (message) => {
            if (message.type() === "error") log.write(`[renderer] ${message.text()}\n`);
        });
    });

    after(async () => {
        await page?.screenshot({ path: path.join(results, "last.png") }).catch(() => {});
        // Theia asks before it closes a window with an unsaved editor, and the undo leaves one.
        const electronProcess = app?.process();
        await within(10_000, app?.close(), "the app did not close").catch(async () => {
            const exited = new Promise((resolve) => electronProcess.once("exit", resolve));
            killProcessGroup(electronProcess);
            await within(5_000, exited, "the killed app did not exit").catch(() => {});
        });
        // Theia's backend runs in a process group of its own and keeps the app's stdio, and with it this process.
        for (const stream of electronProcess?.stdio ?? []) stream?.destroy();
        for (const directory of [home, workspace]) {
            if (directory) {
                rmSync(directory, {
                    recursive: true,
                    force: true,
                    maxRetries: 10,
                    retryDelay: 200,
                });
            }
        }
    });

    it("opens its workbench on the workspace", async () => {
        await page.locator("#theia-app-shell").waitFor({ state: "visible" });
        await page.locator(".theia-preload").waitFor({ state: "detached" });
        await page.screenshot({ path: path.join(results, "workbench.png") });
    });

    it("creates a BPMN model with New BPMN Model and shows it in the modeler", async () => {
        await createBpmnModel(app, page, path.join(workspace, "smoke.bpmn"));

        const canvas = await bpmnCanvasFrame(page);
        await canvas.locator(".djs-container").waitFor({ state: "visible" });
        await page.screenshot({ path: path.join(results, "new-bpmn.png") });
    });

    it("draws a change made on disk behind another tab once its tab is shown, and keeps its undo across a tab switch", async () => {
        const first = path.join(workspace, "smoke.bpmn");
        const second = path.join(workspace, "second.bpmn");
        const firstCanvas = await bpmnCanvasFrame(page);
        await createBpmnModel(app, page, second);
        const secondCanvas = await bpmnCanvasFrame(page, firstCanvas);
        for (const fileName of ["smoke.bpmn", "second.bpmn"]) {
            assert.equal(
                await editorTab(page, fileName).evaluate((tab) =>
                    tab.classList.contains("theia-mod-dirty"),
                ),
                false,
                `Theia reloads only a clean document from disk: ${fileName}`,
            );
        }

        for (const [file, name] of [
            [first, "Changed outside"],
            [second, "Changed beside"],
        ]) {
            writeFileSync(
                file,
                readFileSync(file, "utf8").replace(
                    '<bpmn:startEvent id="StartEvent_1"',
                    `<bpmn:startEvent id="StartEvent_1" name="${name}"`,
                ),
            );
        }
        // The shown tab draws a change written with the hidden one's, so Theia's watcher has delivered both.
        await poll(
            "the shown tab drawing its outside change",
            async () => (await startEventLabel(secondCanvas))?.text === "Changed beside",
        );
        // Longer than the page's import throttle.
        await delay(1_500);
        assert.equal(firstCanvas.isDetached(), false, "the hidden tab keeps its page");
        assert.equal(
            await startEventLabel(firstCanvas),
            undefined,
            "the hidden page imports nothing",
        );
        await editorTab(page, "smoke.bpmn").click();

        await poll("the outside change drawn with a laid-out label", async () => {
            const label = await startEventLabel(firstCanvas);
            return label?.text === "Changed outside" && label.width > 0;
        });

        await firstCanvas.locator('.djs-shape[data-element-id="StartEvent_1"] > .djs-hit').click();
        await firstCanvas.locator('.djs-context-pad .entry[data-action="delete"]').click();
        await firstCanvas
            .locator('.djs-shape[data-element-id="StartEvent_1"]')
            .waitFor({ state: "detached" });
        await editorTab(page, "second.bpmn").click();
        await editorTab(page, "smoke.bpmn").click();
        await firstCanvas.locator(".djs-container").click({ position: { x: 20, y: 20 } });
        await page.keyboard.press("Control+z");

        await firstCanvas
            .locator('.djs-shape[data-element-id="StartEvent_1"]')
            .waitFor({ state: "attached" });
        await page.screenshot({ path: path.join(results, "undo-after-tab-switch.png") });
    });
});
