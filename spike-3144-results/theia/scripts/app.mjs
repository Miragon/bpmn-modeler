// Launches the dev-built Theia app (private build copy) under Playwright and offers helpers.
import { createWriteStream, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";

export const S = "/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-waspfish/bd409d41-8f5c-4334-91ad-1549116cdf43/scratchpad/spike-3144/theia";
const appDirectory = path.join(S, "work/apps/standalone");
const require = createRequire(path.join(appDirectory, "package.json"));
const { chromium } = require("playwright-core");
import { spawn, spawnSync } from "node:child_process";
const electronPath = require("electron");

export async function poll(what, probe, timeoutMs = 60_000, every = 100) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const value = await probe().catch(() => undefined);
        if (value) return value;
        if (Date.now() > deadline) throw new Error(`timed out after ${timeoutMs} ms: ${what}`);
        await delay(every);
    }
}

export async function launch({ env = {}, settings = {}, files = {}, outDir }) {
    mkdirSync(outDir, { recursive: true });
    const home = mkdtempSync(path.join(S, "tmp-home-"));
    const workspace = mkdtempSync(path.join(S, "tmp-ws-"));
    mkdirSync(path.join(home, ".miragon-bpmn-modeler"), { recursive: true });
    writeFileSync(
        path.join(home, ".miragon-bpmn-modeler/settings.json"),
        JSON.stringify(settings, null, 2),
    );
    for (const [name, content] of Object.entries(files)) writeFileSync(path.join(workspace, name), content);
    const port = 9300 + Math.floor(Math.random() * 600);
    // Spawned directly, the debugging port last: Theia reads the first positional
    // argument after the main script as the workspace, which Playwright's own
    // Electron launch shifts by prepending its flags.
    const proc = spawn(
        electronPath,
        [path.join(appDirectory, "scripts/theia-electron-main.js"), workspace, `--remote-debugging-port=${port}`],
        {
            cwd: appDirectory,
            detached: true,
            env: {
                ...process.env,
                HOME: home,
                XDG_CONFIG_HOME: path.join(home, "config"),
                XDG_DATA_HOME: path.join(home, "data"),
                XDG_CACHE_HOME: path.join(home, "cache"),
                ...env,
            },
            stdio: ["ignore", "pipe", "pipe"],
        },
    );
    const log = createWriteStream(path.join(outDir, "main-process.log"));
    proc.stdout.pipe(log);
    proc.stderr.pipe(log);
    await poll("workbench target", async () => {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        return list.some((t) => t.type === "page" && t.url.includes("lib/frontend/index.html"));
    }, 120_000, 250);
    let browser;
    let page;
    // Electron does not always announce a window created after the CDP connection; connect again then.
    for (let attempt = 0; attempt < 10 && !page; attempt++) {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
        page = await poll("workbench window", async () => {
            for (const context of browser.contexts()) {
                for (const p of context.pages()) {
                    if (!p.isClosed() && (await p.locator("#theia-app-shell").count()) > 0) return p;
                }
            }
            return undefined;
        }, 10_000, 250).catch(() => undefined);
        if (!page) await browser.close().catch(() => {});
    }
    if (!page) throw new Error("no workbench page over CDP");
    const app = { proc, browser, workspace };
    page.on("console", (m) => log.write(`[renderer:${m.type()}] ${m.text()}\n`));
    await page.locator(".theia-preload").waitFor({ state: "detached", timeout: 120_000 });
    return { app, page, home, workspace, log };
}

function descendants(root) {
    const rows = spawnSync("ps", ["-eo", "pid=,ppid="], { encoding: "utf8" }).stdout.trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number));
    const out = [];
    const walk = (pid) => {
        for (const [child, parent] of rows) if (parent === pid) { out.push(child); walk(child); }
    };
    walk(root);
    return out;
}

/** Kills the app's whole process tree (Theia's backend leaves the main process group, but stays a descendant). */
export async function close({ app }) {
    const { proc, browser } = app;
    const tree = [proc.pid, ...descendants(proc.pid)];
    await Promise.race([browser.close().catch(() => {}), delay(5_000)]);
    for (const pid of [...tree, ...descendants(proc.pid)]) {
        try { process.kill(pid, "SIGKILL"); } catch {}
    }
    for (const s of proc.stdio ?? []) s?.destroy();
    await delay(500);
}

export function editorTab(page, fileName) {
    return page.locator("#theia-main-content-panel .lm-TabBar-tab", { hasText: fileName });
}

/** Opens `fileName` with Quick Open; resolves to the new inner webview frame holding `.djs-container`. */
export async function openFile(page, fileName, knownFrames = new Set()) {
    const quick = page.locator(".quick-input-widget");
    await poll(`quick open ${fileName}`, async () => {
        // A focused webview keeps the keyboard; an empty spot of the main tab bar takes it back.
        await page.mouse.click(900, 17);
        await page.keyboard.press("Escape");
        await page.keyboard.press("Control+p");
        await quick.waitFor({ state: "visible", timeout: 5000 });
        await page.keyboard.type(fileName);
        const row = quick.locator(".monaco-list-row", { hasText: fileName }).first();
        await row.waitFor({ state: "visible", timeout: 5000 });
        await delay(300);
        await row.click();
        return true;
    }, 60_000, 500);
    return poll(`canvas of ${fileName}`, async () => {
        for (const frame of page.frames()) {
            if (knownFrames.has(frame)) continue;
            if ((await frame.locator(".djs-container .djs-shape").count()) > 0) return frame;
        }
        return undefined;
    }, 90_000, 250);
}
