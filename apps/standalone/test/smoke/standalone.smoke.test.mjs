import assert from "node:assert/strict";
import {
    createWriteStream,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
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
function bpmnCanvasFrame(page) {
    return poll("a webview frame with a BPMN shape", async () => {
        for (const frame of page.frames()) {
            if ((await frame.locator(".djs-container .djs-shape").count()) > 0) return frame;
        }
        return undefined;
    });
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
        await app?.close().catch(() => app.process().kill("SIGKILL"));
        for (const directory of [home, workspace]) {
            if (directory) rmSync(directory, { recursive: true, force: true });
        }
    });

    it("opens its workbench on the workspace", async () => {
        await page.locator("#theia-app-shell").waitFor({ state: "visible" });
        await page.locator(".theia-preload").waitFor({ state: "detached" });
        await page.screenshot({ path: path.join(results, "workbench.png") });
    });

    it("creates a BPMN model with New BPMN Model and shows it in the modeler", async () => {
        const target = path.join(workspace, "smoke.bpmn");
        // The native save dialog is out of Playwright's reach; it answers with the target instead.
        await app.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath });
            dialog.showSaveDialogSync = () => filePath;
        }, target);

        await page.keyboard.press("F1");
        const quickInput = page.locator(".quick-input-widget");
        await quickInput.waitFor({ state: "visible" });
        await page.keyboard.type("New BPMN Model");
        await quickInput
            .locator(".monaco-list-row", { hasText: "New BPMN Model" })
            .first()
            .waitFor({ state: "visible" });
        await page.keyboard.press("Enter");
        await quickInput.locator(".monaco-list-row", { hasText: "Camunda 8" }).first().click();

        await poll(`${target} with a BPMN definition`, async () =>
            readFileSync(target, "utf8").includes("definitions"),
        );
        const canvas = await bpmnCanvasFrame(page);
        await canvas.locator(".djs-container").waitFor({ state: "visible" });
        await page.screenshot({ path: path.join(results, "new-bpmn.png") });
    });
});
