// Item 5: does designIQ's own save (300 ms after a change) pass VS Code's
// dirty-write check? Opens `file` in `editor` (our "bpmn-modeler.bpmn" or VS
// Code's "default" text editor), resets the room to `source`, then runs peer
// writes `steps` and records, per step, the provider's stat before and after,
// the save events, the document's dirty state and the error toasts.
//   step kinds: {kind:"rename", id, add:"xyz"} appends to a name (length +n),
//   {kind:"rename", id, set:"..."} sets a name, {kind:"scatter", ids:[...]}
//   swaps one letter in several names at once (same length, more pieces).
import { readFileSync, writeFileSync } from "node:fs";

function setName(text, id, name) {
    const pattern = new RegExp(`(id="${id}"[^>]*?name=")([^"]*)(")`);
    if (!pattern.test(text)) throw new Error(`no name for ${id}`);
    return text.replace(pattern, `$1${name}$3`);
}

export default async function savefail(
    ctx,
    { file = "large500.bpmn", source = "/rc/large500.original.bpmn", editor = "default", steps = [] } = {},
) {
    const { lib, common } = await (await import(`./lib2.mjs?t=${Date.now()}`)).libs();
    const L2 = await import(`./lib2.mjs?t=${Date.now()}`);
    const page = ctx.page;
    await ctx.probe("closeAll");
    await ctx.probe("executeCommand", { command: "notifications.clearAll", args: [] });
    ctx.state.file = file;
    const peer = await common.peerFor(ctx, lib, file);
    peer.write(readFileSync(source, "utf8"));
    await lib.delay(1200);
    const uri = lib.uriOf(file);
    await ctx.probe("events", { clear: true });
    await ctx.probe("executeCommand", { command: "vscode.openWith", args: [{ $uri: uri }, editor] });
    if (editor === "bpmn-modeler.bpmn") await lib.waitForWebview(page, 90_000);
    await lib.delay(2500);
    await ctx.probe("events", { clear: true });
    const rows = [];
    const statAtOpen = await ctx.probe("fsStat", { uri });
    for (const [index, step] of steps.entries()) {
        const mark = L2.logMark(ctx);
        const before = await ctx.probe("fsStat", { uri });
        const lengthBefore = peer.text().length;
        let next = peer.text();
        if (step.kind === "rename") {
            const current = L2.nameIn(next, step.id);
            next = setName(next, step.id, step.set ?? `${current}${step.add}`);
        } else if (step.kind === "dump") {
            writeFileSync(step.path, peer.text());
            rows.push({ step: index + 1, kind: "dump", path: step.path, length: peer.text().length });
            continue;
        } else if (step.kind === "source") {
            next = readFileSync(source, "utf8");
        } else if (step.kind === "text") {
            next = readFileSync(step.path, "utf8");
        } else if (step.kind === "span") {
            // two one-character inserts: in the first name and at the first `x="` after offset `at`,
            // so the changed middle runs from about offset 760 to `at`
            const first = next.indexOf(' name="') + 7;
            const second = next.indexOf(' x="', step.at) + 4;
            next = `${next.slice(0, first)}!${next.slice(first, second)}1${next.slice(second)}`;
        } else if (step.kind === "everyLine") {
            // one more space before every line break: a change from the first line to the last
            next = next.replace(/\n/g, " \n");
        } else if (step.kind === "bulk") {
            // appends `add` to every name="…" (a rewrite across the whole file, one changed middle)
            next = next.replace(/ name="([^"]*)"/g, (_match, name) => ` name="${name}${step.add}"`);
        } else if (step.kind === "scatter") {
            for (const id of step.ids) {
                const current = L2.nameIn(next, id);
                const swapped = current.slice(0, -1) + (current.endsWith("x") ? "y" : "x");
                next = setName(next, id, swapped);
            }
        }
        let t0;
        if (step.kind === "localProcessName") {
            // our own write: rename the process in our properties panel (nothing selected shows the process)
            const frames = lib.webviewFrames(page);
            await L2.clickEmptyCanvas(page, frames);
            const header = await frames.inner.evaluate(() => {
                /* global document */
                const field = document.querySelector("#bio-properties-panel-name");
                const head = field?.closest(".bio-properties-panel-group")?.querySelector(".bio-properties-panel-group-header");
                const rect = head?.getBoundingClientRect();
                return rect && !head.classList.contains("open") ? { x: rect.x + 20, y: rect.y + rect.height / 2 } : null;
            });
            const frameBox = await frames.inner.frameElement().then((element) => element.boundingBox());
            if (header) {
                await page.mouse.click(frameBox.x + header.x, frameBox.y + header.y);
                await lib.delay(300);
            }
            const box = await frames.inner.locator("#bio-properties-panel-name").boundingBox();
            await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
            await page.keyboard.press("Control+A");
            await lib.delay(100);
            await page.keyboard.type(step.name ?? "Large process", { delay: 15 });
            await page.keyboard.press("Tab");
            t0 = ctx.now();
        } else if (step.kind === "localDrag") {
            // our own write: a drag in our editor, which syncs our serialization of the whole model
            const frames = lib.webviewFrames(page);
            t0 = await L2.dragFromCenter(page, frames, step.id, { dx: step.dx ?? 0, dy: step.dy ?? 30 });
        } else {
            t0 = peer.write(next);
        }
        // designIQ saves 300 ms after the pull; wait for the save and its toast
        const deadline = Date.now() + 6000;
        const events = [];
        for (;;) {
            events.push(...(await ctx.probe("events", { clear: true })).filter((e) => e.kind !== "message"));
            if (events.some((e) => e.kind === "didSave") || Date.now() > deadline) break;
            await lib.delay(150);
        }
        await lib.delay(600);
        events.push(...(await ctx.probe("events", { clear: true })).filter((e) => e.kind !== "message"));
        const after = await ctx.probe("fsStat", { uri });
        const toasts = await lib.notifications(page);
        const logs = L2.logSince(ctx, mark);
        rows.push({
            step: index + 1,
            kind: step.kind,
            lengthChange: peer.text().length - lengthBefore,
            statBefore: `mtime ${before.mtime} size ${before.size}`,
            statAfter: `mtime ${after.mtime} size ${after.size} (+${after.mtime - before.mtime} ms)`,
            documentLength: after.documentLength,
            documentBytes: after.documentBytes,
            roomNonAscii: [...new Set(peer.text().match(/[^\x00-\x7F]/g) ?? [])].join(""),
            sizeIsBytes: after.size === after.documentBytes,
            willSave: events.filter((e) => e.kind === "willSave").map((e) => Math.round(e.t - t0)),
            didSave: events.filter((e) => e.kind === "didSave").map((e) => Math.round(e.t - t0)),
            dirtyAfter: after.documentDirty,
            documentEqualsRoom: (await ctx.probe("documents", { scheme: "designiq" })).find((d) => d.uri.endsWith(file))?.text === peer.text(),
            toasts: toasts.filter((text) => /save|newer|modified/i.test(text)).map((text) => text.slice(0, 160)),
            rendererSaveErrors: logs.renderer.filter((line) => /save|modified|newer/i.test(line)).map((line) => line.slice(24, 240)),
        });
        await ctx.probe("executeCommand", { command: "notifications.clearAll", args: [] });
    }
    return { file, editor, statAtOpen, rows };
}
