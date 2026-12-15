// Functions evaluated inside the app's frames.

export const LABEL_IDS = ["Start_H", "Task_A", "Gw_1", "Task_B", "Evt_New", "Task_New", "End_H", "Flow_yes"];

/** In the inner webview frame: model bounds, rendered text and the viewport, read without touching the canvas cache. */
export function measureLabelsInFrame(ids) {
    const r = (n) => Math.round(n * 100) / 100;
    const surface = globalThis.__spike3144Surface?.();
    const reg = surface?.getService?.("elementRegistry");
    const labels = {};
    for (const id of ids) {
        const el = reg?.get(id);
        if (!el) {
            labels[id] = null;
            continue;
        }
        const label = el.label;
        const host = label ?? el;
        const text = document.querySelector(`.djs-element[data-element-id="${host.id}"] > .djs-visual > text`);
        const tspans = text
            ? [...text.querySelectorAll("tspan")].map((t) => ({
                  x: r(+t.getAttribute("x")),
                  y: r(+t.getAttribute("y")),
                  text: t.textContent,
                  len: r(t.getComputedTextLength()),
              }))
            : [];
        const bb = text?.getBBox();
        labels[id] = {
            name: el.businessObject?.name,
            shape: el.waypoints ? null : { x: el.x, y: el.y, w: el.width, h: el.height },
            label: label ? { x: r(label.x), y: r(label.y), w: r(label.width), h: r(label.height) } : null,
            tspans,
            bbox: bb ? { x: r(bb.x), y: r(bb.y), w: r(bb.width), h: r(bb.height) } : null,
        };
    }
    const container = document.querySelector(".djs-container");
    const viewport = container?.querySelector("svg > g.viewport");
    let activeLayerBBox;
    try {
        const b = surface.getService("canvas").getActiveLayer().getBBox();
        activeLayerBBox = { x: r(b.x), y: r(b.y), w: r(b.width), h: r(b.height) };
    } catch (e) {
        activeLayerBBox = String(e);
    }
    return {
        labels,
        viewportTransform: viewport?.getAttribute("transform") ?? null,
        container: container ? { w: container.clientWidth, h: container.clientHeight } : null,
        activeLayerBBox,
        visibilityState: document.visibilityState,
        hasFocus: document.hasFocus(),
        inner: { w: window.innerWidth, h: window.innerHeight },
    };
}

/** In the inner webview frame: how timers and animation frames run now. */
export async function timingProbeInFrame() {
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) await new Promise((res) => setTimeout(res, 50));
    const timers10x50 = performance.now() - t0;
    let frames = 0;
    let stop = false;
    const tick = () => {
        frames++;
        if (!stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const r0 = performance.now();
    await new Promise((res) => setTimeout(res, 1000));
    stop = true;
    const elapsed = performance.now() - r0;
    return { timers10x50: Math.round(timers10x50), rafPerSecond: Math.round((frames * 1000) / elapsed), rafWindowMs: Math.round(elapsed), visibilityState: document.visibilityState };
}

/** In the main window: how Theia hides the widget that holds `iframeSrcPart`. */
export function widgetStateInMain(idPart) {
    const iframes = [...document.querySelectorAll("iframe.webview")].filter((f) => f.src.includes(idPart));
    return iframes.map((iframe) => {
        const chain = [];
        for (let el = iframe; el && el !== document.body; el = el.parentElement) {
            const cs = getComputedStyle(el);
            if (cs.display === "none" || cs.visibility !== "visible" || cs.contentVisibility !== "visible" || cs.transform !== "none" || el.classList.contains("lm-mod-hidden")) {
                chain.push({ tag: el.tagName, id: el.id, cls: el.className, display: cs.display, visibility: cs.visibility, contentVisibility: cs.contentVisibility, transform: cs.transform });
            }
        }
        const widget = iframe.closest(".theia-webview");
        const cs = getComputedStyle(widget);
        return {
            widgetClass: widget.className,
            widgetStyleAttr: widget.getAttribute("style"),
            display: cs.display,
            visibility: cs.visibility,
            contentVisibility: cs.contentVisibility,
            transform: cs.transform,
            iframeRect: (({ width, height }) => ({ width, height }))(iframe.getBoundingClientRect()),
            iframeClient: { w: iframe.clientWidth, h: iframe.clientHeight },
            hiddenAncestry: chain,
            mainPanelHiddenMode: window.__spikeShell?.mainPanel?.hiddenMode,
        };
    });
}

/** In the outer webview frame (Theia's pre/index.html): counts messages crossing it. */
export function installOuterCounter() {
    const log = (window.__spikeOuter = []);
    window.addEventListener(
        "message",
        (e) => {
            const d = e.data;
            const fromParent = e.source === window.parent;
            const payload = fromParent ? d?.args : d?.data ?? d?.args;
            log.push({
                at: Date.now(),
                dir: fromParent ? "host->page" : "page->host",
                channel: d?.channel ?? d?.command,
                type: payload?.type,
                rev: payload?.documentRevision,
                sample: log.length < 3 ? JSON.stringify(d).slice(0, 160) : undefined,
            });
        },
        true,
    );
    return true;
}

/** In the inner frame: counts host messages reaching the app's window. */
export function installInnerCounter() {
    const log = (window.__spikeInner = []);
    window.addEventListener(
        "message",
        (e) => {
            const d = e.data;
            log.push({ at: Date.now(), type: d?.type, rev: d?.documentRevision, token: typeof d?.content === "string" ? /PEER-(\d+)/.exec(d.content)?.[1] : undefined });
        },
        true,
    );
    window.__spikeMark = {
        received: (globalThis.__spike3144Received ?? []).length,
        imports: (globalThis.__spike3144?.imports ?? []).length,
    };
    return true;
}

export function readInnerCounters() {
    const mark = window.__spikeMark ?? { received: 0, imports: 0 };
    return {
        inner: window.__spikeInner ?? [],
        received: (globalThis.__spike3144Received ?? []).slice(mark.received),
        imports: (globalThis.__spike3144?.imports ?? []).slice(mark.imports).map(({ revision, start, end, ok, token, visibility, length }) => ({ revision, start, end, ok, token, visibility, length })),
    };
}

/** In the inner frame: the small edit, as a user's move of the spare task by 10 px. */
export function smallEditInFrame() {
    const surface = globalThis.__spike3144Surface();
    const spare = surface.getService("elementRegistry").get("Spare");
    surface.getService("modeling").moveElements([spare], { x: 10, y: 0 });
    return true;
}

/** In the inner frame: five chained 50 ms timers, the shape of the page's import throttle. */
export async function shortTimerProbe() {
    const t0 = performance.now();
    for (let i = 0; i < 5; i++) await new Promise((res) => setTimeout(res, 50));
    return Math.round(performance.now() - t0);
}
