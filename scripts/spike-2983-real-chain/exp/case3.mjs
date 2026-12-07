// Case 3 in the real chain: typed input waits in the properties panel's Name
// field of Task_ShipOrder when the peer renames Task_CheckOrder `delayMs`
// after the last key. Does the import fail, the canvas go blank, do later
// edits sync, does designIQ's save (300 ms later) flush anything?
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

async function shapeCount(frames) {
    return frames.inner.evaluate(
        () => document.querySelectorAll(".djs-container .djs-element.djs-shape").length,
    );
}

export default async function case3(
    ctx,
    { tries = 5, delayMs = 100, typed = "Ship parcel", control = false, shots = false } = {},
) {
    const L2 = await import(`./lib2.mjs?t=${Date.now()}`);
    const page = ctx.page;
    const rows = [];
    const details = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        const mark = L2.logMark(ctx);
        const { lib, common, frames, peer } = await L2.freshOpen(ctx);
        const ship = await L2.centerOf(frames, "Task_ShipOrder");
        await page.mouse.click(ship.x, ship.y);
        await lib.delay(400);
        const field = await openNameField(page, frames);
        await page.mouse.click(field.x + field.width / 2, field.y + field.height / 2);
        await page.keyboard.press("Control+A");
        await lib.delay(100);
        await page.keyboard.type(typed, { delay: 15 });
        const tLastKey = ctx.now();
        // control: let the panel's debounce and our sync run before the peer writes
        await lib.delay(control ? 2500 : delayMs);
        const newName = `Verify order ${attempt}-${Date.now() % 10000}`;
        const written = common.renameIn(peer.text(), "Task_CheckOrder", newName);
        const tPeer = peer.write(written);
        const afterPeer = await common.settle(ctx, lib, frames, { quietMs: 2000 });
        const roomAfter = peer.text();
        const shapesAfter = await shapeCount(frames);
        const snapAfter = await common.snapshot(ctx, lib, frames, peer);

        // a later edit: drag the end event if it is drawn, else rename the process in the panel
        let laterEdit;
        const endBefore = L2.boundsIn(peer.text(), "EndEvent_OrderShipped");
        const hasEnd = (await L2.shapeIds(frames)).includes("EndEvent_OrderShipped");
        let panelHeader = null;
        if (hasEnd) {
            await L2.clickEmptyCanvas(page, frames);
            if (shots) await page.screenshot({ path: `/rc/out/case3-${attempt}-beforedrag.png` });
            await L2.dragFromCenter(page, frames, "EndEvent_OrderShipped", { dx: 0, dy: 60 });
            if (shots) await page.screenshot({ path: `/rc/out/case3-${attempt}-afterdrag.png` });
        } else {
            panelHeader = await frames.inner.evaluate(
                () => document.querySelector(".bio-properties-panel-header")?.textContent?.trim() ?? null,
            );
            const nameField = await openNameField(page, frames).catch(() => null);
            if (nameField) {
                await page.mouse.click(nameField.x + nameField.width / 2, nameField.y + nameField.height / 2);
                await page.keyboard.press("Control+A");
                await page.keyboard.type("Order process later", { delay: 15 });
                await page.keyboard.press("Tab");
            }
            if (attempt === 1) await page.screenshot({ path: "/rc/out/case3-blank.png" });
        }
        const afterLater = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const endAfter = L2.boundsIn(peer.text(), "EndEvent_OrderShipped");
        laterEdit = {
            kind: hasEnd ? "drag EndEvent" : `panel rename of what the panel shows (${panelHeader})`,
            inRoom: hasEnd ? endAfter?.y !== endBefore?.y : peer.text().includes("Order process later"),
            pageErrors: afterLater.errors.map((e) => e.text.split("\n")[0].slice(0, 160)),
            syncs: L2.messagesOf(afterLater, "SyncDocumentCommand").length,
            logErrorCommands: afterLater.messages.filter((m) => /^Log/.test(m.type)).map((m) => m.text?.slice(0, 160)),
            errors: afterLater.errors.length,
        };

        // a second peer write: does the canvas come back, and does a drag after it sync?
        const secondName = `Verify again ${attempt}`;
        peer.write(common.renameIn(peer.text(), "Task_CheckOrder", secondName));
        const afterSecond = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const shapesAfterSecond = await shapeCount(frames);
        let recovered = null;
        if ((await L2.shapeIds(frames)).includes("EndEvent_OrderShipped")) {
            const before = L2.boundsIn(peer.text(), "EndEvent_OrderShipped");
            await L2.clickEmptyCanvas(page, frames);
            await L2.dragFromCenter(page, frames, "EndEvent_OrderShipped", { dx: 0, dy: -40 });
            const afterDrag = await common.settle(ctx, lib, frames, { quietMs: 1500 });
            const after = L2.boundsIn(peer.text(), "EndEvent_OrderShipped");
            recovered = {
                dragInRoom: after?.y !== before?.y,
                syncs: L2.messagesOf(afterDrag, "SyncDocumentCommand").length,
                logErrorCommands: afterDrag.messages.filter((m) => /^Log/.test(m.type)).map((m) => m.text?.slice(0, 160)),
            };
        }
        const logs = L2.logSince(ctx, mark);
        rows.push({
            attempt,
            control,
            peerMsAfterLastKey: Math.round(tPeer - tLastKey),
            shapesAfter,
            typedInRoom: L2.nameIn(roomAfter, "Task_ShipOrder") === typed,
            shipNameInRoom: L2.nameIn(roomAfter, "Task_ShipOrder"),
            peerInRoom: L2.nameIn(roomAfter, "Task_CheckOrder") === newName,
            roomIsPeerText: roomAfter === written,
            roomEqualsDocument: snapAfter.roomEqualsDocument,
            dirty: snapAfter.documentDirty,
            syncsAfterPeer: L2.messagesOf(afterPeer, "SyncDocumentCommand").map((m) => `${Math.round(m.t - tPeer)} r${m.rev}`),
            flushReplies: afterPeer.messages
                .filter((m) => m.type === "DocumentFlushedCommand")
                .map((m) => `${m.status}@${Math.round(m.t - tPeer)}`),
            docChangesAfterPeer: afterPeer.events
                .filter((event) => event.kind === "change")
                .map((event) => `${Math.round(event.t - tPeer)}:${event.changes.map((c) => `-${c.rangeLength}+${c.textLength}`).join(" ")}`),
            savesAfterPeer: afterPeer.events.filter((event) => event.kind === "didSave").length,
            logErrorCommands: afterPeer.messages.filter((m) => /^Log/.test(m.type)).map((m) => m.text?.slice(0, 200)),
            pageErrors: afterPeer.errors.map((e) => e.text.split("\n")[0].slice(0, 160)),
            laterEdit,
            shapesAfterSecondPeer: shapesAfterSecond,
            secondPeerLogErrorCommands: afterSecond.messages.filter((m) => /^Log/.test(m.type)).map((m) => m.text?.slice(0, 160)),
            recovered,
            ourLogErrors: logs.ours.map((line) => line.slice(24, 260)),
        });
        details.push({ attempt, afterPeer: L2.short(afterPeer, tPeer, common), afterSecond: L2.short(afterSecond, tPeer, common) });
    }
    return { rows, details };
}
