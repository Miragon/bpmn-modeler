// Item 4 of the third run: case 3 (typed input pending in the properties
// panel's Name field of Task_ShipOrder when the peer renames Task_CheckOrder
// 100 ms after the last key, which blanks the canvas), then close and reopen
// the editor: does the diagram come back, does a later drag and a label edit sync?
/* global document */
async function openNameField(page, frames) {
    const header = await frames.inner.evaluate(() => {
        const field = document.querySelector("#bio-properties-panel-name");
        const group = field?.closest(".bio-properties-panel-group");
        const header = group?.querySelector(".bio-properties-panel-group-header");
        if (!header) return { found: Boolean(field), open: false, box: null };
        const open = header.classList.contains("open");
        const rect = header.getBoundingClientRect();
        return { found: true, open, box: { x: rect.x + 20, y: rect.y + rect.height / 2 } };
    });
    if (header.found && !header.open && header.box) {
        const frame = await frames.inner.frameElement().then((element) => element.boundingBox());
        await page.mouse.click(frame.x + header.box.x, frame.y + header.box.y);
        await new Promise((done) => setTimeout(done, 300));
    }
    const box = await frames.inner.locator("#bio-properties-panel-name").boundingBox();
    if (!box) throw new Error("no Name field in the properties panel");
    return box;
}

export default async function case3reopen(
    ctx,
    { tries = 5, delayMs = 100, typed = "Ship parcel" } = {},
) {
    const L2 = await import(`./lib2.mjs?t=${Date.now()}`);
    const L3 = await import(`./lib3.mjs?t=${Date.now()}`);
    const page = ctx.page;
    const rows = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        const mark = L2.logMark(ctx);
        let opened = await L2.freshOpen(ctx);
        const { lib, common, peer } = opened;
        const ship = await L2.centerOf(opened.frames, "Task_ShipOrder");
        await page.mouse.click(ship.x, ship.y);
        await lib.delay(400);
        const field = await openNameField(page, opened.frames);
        await page.mouse.click(field.x + field.width / 2, field.y + field.height / 2);
        await page.keyboard.press("Control+A");
        await lib.delay(100);
        await page.keyboard.type(typed, { delay: 15 });
        const tLastKey = ctx.now();
        await lib.delay(delayMs);
        const newName = `Verify order ${attempt}-${Date.now() % 10000}`;
        const tPeer = peer.write(common.renameIn(peer.text(), "Task_CheckOrder", newName));
        const afterPeer = await common.settle(ctx, lib, opened.frames, { quietMs: 2000 });
        const broken = {
            peerMsAfterLastKey: Math.round(tPeer - tLastKey),
            shapes: await L3.shapeCount(opened.frames),
            logErrorCommands: afterPeer.messages
                .filter((m) => /^Log/.test(m.type))
                .map((m) => m.text?.slice(0, 120)),
            typedInRoom: L2.nameIn(peer.text(), "Task_ShipOrder") === typed,
            peerInRoom: L2.nameIn(peer.text(), "Task_CheckOrder") === newName,
        };
        if (attempt === 1) await page.screenshot({ path: "/rc/out/case3reopen-broken.png" });
        const roomBefore = peer.text();
        opened = { ...opened, ...(await L3.reopen(ctx, L2)) };
        const reopened = {
            reopenMs: opened.reopenMs,
            shapes: await L3.shapeCount(opened.frames),
            checkLabel: await L2.labelOnCanvas(opened.frames, "Task_CheckOrder"),
            shipLabel: await L2.labelOnCanvas(opened.frames, "Task_ShipOrder"),
            roomChangedByReopen: peer.text() !== roomBefore,
        };
        if (attempt === 1) await page.screenshot({ path: "/rc/out/case3reopen-reopened.png" });
        const drag =
            reopened.shapes >= 3
                ? await L3.laterDrag(ctx, L2, opened, "EndEvent_OrderShipped", 60)
                : null;
        const label =
            reopened.shapes >= 3
                ? await L3.laterLabel(ctx, L2, opened, "Task_ShipOrder", `Dispatch ${attempt}`)
                : null;
        const snap = await common.snapshot(ctx, lib, opened.frames, peer);
        const logs = L2.logSince(ctx, mark);
        rows.push({
            attempt,
            broken,
            reopened,
            laterDrag: drag,
            laterLabel: label,
            recovered: Boolean(drag?.inRoom && label?.inRoom),
            roomEqualsDocument: snap.roomEqualsDocument,
            dirty: snap.documentDirty,
            ourLogErrors: logs.ours.map((line) => line.slice(24, 200)),
        });
    }
    return { rows };
}
