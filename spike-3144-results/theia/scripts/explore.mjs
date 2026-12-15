import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { S, launch, close, openFile } from "./app.mjs";
import { v0, other } from "./fixtures.mjs";

const out = path.join(S, "runs/explore");
const ctx = await launch({ outDir: out, files: { "hidden.bpmn": v0("H"), "other.bpmn": other() }, env: { SPIKE_HIDDEN_PAGE: "import" } });
try {
    const { page } = ctx;
    await page.screenshot({ path: path.join(out, "0-workbench.png") });
    const h = await openFile(page, "hidden.bpmn");
    await page.screenshot({ path: path.join(out, "1-hidden-open.png") });
    const o = await openFile(page, "other.bpmn", new Set([h]));
    await delay(1000);
    await page.screenshot({ path: path.join(out, "2-other-open.png") });
    console.log("frames:", page.frames().map((f) => f.url().slice(0, 120)));
    console.log("h parent:", h.parentFrame()?.url().slice(0, 120));
    const info = await page.evaluate(() => {
        return [...document.querySelectorAll("iframe.webview")].map((el) => {
            const w = el.closest(".lm-Widget.theia-webview") ?? el.parentElement;
            const cs = getComputedStyle(w);
            return { widgetClass: w.className, display: cs.display, cv: cs.contentVisibility, transform: cs.transform, iframeRect: el.getBoundingClientRect().toJSON(), src: el.src.slice(0, 100) };
        });
    });
    console.log(JSON.stringify(info, null, 1));
    console.log("spikeShell:", await page.evaluate(() => typeof window.__spikeShell + " " + window.__spikeShell?.mainPanel?.hiddenMode));
} finally {
    await close(ctx);
}
