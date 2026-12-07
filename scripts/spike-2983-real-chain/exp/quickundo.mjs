// Item 3 follow-up: Ctrl+Z within our 300 ms sync debounce. One key runs
// bpmn-js's own undo (of the edit not yet in the document) and VS Code's
// document undo (of the document's last change). Does one Ctrl+Z then revert two changes?
//   variant "peer": the peer renames Task_CheckOrder, then our drag of Task_ShipOrder, Ctrl+Z `delayMs` after mouse-up
//   variant "own": our drag of EndEvent_OrderShipped (synced), then our drag of Task_ShipOrder, Ctrl+Z `delayMs` after mouse-up
export default async function quickundo(ctx, { tries = 5, variant = "peer", delayMs = 100 } = {}) {
    const L2 = await import(`./lib2.mjs?t=${Date.now()}`);
    const L3 = await import(`./lib3.mjs?t=${Date.now()}`);
    const page = ctx.page;
    const rows = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        const { lib, common, frames, peer } = await L2.freshOpen(ctx);
        await L3.installKeyLog(frames);
        const docText = async () =>
            (await ctx.probe("documents", { scheme: "designiq" })).find((d) =>
                d.uri.endsWith(ctx.state.file),
            )?.text;
        const state = (text) => ({
            shipY: L2.boundsIn(text, "Task_ShipOrder")?.y,
            endY: L2.boundsIn(text, "EndEvent_OrderShipped")?.y,
            check: L2.nameIn(text, "Task_CheckOrder"),
        });
        if (variant === "peer") {
            peer.write(common.renameIn(peer.text(), "Task_CheckOrder", `Peer rename ${attempt}`));
        } else {
            await L2.dragFromCenter(page, frames, "EndEvent_OrderShipped", { dx: 0, dy: 60 });
        }
        await common.settle(ctx, lib, frames, { quietMs: 1200 });
        const before = state(peer.text());
        await L2.clickEmptyCanvas(page, frames);
        const tUp = await L2.dragFromCenter(page, frames, "Task_ShipOrder", { dx: 0, dy: 40 });
        const shipCanvasAfterDrag = Math.round((await L2.centerOf(frames, "Task_ShipOrder")).y);
        const wait = delayMs - (ctx.now() - tUp);
        if (wait > 0) await lib.delay(wait);
        const tKey = ctx.now();
        await page.keyboard.press("Control+Z");
        const after = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const doc = await docText();
        const ship = await L2.centerOf(frames, "Task_ShipOrder");
        const end = await L2.centerOf(frames, "EndEvent_OrderShipped");
        rows.push({
            attempt,
            variant,
            keyMsAfterMouseUp: Math.round(tKey - tUp),
            before,
            room: state(peer.text()),
            document: doc ? state(doc) : null,
            canvas: {
                shipCenterY: `${shipCanvasAfterDrag}->${Math.round(ship.y)}`,
                endCenterY: Math.round(end.y),
                check: await L2.labelOnCanvas(frames, "Task_CheckOrder"),
            },
            syncs: L2.messagesOf(after, "SyncDocumentCommand").map(
                (m) => `${Math.round(m.t - tKey)} r${m.rev}`,
            ),
            docChanges: after.events
                .filter((e) => e.kind === "change")
                .map(
                    (e) =>
                        `${Math.round(e.t - tKey)} reason=${e.reason ?? "-"} ${e.changes.map((c) => `-${c.rangeLength}+${c.textLength}`).join(" ")}`,
                ),
            hostToWebview: after.messages
                .filter((m) => m.dir === "host->webview")
                .map((m) => `${Math.round(m.t - tKey)} ${m.type}`),
            keys: (await L3.drainKeyLog(frames))
                .filter((k) => k.key === "z" || k.key === "Z")
                .map(
                    (k) =>
                        `${k.phase}${k.preventedBeforeVsCode !== undefined ? ` preventedBeforeVsCode=${k.preventedBeforeVsCode}` : ` active=${k.active}`}`,
                ),
            roomEqualsDocument: doc === peer.text(),
        });
    }
    return { rows };
}
