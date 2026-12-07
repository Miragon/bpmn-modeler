// Item 2 of the third run: after the case-4 wedge (release over empty canvas
// after the peer's import, round 2's "harness" gesture), does syncing come back?
//   variant "peer": a later peer write (a rename), then a drag and a label edit
//   variant "toggle": the mode strip's Implement -> Design (a live setMode on the same modeler), then a drag
//   variant "view": the mode strip's Implement -> View -> Implement (two rebuilds), then a drag
//   variant "reopen": close the editor and open it again, then a drag
// A fresh editor and a fresh wedge per try.
export default async function recover(ctx, { tries = 5, variant = "peer", shots = false } = {}) {
    const L2 = await import(`./lib2.mjs?t=${Date.now()}`);
    const L3 = await import(`./lib3.mjs?t=${Date.now()}`);
    const page = ctx.page;
    const rows = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        const mark = L2.logMark(ctx);
        let opened = await L2.freshOpen(ctx);
        const { lib, common, peer } = opened;
        const endBeforeWedge = L2.boundsIn(peer.text(), "EndEvent_OrderShipped")?.y;
        const shipBeforeWedge = L2.boundsIn(peer.text(), "Task_ShipOrder")?.y;
        const wedge = await L3.wedge(ctx, L2, opened, attempt);
        // the wedged state, as round 2 measured it: a drag does not sync
        const wedgedDrag = await L3.laterDrag(ctx, L2, opened, "EndEvent_OrderShipped", 60);
        const roomBefore = peer.text();
        const t0 = ctx.now();
        const step = { variant };
        if (variant === "peer") {
            const name = `After wedge ${attempt}`;
            const tPeer = peer.write(common.renameIn(peer.text(), "Task_CheckOrder", name));
            const drawn = await L2.waitForLabel(opened.frames, "Task_CheckOrder", name, 3000);
            const after = await common.settle(ctx, lib, opened.frames, { quietMs: 1500 });
            step.peerDrawnMs = drawn ? Math.round(drawn - tPeer) : null;
            step.pageErrors = after.errors.map((e) => e.text.split("\n")[0].slice(0, 160));
            step.logErrorCommands = after.messages
                .filter((m) => /^Log/.test(m.type))
                .map((m) => m.text?.slice(0, 160));
            step.hostToWebview = after.messages
                .filter((m) => m.dir === "host->webview")
                .map((m) => `${Math.round(m.t - tPeer)} ${m.type}`);
        } else if (variant === "toggle") {
            step.before = (await L3.modeStrip(opened.frames)).mode;
            const state = await L3.selectMode(page, opened.frames, "design");
            const after = await common.settle(ctx, lib, opened.frames, { quietMs: 1500 });
            step.after = state.mode;
            step.timedOut = state.timedOut ?? false;
            step.pageErrors = after.errors.map((e) => e.text.split("\n")[0].slice(0, 160));
            step.webviewToHost = after.messages
                .filter((m) => m.dir === "webview->host")
                .map((m) => `${Math.round(m.t - t0)} ${m.type}${m.status ? `:${m.status}` : ""}`);
        } else if (variant === "view") {
            step.before = (await L3.modeStrip(opened.frames)).mode;
            const toView = await L3.selectMode(page, opened.frames, "view");
            const afterView = await common.settle(ctx, lib, opened.frames, { quietMs: 1200 });
            step.view = {
                mode: toView.mode,
                timedOut: toView.timedOut ?? false,
                shapes: await L3.shapeCount(opened.frames),
            };
            step.view.webviewToHost = afterView.messages
                .filter((m) => m.dir === "webview->host")
                .map((m) => `${Math.round(m.t - t0)} ${m.type}${m.status ? `:${m.status}` : ""}`);
            step.view.pageErrors = afterView.errors.map((e) => e.text.split("\n")[0].slice(0, 160));
            step.view.logErrorCommands = afterView.messages
                .filter((m) => /^Log/.test(m.type))
                .map((m) => m.text?.slice(0, 160));
            step.view.roomChanged = peer.text() !== roomBefore;
            const back = await L3.selectMode(page, opened.frames, step.before ?? "implement");
            const afterBack = await common.settle(ctx, lib, opened.frames, { quietMs: 1200 });
            step.back = {
                mode: back.mode,
                timedOut: back.timedOut ?? false,
                shapes: await L3.shapeCount(opened.frames),
            };
            step.back.webviewToHost = afterBack.messages
                .filter((m) => m.dir === "webview->host")
                .map((m) => `${Math.round(m.t - t0)} ${m.type}${m.status ? `:${m.status}` : ""}`);
            step.back.pageErrors = afterBack.errors.map((e) => e.text.split("\n")[0].slice(0, 160));
            step.back.logErrorCommands = afterBack.messages
                .filter((m) => /^Log/.test(m.type))
                .map((m) => m.text?.slice(0, 160));
            // what the rebuilt surfaces loaded: the wedged modeler's export
            const ship = await L2.centerOf(opened.frames, "Task_ShipOrder").catch(() => null);
            const end = await L2.centerOf(opened.frames, "EndEvent_OrderShipped").catch(() => null);
            step.back.canvasShipY = ship ? Math.round(ship.y) : null;
            step.back.canvasEndY = end ? Math.round(end.y) : null;
            step.roomChangedBySwitch = peer.text() !== roomBefore;
            step.roomEndYAfterSwitch = L2.boundsIn(peer.text(), "EndEvent_OrderShipped")?.y ?? null;
        } else if (variant === "reopen") {
            opened = { ...opened, ...(await L3.reopen(ctx, L2)) };
            step.reopenMs = opened.reopenMs;
            step.shapes = await L3.shapeCount(opened.frames);
            step.mode = (await L3.modeStrip(opened.frames)).mode;
            step.checkLabel = await L2.labelOnCanvas(opened.frames, "Task_CheckOrder");
            step.roomChanged = peer.text() !== roomBefore;
        }
        if (shots && attempt === 1)
            await page.screenshot({ path: `/rc/out/recover-${variant}-after.png` });
        const drag = await L3.laterDrag(ctx, L2, opened, "EndEvent_OrderShipped", -40);
        const label = await L3.laterLabel(ctx, L2, opened, "Task_ShipOrder", `Dispatch ${attempt}`);
        if (shots && attempt === 1)
            await page.screenshot({ path: `/rc/out/recover-${variant}-later.png` });
        const snap = await common.snapshot(ctx, lib, opened.frames, peer);
        const logs = L2.logSince(ctx, mark);
        rows.push({
            attempt,
            wedged: wedge.wedged,
            wedge: {
                drawnMsAfterPeer: wedge.drawnMsAfterPeer,
                underPointer: wedge.underPointer,
                pageErrors: wedge.pageErrors.length,
                logErrorCommands: wedge.logErrorCommands.length,
            },
            wedgedDrag: {
                inRoom: wedgedDrag.inRoom,
                syncs: wedgedDrag.syncs,
                canvasDy: wedgedDrag.canvasDy,
            },
            step,
            laterDrag: drag,
            laterLabel: label,
            recovered: drag.inRoom && label.inRoom,
            // the wedged drag (+60 px) and the held move: do they surface in the room later?
            roomEndY: `${endBeforeWedge}->${L2.boundsIn(peer.text(), "EndEvent_OrderShipped")?.y} (later drag -40 px)`,
            roomShipY: `${shipBeforeWedge}->${L2.boundsIn(peer.text(), "Task_ShipOrder")?.y}`,
            roomEqualsDocument: snap.roomEqualsDocument,
            dirty: snap.documentDirty,
            ourLogErrors: logs.ours.map((line) => line.slice(24, 220)),
        });
    }
    return { rows };
}
