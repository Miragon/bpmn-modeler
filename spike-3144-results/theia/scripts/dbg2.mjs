import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { S, launch, close } from "./app.mjs";
import { v0, other } from "./fixtures.mjs";
const out = path.join(S, "runs/dbg2");
const ctx = await launch({ outDir: out, files: { "hidden.bpmn": v0("H"), "other.bpmn": other() }, env: { SPIKE_HIDDEN_PAGE: "import", SPIKE_POST_LOG: path.join(out, "posts.jsonl") } });
const { page } = ctx;
try {
    await delay(3000);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+p");
    await delay(1000);
    await page.keyboard.type("hidden.bpmn");
    await delay(1000);
    await page.keyboard.press("Enter");
    await delay(8000);
    for (const f of page.frames()) {
        console.log("FRAME", f.url().slice(0, 140));
        console.log("  ", await f.evaluate(() => (document.body?.innerHTML ?? "").slice(0, 300) + " | spikeSurface=" + typeof globalThis.__spike3144Surface).catch((e) => "ERR " + e.message.slice(0, 200)));
    }
    await page.screenshot({ path: path.join(out, "s.png") });
} finally { await close(ctx); }
