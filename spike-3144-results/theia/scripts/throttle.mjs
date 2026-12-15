// How timers and imports of a hidden page behave over time: at each mark after hiding, five chained
// 50 ms timers in the hidden page, then one outside change and how long until the page imported it,
// then a burst of 10 changes 200 ms apart and how long after the last write the page imported the last one.
// Usage: node throttle.mjs <outDir> [--bottom]
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { launch, close, openFile, poll } from "./app.mjs";
import { v1, other } from "./fixtures.mjs";
import { LABEL_IDS, measureLabelsInFrame, shortTimerProbe, timingProbeInFrame } from "./probes.mjs";

const [outArg, ...flags] = process.argv.slice(2);
const outDir = path.resolve(outArg);
const bottom = flags.includes("--bottom");
const MARKS_S = (process.env.MARKS_S ?? "2,10,30,60,120,240,330").split(",").map(Number);
const result = { bottom, marks: [] };

const ctx = await launch({
    outDir,
    files: { "hidden.bpmn": v1("H", 0), "other.bpmn": other() },
    env: { SPIKE_HIDDEN_PAGE: "import", SPIKE_POST_LOG: path.join(outDir, "posts.jsonl") },
});
const { page, workspace } = ctx;
const file = path.join(workspace, "hidden.bpmn");
let token = 0;
const imports = (H) => H.evaluate(() => (globalThis.__spike3144?.imports ?? []).map(({ start, end, token, revision }) => ({ start, end, token, revision })));
try {
    await poll("theme picker dismissed", async () => {
        const picker = page.locator(".quick-input-widget", { hasText: "Choose your preferred Miragon theme" });
        if (await picker.isVisible()) await page.keyboard.press("Escape");
        else await delay(1500);
        return !(await picker.isVisible());
    }, 20_000, 300);
    let H = await openFile(page, "hidden.bpmn");
    await poll("H labels", async () => (await H.evaluate(measureLabelsInFrame, LABEL_IDS)).labels.Task_A?.tspans.length > 0, 30_000);
    if (bottom) {
        const first = H;
        await page.evaluate(async () => {
            const shell = window.__spikeShell;
            const w = shell.getWidgets("main").find((x) => x.title.label === "hidden.bpmn");
            await shell.addWidget(w, { area: "bottom" });
            await shell.activateWidget(w.id);
            shell.expandPanel("bottom");
        });
        H = await poll("H after the move", async () => {
            for (const f of page.frames()) {
                if (f === first || f.isDetached()) continue;
                if ((await f.locator('.djs-element[data-element-id="Start_H"]').count().catch(() => 0)) > 0) return f;
            }
            return undefined;
        }, 60_000, 250);
        await delay(1500);
    }
    await openFile(page, "other.bpmn", new Set([H]));
    if (bottom) await page.evaluate(() => window.__spikeShell.collapsePanel("bottom"));
    const hiddenAt = Date.now();
    result.shownProbe = undefined;
    for (const mark of MARKS_S) {
        const wait = hiddenAt + mark * 1000 - Date.now();
        if (wait > 0) await delay(wait);
        const entry = { mark, at: Date.now() - hiddenAt };
        entry.timers5x50 = await H.evaluate(shortTimerProbe);
        // One outside change.
        token++;
        const before = (await imports(H)).length;
        const writeAt = Date.now();
        writeFileSync(file, v1("H", token));
        const one = await poll("import of one change", async () => {
            const list = await imports(H);
            const hit = list.slice(before).find((x) => x.token === token && x.end);
            return hit;
        }, 15_000, 20).catch(() => undefined);
        entry.oneWriteToImportedMs = one ? one.end - writeAt : null;
        // A burst of ten.
        const beforeBurst = (await imports(H)).length;
        let lastWriteAt = 0;
        for (let i = 0; i < 10; i++) {
            token++;
            lastWriteAt = Date.now();
            writeFileSync(file, v1("H", token));
            await delay(200);
        }
        const last = await poll("import of the burst's last change", async () => {
            const list = await imports(H);
            return list.slice(beforeBurst).find((x) => x.token === token && x.end);
        }, 20_000, 20).catch(() => undefined);
        const burstImports = (await imports(H)).slice(beforeBurst);
        entry.burstLastWriteToImportedMs = last ? last.end - lastWriteAt : null;
        entry.burstImports = burstImports.length;
        console.log(JSON.stringify(entry));
        result.marks.push(entry);
    }
    result.ok = true;
} catch (error) {
    result.ok = false;
    result.error = String(error?.stack ?? error);
} finally {
    writeFileSync(path.join(outDir, "result.json"), JSON.stringify(result, null, 1));
    await close(ctx);
}
