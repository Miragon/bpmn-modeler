// Helpers of the third real-chain run: the mode strip, VS Code's quick pick,
// the case-4 wedge, a later edit's outcome and a key log inside our page.
/* global document, window */

export async function shapeCount(frames) {
    return frames.inner
        .evaluate(() => document.querySelectorAll(".djs-container .djs-element.djs-shape").length)
        .catch(() => null);
}

export async function modeStrip(frames) {
    return frames.inner.evaluate(() => {
        const host = document.querySelector("[data-surface-mode]");
        const chip = document.querySelector(".mode-chip");
        return {
            mode: host?.getAttribute("data-surface-mode") ?? null,
            busy: host?.getAttribute("aria-busy") ?? null,
            chip: chip ? chip.textContent.trim() : null,
            items: [...document.querySelectorAll(".mode-menu-item")].map((item) => ({
                mode: item.dataset.mode,
                disabled: item.getAttribute("aria-disabled") === "true",
            })),
        };
    });
}

/** Opens the mode menu and clicks `mode`; waits until the strip is not busy and shows it. */
export async function selectMode(page, frames, mode, timeoutMs = 10_000) {
    const frame = await frames.inner.frameElement().then((element) => element.boundingBox());
    const chip = await frames.inner.locator(".mode-chip").boundingBox();
    if (!chip) throw new Error("no mode chip");
    await page.mouse.click(chip.x + chip.width / 2, chip.y + chip.height / 2);
    await new Promise((done) => setTimeout(done, 250));
    const item = await frames.inner.locator(`.mode-menu-item[data-mode="${mode}"]`).boundingBox();
    if (!item) throw new Error(`no mode item ${mode}`);
    await page.mouse.click(item.x + item.width / 2, item.y + item.height / 2);
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const state = await modeStrip(frames).catch(() => null);
        if (state && state.mode === mode && state.busy === "false") return { ...state, frame };
        if (Date.now() > deadline) return { ...state, timedOut: true };
        await new Promise((done) => setTimeout(done, 100));
    }
}

/** VS Code's quick pick in the workbench: visible, its placeholder and rows. */
export async function quickPick(page) {
    return page.evaluate(() => {
        const widget = document.querySelector(".quick-input-widget");
        const visible =
            widget !== null && widget.style.display !== "none" && widget.offsetParent !== null;
        return {
            visible,
            placeholder: visible
                ? (widget.querySelector(".quick-input-box input")?.getAttribute("placeholder") ??
                  null)
                : null,
            rows: visible
                ? [...widget.querySelectorAll(".monaco-list-row")].map((row) =>
                      row.getAttribute("aria-label"),
                  )
                : [],
        };
    });
}

export async function waitForQuickPick(page, timeoutMs = 3000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        const state = await quickPick(page);
        if (state.visible) return { ...state, t: performance.timeOrigin + performance.now() };
        await new Promise((done) => setTimeout(done, 20));
    }
    return { visible: false, t: null };
}

/** Clicks the quick pick row whose label starts with `label`. */
export async function pickRow(page, label) {
    const row = page.locator(".quick-input-widget .monaco-list-row", { hasText: label }).first();
    await row.click();
}

/**
 * The case-4 "harness" gesture: down on Task_ShipOrder, 3 moves down, the peer
 * renames Task_CheckOrder, wait until drawn (+50 ms), 3 more moves, up over
 * empty canvas. Returns whether the editor wedged (a page error at release).
 */
export async function wedge(ctx, L2, { lib, common, frames, peer }, attempt, stepPx = 10) {
    const page = ctx.page;
    const start = await L2.centerOf(frames, "Task_ShipOrder");
    const newName = `Verify order ${attempt}-${Date.now() % 10000}`;
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let step = 1; step <= 3; step++) await page.mouse.move(start.x, start.y + stepPx * step);
    const tPeer = peer.write(common.renameIn(peer.text(), "Task_CheckOrder", newName));
    const tDrawn = await L2.waitForLabel(frames, "Task_CheckOrder", newName, 3000);
    await lib.delay(50);
    for (const step of [4, 5, 6]) await page.mouse.move(start.x, start.y + stepPx * step);
    const end = { x: start.x, y: start.y + stepPx * 6 };
    const underPointer = await L2.hitAt(frames, end);
    await page.mouse.up();
    const held = await common.settle(ctx, lib, frames, { quietMs: 1500 });
    const errors = held.errors.map((e) => e.text.split("\n")[0].slice(0, 160));
    return {
        drawnMsAfterPeer: tDrawn ? Math.round(tDrawn - tPeer) : null,
        underPointer: `${underPointer.tag}.${underPointer.className.slice(0, 30)} ${underPointer.elementId ?? ""}`,
        wedged: errors.some((text) => /reading 'children'/.test(text)),
        pageErrors: errors,
        logErrorCommands: held.messages
            .filter((m) => /^Log/.test(m.type))
            .map((m) => m.text?.slice(0, 160)),
        peerName: newName,
    };
}

/** A later drag of `id` by `dy`: in the room, on the canvas, how many syncs. */
export async function laterDrag(
    ctx,
    L2,
    { lib, common, frames, peer },
    id = "EndEvent_OrderShipped",
    dy = 60,
) {
    const page = ctx.page;
    await L2.clickEmptyCanvas(page, frames);
    const before = L2.boundsIn(peer.text(), id);
    const centerBefore = await L2.centerOf(frames, id);
    await L2.dragFromCenter(page, frames, id, { dx: 0, dy });
    const after = await common.settle(ctx, lib, frames, { quietMs: 1500 });
    const roomAfter = L2.boundsIn(peer.text(), id);
    const centerAfter = await L2.centerOf(frames, id).catch(() => null);
    return {
        inRoom: roomAfter?.y !== before?.y,
        room: `${before?.y}->${roomAfter?.y}`,
        canvasDy: centerAfter ? Math.round(centerAfter.y - centerBefore.y) : null,
        syncs: L2.messagesOf(after, "SyncDocumentCommand").length,
        pageErrors: after.errors.map((e) => e.text.split("\n")[0].slice(0, 160)),
        logErrorCommands: after.messages
            .filter((m) => /^Log/.test(m.type))
            .map((m) => m.text?.slice(0, 160)),
    };
}

/** A later label edit of `id`: in the room, on the canvas, how many syncs. */
export async function laterLabel(ctx, L2, { lib, common, frames, peer }, id, text) {
    const page = ctx.page;
    const gesture = await L2.editLabel(page, frames, id, text);
    const after = await common.settle(ctx, lib, frames, { quietMs: 1500 });
    return {
        opened: gesture.opened,
        inRoom: L2.nameIn(peer.text(), id) === text,
        onCanvas:
            (await L2.labelOnCanvas(frames, id))?.replace(/\s+/g, "") === text.replace(/\s+/g, ""),
        syncs: L2.messagesOf(after, "SyncDocumentCommand").length,
        pageErrors: after.errors.map((e) => e.text.split("\n")[0].slice(0, 160)),
    };
}

/**
 * Records every keydown in our page: at window capture (target, active
 * element) and at document bubble, which runs after diagram-js's listener on
 * the canvas svg and before VS Code's own window listener, so
 * `preventedBeforeVsCode` is diagram-js (or another page listener) handling it.
 */
export async function installKeyLog(frames) {
    await frames.inner.evaluate(() => {
        if (window.__rcKeys) return;
        const keys = [];
        window.__rcKeys = keys;
        const now = () => performance.timeOrigin + performance.now();
        const describe = (element) =>
            element
                ? `${element.tagName}.${String(element.getAttribute?.("class") ?? "").slice(0, 40)}`
                : null;
        window.addEventListener(
            "keydown",
            (event) => {
                if (!event.ctrlKey && !event.metaKey) return;
                keys.push({
                    t: now(),
                    phase: "capture",
                    key: event.key,
                    shift: event.shiftKey,
                    target: describe(event.target),
                    active: describe(document.activeElement),
                });
            },
            true,
        );
        document.addEventListener("keydown", (event) => {
            if (!event.ctrlKey && !event.metaKey) return;
            keys.push({
                t: now(),
                phase: "document-bubble",
                key: event.key,
                shift: event.shiftKey,
                preventedBeforeVsCode: event.defaultPrevented,
            });
        });
    });
}

/**
 * Closes every editor (revert and close, as freshOpen) and opens the same
 * model again without a peer write in between; instruments the new page.
 */
export async function reopen(ctx, L2) {
    const { lib, common } = await L2.libs();
    await ctx.probe("closeAll");
    await lib.delay(800);
    const tOpen = ctx.now();
    await ctx.probe("executeCommand", {
        command: "vscode.openWith",
        args: [{ $uri: lib.uriOf(ctx.state.file) }, "bpmn-modeler.bpmn"],
    });
    const frames = await lib.waitForWebview(ctx.page);
    const tDrawn = ctx.now();
    await lib.delay(1200);
    await lib.instrument(frames, ctx.state.watch);
    await common.settle(ctx, lib, frames, { quietMs: 800 });
    return { frames, reopenMs: Math.round(tDrawn - tOpen) };
}

export async function drainKeyLog(frames) {
    return frames.inner.evaluate(() => (window.__rcKeys ? window.__rcKeys.splice(0) : []));
}
