// Helpers of the second real-chain run: a fresh editor per try, pointer and
// keyboard gestures on our page, the room's text, and our output channel.
/* global document */
import { closeSync, openSync, readFileSync, readSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export const ORIGINAL = "/rc/order.original.bpmn";

export async function libs() {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const common = await import(`./common.mjs?t=${Date.now()}`);
    return { lib, common };
}

export function nameIn(text, id) {
    return new RegExp(`id="${id}"[^>]*?name="([^"]*)"`).exec(text)?.[1] ?? null;
}

export function boundsIn(text, id) {
    const match = new RegExp(
        `bpmnElement="${id}"[^>]*>\\s*<dc:Bounds x="([^"]+)" y="([^"]+)"`,
    ).exec(text);
    return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
}

export function hasElement(text, id) {
    return new RegExp(`<bpmn:\\w+ id="${id}"`).test(text);
}

const squash = (text) => (text ?? "").replace(/\s+/g, "");

function logFiles(ctx) {
    const sessions = readdirSync(ctx.logsDirectory).sort();
    const window1 = join(ctx.logsDirectory, sessions.at(-1), "window1");
    return {
        ours: join(window1, "exthost", "miragon-gmbh.vs-code-bpmn-modeler", "bpmn.modeler.log"),
        renderer: join(window1, "renderer.log"),
    };
}

const sizeOf = (path) => {
    try {
        return statSync(path).size;
    } catch {
        return 0;
    }
};

export function logMark(ctx) {
    const files = logFiles(ctx);
    return { ours: sizeOf(files.ours), renderer: sizeOf(files.renderer) };
}

function readFrom(path, offset) {
    const size = sizeOf(path);
    if (size <= offset) return "";
    const buffer = Buffer.alloc(size - offset);
    const fd = openSync(path, "r");
    readSync(fd, buffer, 0, buffer.length, offset);
    closeSync(fd);
    return buffer.toString("utf8");
}

/** The [error]/[warning] entries (first line each) our output channel and the renderer log got since `mark`. */
export function logSince(ctx, mark, { all = false } = {}) {
    const files = logFiles(ctx);
    const entries = (text) =>
        text
            .split(/\n(?=\d{4}-\d\d-\d\d )/)
            .map((entry) => entry.split("\n")[0].slice(0, 400))
            .filter((line) => line && (all || /\[(error|warning)\]/.test(line)));
    return {
        ours: entries(readFrom(files.ours, mark.ours)),
        renderer: entries(readFrom(files.renderer, mark.renderer)).filter(
            (line) => !/DeprecationWarning|CloudSandboxApi|AccountPolicyGate/.test(line),
        ),
    };
}

export async function labelOnCanvas(frames, id) {
    return frames.inner
        .evaluate(
            (id) =>
                document.querySelector(`.djs-element[data-element-id="${id}"] .djs-visual text`)
                    ?.textContent ?? null,
            id,
        )
        .catch(() => null);
}

/** Polls our page until `id`'s label reads `name`; returns the epoch time or null. */
export async function waitForLabel(frames, id, name, timeoutMs = 3000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (squash(await labelOnCanvas(frames, id)) === squash(name))
            return performance.timeOrigin + performance.now();
        await new Promise((done) => setTimeout(done, 5));
    }
    return null;
}

export async function shapeIds(frames) {
    return frames.inner.evaluate(() =>
        [...document.querySelectorAll(".djs-container .djs-element.djs-shape")]
            .map((element) => element.getAttribute("data-element-id"))
            .filter((id) => !id.endsWith("_label")),
    );
}

/** The page coordinates of an element's hit box centre. */
export async function centerOf(frames, id) {
    const box = await frames.inner
        .locator(`.djs-element[data-element-id="${id}"] > .djs-hit`)
        .first()
        .boundingBox();
    if (!box) throw new Error(`no hit box for ${id}`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

/** What sits under a page point inside our page (the outer frame offsets the inner one). */
export async function hitAt(frames, point) {
    const offset = await frames.inner.frameElement().then((element) => element.boundingBox());
    const outer = await frames.outer.frameElement().then((element) => element.boundingBox());
    const origin = offset ?? outer;
    return frames.inner.evaluate(
        ({ x, y }) => {
            const element = document.elementFromPoint(x, y);
            const owner = element?.closest(".djs-element");
            return {
                tag: element?.tagName ?? null,
                className: String(element?.getAttribute?.("class") ?? ""),
                elementId: owner?.getAttribute("data-element-id") ?? null,
            };
        },
        { x: point.x - origin.x, y: point.y - origin.y },
    );
}

export async function labelEditor(frames) {
    return frames.inner.evaluate(() => {
        const parent = document.querySelector(".djs-direct-editing-parent");
        const open = parent !== null && parent.style.display !== "none";
        const active = document.activeElement;
        return {
            open,
            text: open ? (document.querySelector(".djs-direct-editing-content")?.textContent ?? null) : null,
            focus: active
                ? `${active.tagName}.${String(active.getAttribute?.("class") ?? "").slice(0, 60)}`
                : null,
        };
    });
}

/** A plain pointer drag in 10 steps, as the first run's lib.dragElement, from the hit box centre. */
export async function dragFromCenter(page, frames, id, { dx, dy }) {
    const { x, y } = await centerOf(frames, id);
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let step = 1; step <= 10; step++)
        await page.mouse.move(x + (dx * step) / 10, y + (dy * step) / 10);
    await page.mouse.up();
    return performance.timeOrigin + performance.now();
}

/** Double-click opens the label editor; types `text` over the selected label text. */
export async function editLabel(page, frames, id, text, { complete = true } = {}) {
    const { x, y } = await centerOf(frames, id);
    await page.mouse.dblclick(x, y);
    await new Promise((done) => setTimeout(done, 150));
    const opened = await labelEditor(frames);
    await page.keyboard.press("Control+A");
    await page.keyboard.type(text, { delay: 15 });
    const typed = await labelEditor(frames);
    if (complete) await page.keyboard.press("Enter");
    return { opened: opened.open, typedText: typed.text };
}

/**
 * Closes every editor, writes `source` into the room through the peer while no
 * editor is open, opens the model in our editor and instruments the page.
 */
export async function freshOpen(ctx, { file = "order.bpmn", source = ORIGINAL, watch } = {}) {
    const { lib, common } = await libs();
    await ctx.probe("closeAll");
    ctx.state.file = file;
    const peer = await common.peerFor(ctx, lib, file);
    if (source) peer.write(readFileSync(source, "utf8"));
    await lib.delay(1000);
    await ctx.probe("hookWebviews");
    await ctx.probe("events", { clear: true });
    await ctx.probe("executeCommand", {
        command: "vscode.openWith",
        args: [{ $uri: lib.uriOf(file) }, "bpmn-modeler.bpmn"],
    });
    const frames = await lib.waitForWebview(ctx.page);
    const chosen = watch ?? { nameId: "Task_CheckOrder", moveId: "Task_ShipOrder" };
    await lib.delay(1200);
    await lib.instrument(frames, chosen);
    ctx.state.watch = chosen;
    await common.settle(ctx, lib, frames, { quietMs: 800 });
    const snap = await common.snapshot(ctx, lib, frames, peer);
    return { lib, common, frames, peer, snap };
}

export function messagesOf(collected, type, dir) {
    return collected.messages.filter((m) => m.type === type && (!dir || m.dir === dir));
}

export function short(collected, t0, common) {
    return {
        messages: common
            .relative(common.summarizeMessages(collected.messages), t0)
            .map((m) => `${m.t} ${m.dir} ${m.type}${m.status ? `:${m.status}` : ""}${m.rev !== undefined ? ` r${m.rev}` : ""}${m.text ? ` "${m.text.slice(0, 120)}"` : ""}`),
        events: common
            .relative(common.summarizeEvents(collected.events), t0)
            .map((e) => `${e.t} ${e.kind} v${e.version}${e.dirty ? " dirty" : ""}${e.changes ? ` ${e.changes.join(" ")}` : ""}`),
        errors: common.relative(collected.errors, t0).map((e) => `${e.t} ${e.kind}: ${e.text.split("\n")[0].slice(0, 200)}`),
    };
}

export async function pageHas(frames, selector) {
    return frames.inner.evaluate((selector) => document.querySelector(selector) !== null, selector);
}

/** A click on empty canvas (bottom middle of the container) clears the selection and its context pad. */
export async function clickEmptyCanvas(page, frames) {
    const box = await frames.inner.locator(".djs-container").first().boundingBox();
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.8);
    await new Promise((done) => setTimeout(done, 200));
}
