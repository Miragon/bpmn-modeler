// One run of the Theia hidden-page spike: an outside change to a BPMN editor kept hidden behind
// another tab, then shown, then a small edit; and the same final file opened fresh as reference.
// Usage: node run.mjs <outDir> --import|--owe [--align] [--mode display|scale|cv] [--burst]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { launch, close, openFile, editorTab, poll } from "./app.mjs";
import { v0, v1, other } from "./fixtures.mjs";
import {
    LABEL_IDS, measureLabelsInFrame, timingProbeInFrame, widgetStateInMain,
    installOuterCounter, installInnerCounter, readInnerCounters, smallEditInFrame,
} from "./probes.mjs";

const [outArg, ...flags] = process.argv.slice(2);
const outDir = path.resolve(outArg);
const spikeImport = flags.includes("--import");
const align = flags.includes("--align");
const burst = flags.includes("--burst");
// --bottom: the editor sits in Theia's bottom panel, which is collapsed to hide it (an ancestor gets display:none).
const bottom = flags.includes("--bottom");
// --hiddenEdit: the small edit is made while the page is hidden (as a command reaching a hidden diagram would).
const hiddenEdit = flags.includes("--hiddenEdit");
const mode = flags.includes("--mode") ? flags[flags.indexOf("--mode") + 1] : "display";
const MODES = { display: 0, scale: 1, cv: 2 };
// --bottomMode scale|cv: the hidden mode of Theia's bottom panel itself, which a collapse hides.
const bottomMode = flags.includes("--bottomMode") ? flags[flags.indexOf("--bottomMode") + 1] : undefined;
const postLog = path.join(outDir, "posts.jsonl");
const result = { flags, spikeImport, align, mode, bottom, bottomMode, hiddenEdit, steps: {} };
const started = Date.now();
const t = (name) => {
    result.steps[name] = Date.now();
    console.log(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${name}`);
};
// A watchdog: a hung step still leaves its partial result behind.
setTimeout(async () => {
    result.ok = false;
    result.error = `watchdog: no end after ${process.env.WATCHDOG_S ?? 360} s; last step ${Object.keys(result.steps).at(-1)}`;
    writeFileSync(path.join(outDir, "result.json"), JSON.stringify(result, null, 1));
    console.log(outDir, "FAILED", result.error);
    try { await close(ctx); } catch {}
    process.exit(2);
}, Number(process.env.WATCHDOG_S ?? 360) * 1000).unref();

const ctx = await launch({
    outDir,
    files: { "hidden.bpmn": v0("H"), "other.bpmn": other(), "ref.bpmn": v1("H") },
    settings: align ? { "miragon.bpmnModeler.alignToOrigin": true } : {},
    env: { SPIKE_POST_LOG: postLog, ...(spikeImport ? { SPIKE_HIDDEN_PAGE: "import" } : {}) },
});
const { page, workspace } = ctx;
const hiddenFile = path.join(workspace, "hidden.bpmn");
const shot = (name) => page.screenshot({ path: path.join(outDir, `${name}.png`) }).catch(() => {});

function frameIdPart(frame) {
    return new URL(frame.parentFrame().url()).searchParams.get("id");
}

async function waitSaved(file, predicate, what) {
    return poll(what, async () => {
        const xml = readFileSync(file, "utf8");
        return predicate(xml) ? xml : undefined;
    }, 30_000, 100);
}

let H;

async function showH() {
    if (bottom) {
        await page.evaluate(async () => {
            const shell = window.__spikeShell;
            shell.expandPanel("bottom");
            const w = shell.getWidgets("bottom").find((x) => x.title.label === "hidden.bpmn");
            await shell.activateWidget(w.id);
        });
    } else {
        await editorTab(page, "hidden.bpmn").click();
    }
}

async function hideH() {
    if (bottom) await page.evaluate(() => window.__spikeShell.collapsePanel("bottom"));
    else await editorTab(page, "other.bpmn").click();
}

/** Writes 20 outside changes 200 ms apart, marking Task_B; returns what the page imported. */
async function writeBurst(file, label) {
    await H.evaluate(installInnerCounter);
    let xml = readFileSync(file, "utf8");
    const writes = [];
    for (let i = 1; i <= 20; i++) {
        xml = xml.replace(/name="Ship(?: [A-Z]+-\d+)?"/, `name="Ship ${label}-${i}"`);
        writes.push({ i, at: Date.now() });
        writeFileSync(file, xml);
        await delay(200);
    }
    await delay(4000);
    return { writes, ...(await H.evaluate(readInnerCounters)) };
}

try {
    result.versions = await page.evaluate(() => ({ ua: navigator.userAgent }));
    // First-run theme picker.
    await poll("theme picker dismissed", async () => {
        const picker = page.locator(".quick-input-widget", { hasText: "Choose your preferred Miragon theme" });
        if (await picker.isVisible()) await page.keyboard.press("Escape");
        else await delay(1500);
        return !(await picker.isVisible());
    }, 20_000, 300);
    // The extension announces its activation with the release-notes toast; a file opened before stays blank.
    t("launched");
    await poll("extension activated", async () => (await page.locator(".theia-notification-list", { hasText: "BPMN Modeler updated" }).count()) > 0, 60_000, 250).catch(() => undefined);
    t("activated");
    await delay(1000);
    if (mode !== "display") {
        await page.evaluate((m) => { window.__spikeShell.mainPanel.hiddenMode = m; }, MODES[mode]);
    }
    result.mainPanelHiddenMode = await page.evaluate(() => window.__spikeShell?.mainPanel?.hiddenMode);

    t("openH");
    H = await openFile(page, "hidden.bpmn");
    await poll("H labels", async () => (await H.evaluate(measureLabelsInFrame, LABEL_IDS)).labels.Task_A?.tspans.length > 0, 30_000);
    if (bottom) {
        const firstH = H;
        await page.evaluate(async () => {
            const shell = window.__spikeShell;
            const w = shell.getWidgets("main").find((x) => x.title.label === "hidden.bpmn");
            await shell.addWidget(w, { area: "bottom" });
            await shell.activateWidget(w.id);
            shell.expandPanel("bottom");
        });
        // Theia reloads a webview's iframe when its widget moves to another DOM parent.
        H = await poll("H frame after the move", async () => {
            for (const f of page.frames()) {
                if (f === firstH || f.isDetached()) continue;
                if ((await f.locator('.djs-element[data-element-id="Start_H"]').count().catch(() => 0)) > 0) return f;
            }
            return undefined;
        }, 60_000, 250);
        await poll("H labels after the move", async () => (await H.evaluate(measureLabelsInFrame, LABEL_IDS)).labels.Task_A?.tspans.length > 0, 30_000);
    }
    await delay(1500);
    result.shownBefore = await H.evaluate(measureLabelsInFrame, LABEL_IDS);
    const hId = frameIdPart(H);
    result.widgetShown = await page.evaluate(widgetStateInMain, hId);

    t("openO");
    const O = await openFile(page, "other.bpmn", new Set([H]));
    await delay(1500);
    if (mode !== "display") {
        // Lumino applies a dock panel's mode to the tabs of a bar with two or more tabs when set, and to a tab
        // inserted next to another; the first editor of the area keeps Display, so the mode is set again now.
        await page.evaluate((m) => {
            const panel = window.__spikeShell.mainPanel;
            panel.hiddenMode = 0;
            panel.hiddenMode = m;
        }, MODES[mode]);
        await delay(500);
    }
    if (bottom) {
        if (bottomMode) {
            // DockPanel's own hiddenMode property sets its layout's mode for its tabs; the panel's own
            // hiding goes through Widget's setter, the deepest one in the prototype chain.
            result.bottomPanelModeSet = await page.evaluate((m) => {
                const panel = window.__spikeShell.bottomPanel;
                let setter;
                for (let p = Object.getPrototypeOf(panel); p; p = Object.getPrototypeOf(p)) {
                    const d = Object.getOwnPropertyDescriptor(p, "hiddenMode");
                    if (d?.set) setter = d;
                }
                setter.set.call(panel, m);
                return setter.get.call(panel);
            }, MODES[bottomMode]);
        }
        await page.evaluate(() => window.__spikeShell.collapsePanel("bottom"));
        await delay(1500);
    }
    await shot("1-other-shown");
    result.widgetHidden = await page.evaluate(widgetStateInMain, hId);
    result.hiddenProbeBefore = await H.evaluate(measureLabelsInFrame, LABEL_IDS);
    t("timingProbe");
    result.hiddenTiming = await H.evaluate(timingProbeInFrame);
    result.visibleTimingOther = await O.evaluate(timingProbeInFrame);

    await H.parentFrame().evaluate(installOuterCounter);
    await H.evaluate(installInnerCounter);
    const postsBefore = existsSync(postLog) ? readFileSync(postLog, "utf8").split("\n").filter(Boolean).length : 0;

    // The outside change, while hidden.
    const finalXml = v1("H");
    t("outsideWrite");
    writeFileSync(hiddenFile, finalXml);
    const imported = await poll("hidden import", async () =>
        (await H.evaluate(() => !!document.querySelector('.djs-element[data-element-id="Task_New"]'))) ? Date.now() : undefined,
    6_000).catch(() => undefined);
    result.importedWhileHidden = !!imported;
    result.hiddenImportLatencyMs = imported ? imported - result.steps.outsideWrite : null;
    await delay(1000);
    result.hiddenAfterImport = await H.evaluate(measureLabelsInFrame, LABEL_IDS);
    result.widgetHiddenAfterImport = await page.evaluate(widgetStateInMain, hId);

    if (hiddenEdit) {
        t("hiddenEdit");
        // Attached before the edit: a busy main thread still takes Debugger.pause as an interrupt.
        const cdp = await page.context().newCDPSession(H.parentFrame());
        await cdp.send("Debugger.enable");
        const editDone = H.evaluate(smallEditInFrame).then(() => "returned", (e) => `threw ${e}`);
        result.hiddenEditEvaluate = await Promise.race([editDone, delay(15_000).then(() => "no return within 15 s")]);
        t("hiddenEdit:" + result.hiddenEditEvaluate);
        if (result.hiddenEditEvaluate !== "returned") {
            result.hiddenEditCpu = spawnSync("ps", ["-o", "pid,pcpu,rss,args", "--sort=-pcpu", "-C", "electron"], { encoding: "utf8" }).stdout.split("\n").slice(0, 8).map((l) => l.slice(0, 200));
            result.hiddenEditPing = await Promise.race([H.evaluate(() => 1 + 1).then(String, (e) => `threw ${e}`), delay(5_000).then(() => "frame did not answer 1+1 within 5 s")]);
            result.mainPing = await Promise.race([page.evaluate(() => 1 + 1).then(String), delay(5_000).then(() => "main did not answer")]);
            // Where the page's main thread is: pause it over CDP and read the stack.
            try {
                const paused = new Promise((res) => cdp.once("Debugger.paused", res));
                await Promise.race([cdp.send("Debugger.pause"), delay(10_000)]);
                const ev = await Promise.race([paused, delay(10_000).then(() => undefined)]);
                result.hungStack = ev ? ev.callFrames.slice(0, 40).map((f) => `${f.functionName || "<anon>"} @ ${f.url.split("/").slice(-1)[0]}:${f.location.lineNumber + 1}:${f.location.columnNumber + 1}`) : "no pause within 10 s";
                if (ev) {
                    result.hungScope = [];
                    for (const f of ev.callFrames.slice(0, 6)) {
                        const local = f.scopeChain.find((sc) => sc.type === "local");
                        if (!local) continue;
                        const props = await Promise.race([cdp.send("Runtime.getProperties", { objectId: local.object.objectId, ownProperties: true }), delay(5000)]).catch(() => undefined);
                        result.hungScope.push({ fn: f.functionName, vars: (props?.result ?? []).slice(0, 20).map((p) => `${p.name}=${JSON.stringify(p.value?.description ?? p.value?.value)}`) });
                    }
                    // Two more samples, to tell a loop from a slow step.
                    result.hungSamples = [];
                    for (let i = 0; i < 2; i++) {
                        await cdp.send("Debugger.resume").catch(() => {});
                        await delay(1000);
                        const p2 = new Promise((res) => cdp.once("Debugger.paused", res));
                        await Promise.race([cdp.send("Debugger.pause"), delay(5_000)]);
                        const e2 = await Promise.race([p2, delay(5_000).then(() => undefined)]);
                        result.hungSamples.push(e2 ? e2.callFrames.slice(0, 12).map((f) => `${f.functionName || "<anon>"} @ ${f.url.split("/").slice(-1)[0]}:${f.location.lineNumber + 1}`) : "no pause");
                    }
                }
                await cdp.send("Debugger.resume").catch(() => {});
            } catch (error) {
                result.hungStack = `CDP failed: ${error}`;
            }
            t("hiddenEditDiag");
            await showH();
            result.afterShowEditEvaluate = await Promise.race([editDone, delay(15_000).then(() => "still no return 15 s after show")]);
            t("afterShow:" + result.afterShowEditEvaluate);
            if (result.afterShowEditEvaluate !== "returned") throw new Error("the page hung after an edit while hidden");
        }
        result.hiddenEditXml = await waitSaved(hiddenFile, (x) => /Spare_di[\s\S]*?<dc:Bounds x="(?!530)/.test(x), "hidden.bpmn saved after the hidden edit");
        await delay(2500);
        result.hiddenEditXml = readFileSync(hiddenFile, "utf8");
        result.hiddenAfterHiddenEdit = await H.evaluate(measureLabelsInFrame, LABEL_IDS);
    }

    // Show it again.
    t("show");
    await showH();
    await poll("H drawn after show", async () => H.evaluate(() => !!document.querySelector('.djs-element[data-element-id="Task_New"]')), 15_000);
    result.showToDrawnMs = Date.now() - result.steps.show;
    await delay(1500);
    result.shownAfter = await H.evaluate(measureLabelsInFrame, LABEL_IDS);
    await shot("2-hidden-shown-again");
    result.counters = { outer: await H.parentFrame().evaluate(() => window.__spikeOuter), ...(await H.evaluate(readInnerCounters)) };
    result.posts = readFileSync(postLog, "utf8").split("\n").filter(Boolean).slice(postsBefore).map((l) => JSON.parse(l));

    t("smallEdit");
    // The small edit (unless already made while hidden), then the saved XML.
    if (!hiddenEdit) await H.evaluate(smallEditInFrame);
    result.hiddenXml = await waitSaved(hiddenFile, (x) => /id="Spare_di"[^>]*>\s*<dc:Bounds x="540"/.test(x) || /Spare_di[\s\S]*?<dc:Bounds x="(?!530)/.test(x), "hidden.bpmn saved after the small edit");
    await delay(2500);
    result.hiddenXml = readFileSync(hiddenFile, "utf8");
    result.shownAfterEdit = await H.evaluate(measureLabelsInFrame, LABEL_IDS);

    // Reference: the same final file opened fresh while shown, the same small edit.
    const refFile = path.join(workspace, "ref.bpmn");
    if (readFileSync(refFile, "utf8") !== finalXml) throw new Error("ref.bpmn changed before it was opened");
    t("openRef");
    const R = await openFile(page, "ref.bpmn", new Set([H, O]));
    await poll("R labels", async () => (await R.evaluate(measureLabelsInFrame, LABEL_IDS)).labels.Task_New?.tspans.length > 0, 30_000);
    await delay(1500);
    result.refShown = await R.evaluate(measureLabelsInFrame, LABEL_IDS);
    await shot("3-ref");
    await R.evaluate(smallEditInFrame);
    await waitSaved(refFile, (x) => /Spare_di[\s\S]*?<dc:Bounds x="(?!530)/.test(x), "ref.bpmn saved after the small edit");
    await delay(2500);
    result.refXml = readFileSync(refFile, "utf8");
    result.refAfterEdit = await R.evaluate(measureLabelsInFrame, LABEL_IDS);

    if (burst) {
        t("burst");
        // Measurement 3: a burst of outside changes to the hidden page.
        await hideH();
        await delay(1500);
        await H.parentFrame().evaluate(installOuterCounter);
        await H.evaluate(installInnerCounter);
        const before = readFileSync(postLog, "utf8").split("\n").filter(Boolean).length;
        const writes = [];
        let xml = result.hiddenXml;
        for (let i = 1; i <= 20; i++) {
            xml = xml.replace(/name="Ship(?: PEER-\d+)?"/, `name="Ship PEER-${i}"`);
            writes.push({ i, at: Date.now() });
            writeFileSync(hiddenFile, xml);
            await delay(200);
        }
        await delay(4000);
        const lastTokenHidden = await H.evaluate(() => document.querySelector('.djs-element[data-element-id="Task_B"] text')?.textContent);
        result.burst = {
            writes,
            lastTokenHidden,
            posts: readFileSync(postLog, "utf8").split("\n").filter(Boolean).slice(before).map((l) => JSON.parse(l)),
            outer: await H.parentFrame().evaluate(() => window.__spikeOuter),
            ...(await H.evaluate(readInnerCounters)),
        };
        await showH();
        await delay(2000);
        result.burst.lastTokenShown = await H.evaluate(() => document.querySelector('.djs-element[data-element-id="Task_B"] text')?.textContent);
        // The same burst to the shown page, for import durations in the same session.
        t("shownBurst");
        result.shownBurst = await writeBurst(hiddenFile, "SHOWN");
        result.shownBurst.lastToken = await H.evaluate(() => document.querySelector('.djs-element[data-element-id="Task_B"] text')?.textContent);
    }
    result.ok = true;
} catch (error) {
    result.ok = false;
    result.error = String(error?.stack ?? error);
    await shot("error");
} finally {
    writeFileSync(path.join(outDir, "result.json"), JSON.stringify(result, null, 1));
    await close(ctx);
}
console.log(outDir, result.ok ? "ok" : `FAILED ${result.error?.split("\n")[0]}`);
