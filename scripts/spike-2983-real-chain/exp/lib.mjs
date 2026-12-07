// Shared helpers of the real-chain experiments (run inside the session, run.mjs).
// The functions passed to evaluate() run in the pages.
/* global window, document, requestAnimationFrame */
export const BPMN_EXTENSION_ID = "miragon-gmbh.vs-code-bpmn-modeler";
export const LIVE_URL = "ws://localhost:8301";
export const delay = (ms) => new Promise((done) => setTimeout(done, ms));

export function roomOf(file) {
    return `spike/models/processes/${file}`;
}

export function uriOf(file) {
    return `designiq:/${roomOf(file)}`;
}

/** Our editor's outer webview frame and the page inside it. */
export function webviewFrames(page) {
    const outer = page
        .frames()
        .find(
            (frame) =>
                frame.url().includes(`extensionId=${BPMN_EXTENSION_ID}`) &&
                !frame.url().includes("purpose=webviewView"),
        );
    if (!outer) return undefined;
    const inner =
        outer.childFrames().find((frame) => frame.name() === "active-frame") ??
        outer.childFrames()[0];
    return inner ? { outer, inner } : undefined;
}

export async function waitForWebview(page, timeoutMs = 60_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const frames = webviewFrames(page);
        if (frames) {
            const shapes = await frames.inner
                .evaluate(
                    () => document.querySelectorAll(".djs-container .djs-element.djs-shape").length,
                )
                .catch(() => 0);
            if (shapes >= 3) return frames;
        }
        await delay(200);
    }
    throw new Error("our webview never rendered the diagram");
}

/** Feature extractors over the BPMN text, shared with the pages (as source). */
export const FEATURES_SOURCE = `(text, watch) => {
    if (typeof text !== "string") return null;
    const esc = (s) => s.replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&");
    const name = new RegExp('id="' + esc(watch.nameId) + '"[^>]*?name="([^"]*)"').exec(text)?.[1] ?? null;
    const bounds = new RegExp('bpmnElement="' + esc(watch.moveId) + '"[^>]*>\\\\s*<dc:Bounds x="([^"]+)" y="([^"]+)"').exec(text);
    return { name, x: bounds ? Number(bounds[1]) : null, y: bounds ? Number(bounds[2]) : null };
}`;
export const features = new Function(`return ${FEATURES_SOURCE}`)();

/**
 * Records, in our page: every message from the host (type, revision, token,
 * the watched features of its content) and, once per animation frame, the
 * watched element's label and the moved element's transform, and every
 * uncaught error, rejection and console error or warning.
 */
export async function instrument({ inner }, watch) {
    await inner.evaluate(
        ({ watch, featuresSource }) => {
            const featuresOf = new Function(`return ${featuresSource}`)();
            const now = () => performance.timeOrigin + performance.now();
            const previous = window.__rc;
            if (previous?.stop) previous.stop();
            const rc = { msgs: [], canvas: [], errors: [], watch, stopped: false };
            window.__rc = rc;
            const onError = (event) =>
                rc.errors.push({
                    t: now(),
                    kind: "error",
                    text: String(event.error?.stack ?? event.message).slice(0, 600),
                });
            const onRejection = (event) =>
                rc.errors.push({
                    t: now(),
                    kind: "rejection",
                    text: String(event.reason?.stack ?? event.reason).slice(0, 600),
                });
            window.addEventListener("error", onError, true);
            window.addEventListener("unhandledrejection", onRejection, true);
            if (!console.__rcWrapped) {
                for (const level of ["error", "warn"]) {
                    const original = console[level].bind(console);
                    console[level] = (...args) => {
                        const text = args
                            .map((arg) => (arg instanceof Error ? arg.stack : String(arg)))
                            .join(" ");
                        if (!/Element template rejected/.test(text))
                            window.__rc?.errors.push({
                                t: now(),
                                kind: level,
                                text: text.slice(0, 600),
                            });
                        return original(...args);
                    };
                }
                console.__rcWrapped = true;
            }
            const onMessage = (event) => {
                const data = event.data;
                if (!data || typeof data !== "object" || typeof data.type !== "string") return;
                rc.msgs.push({
                    t: now(),
                    dir: "host->webview",
                    type: data.type,
                    rev: data.documentRevision,
                    token: data.token,
                    destructive: data.destructive,
                    length: typeof data.content === "string" ? data.content.length : undefined,
                    features: featuresOf(data.content, watch),
                });
            };
            window.addEventListener("message", onMessage, true);
            let last = "";
            const sample = () => {
                if (rc.stopped) return;
                const shape = document.querySelector(
                    `.djs-element[data-element-id="${watch.nameId}"]`,
                );
                const name = shape?.querySelector(".djs-visual text")?.textContent ?? null;
                const moved = document.querySelector(
                    `.djs-element[data-element-id="${watch.moveId}"]`,
                );
                const transform = moved?.getAttribute("transform") ?? null;
                const shapes = document.querySelectorAll(
                    ".djs-container .djs-element.djs-shape",
                ).length;
                const key = `${name}|${transform}|${shapes}`;
                if (key !== last) {
                    last = key;
                    rc.canvas.push({ t: now(), name, transform, shapes });
                }
                requestAnimationFrame(sample);
            };
            requestAnimationFrame(sample);
            rc.stop = () => {
                rc.stopped = true;
                window.removeEventListener("message", onMessage, true);
                window.removeEventListener("error", onError, true);
                window.removeEventListener("unhandledrejection", onRejection, true);
            };
        },
        { watch, featuresSource: FEATURES_SOURCE },
    );
}

/** Drains the logs the pages recorded since the last drain. */
export async function drainPages({ inner }) {
    const fromInner = await inner.evaluate(() => {
        const rc = window.__rc;
        if (!rc) return { msgs: [], canvas: [], errors: [] };
        return {
            msgs: rc.msgs.splice(0),
            canvas: rc.canvas.splice(0),
            errors: rc.errors.splice(0),
        };
    });
    return { inbound: fromInner.msgs, canvas: fromInner.canvas, errors: fromInner.errors };
}

export async function canvasState({ inner }, watch) {
    return inner.evaluate((watch) => {
        const shape = document.querySelector(`.djs-element[data-element-id="${watch.nameId}"]`);
        const moved = document.querySelector(`.djs-element[data-element-id="${watch.moveId}"]`);
        return {
            name: shape?.querySelector(".djs-visual text")?.textContent ?? null,
            transform: moved?.getAttribute("transform") ?? null,
            shapes: document.querySelectorAll(".djs-container .djs-element.djs-shape").length,
        };
    }, watch);
}

export function transformX(transform) {
    const match = /matrix\(1,?\s*0,?\s*0,?\s*1,?\s*([-\d.]+),?\s*([-\d.]+)\)/.exec(transform ?? "");
    return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
}

/** A real pointer drag on our page: down at the element's centre, ten moves, up. */
export async function dragElement(page, { inner }, elementId, { dx, dy }) {
    const box = await inner
        .locator(`.djs-element[data-element-id="${elementId}"] > .djs-hit`)
        .first()
        .boundingBox();
    if (!box) throw new Error(`no box for ${elementId}`);
    // Off the centre: a lint badge or the label can sit there.
    const x = box.x + box.width * 0.25;
    const y = box.y + box.height * 0.8;
    await page.mouse.move(x, y);
    await page.mouse.down();
    const steps = 10;
    for (let step = 1; step <= steps; step++) {
        await page.mouse.move(x + (dx * step) / steps, y + (dy * step) / steps);
    }
    await page.mouse.up();
    return performance.timeOrigin + performance.now();
}

export async function notifications(page) {
    return page
        .locator(".notifications-toasts .notification-toast .notification-list-item-message")
        .allTextContents()
        .catch(() => []);
}

export async function dialogs(page) {
    return page
        .locator(".monaco-dialog-box")
        .allTextContents()
        .catch(() => []);
}
