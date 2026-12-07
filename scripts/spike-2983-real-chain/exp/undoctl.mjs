// What Ctrl+Z does in our editor on a designiq: document: (a) after a local
// drag only, (b) after a local drag and then a peer rename of another element.
export default async function undoctl(ctx, { tries = 5, peerWrite = false } = {}) {
    const L2 = await import(`./lib2.mjs?t=${Date.now()}`);
    const page = ctx.page;
    const rows = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        const { lib, common, frames, peer } = await L2.freshOpen(ctx);
        const y0 = L2.boundsIn(peer.text(), "Task_ShipOrder")?.y;
        await L2.dragFromCenter(page, frames, "Task_ShipOrder", { dx: 0, dy: 40 });
        await common.settle(ctx, lib, frames, { quietMs: 1200 });
        const y1 = L2.boundsIn(peer.text(), "Task_ShipOrder")?.y;
        const name0 = L2.nameIn(peer.text(), "Task_CheckOrder");
        if (peerWrite) {
            peer.write(common.renameIn(peer.text(), "Task_CheckOrder", `Verify order ${attempt}`));
            await common.settle(ctx, lib, frames, { quietMs: 1200 });
        }
        const name1 = L2.nameIn(peer.text(), "Task_CheckOrder");
        await L2.clickEmptyCanvas(page, frames);
        const t0 = ctx.now();
        await page.keyboard.press("Control+Z");
        const afterUndo = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const snap = await common.snapshot(ctx, lib, frames, peer);
        const canvasShip = await L2.centerOf(frames, "Task_ShipOrder");
        rows.push({
            attempt,
            peerWrite,
            shipY: `${y0}->${y1}->${L2.boundsIn(peer.text(), "Task_ShipOrder")?.y}`,
            checkName: `${name0}->${name1}->${L2.nameIn(peer.text(), "Task_CheckOrder")}`,
            canvasCheckName: await L2.labelOnCanvas(frames, "Task_CheckOrder"),
            canvasShipCenterY: Math.round(canvasShip.y),
            webviewSyncs: L2.messagesOf(afterUndo, "SyncDocumentCommand").length,
            docChanges: afterUndo.events
                .filter((event) => event.kind === "change")
                .map(
                    (event) =>
                        `${Math.round(event.t - t0)} reason=${event.reason ?? "-"} ${event.changes.map((c) => `-${c.rangeLength}+${c.textLength}`).join(" ")}`,
                ),
            hostToWebview: afterUndo.messages
                .filter((m) => m.dir === "host->webview")
                .map((m) => m.type)
                .join(","),
            roomEqualsDocument: snap.roomEqualsDocument,
            dirty: snap.documentDirty,
        });
    }
    return rows;
}
