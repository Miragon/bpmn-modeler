// Case 2 in the real chain: the label editor of Task_ShipOrder is open with
// typed text when the peer renames Task_CheckOrder. Is the text lost, the
// editor closed, the peer's text written back? Then one Backspace: is the
// selected task deleted, and does the deletion reach the room?
/* global document */
const SELECTED = () =>
    [...document.querySelectorAll(".djs-element.selected")].map((element) =>
        element.getAttribute("data-element-id"),
    );

export default async function case2(ctx, { tries = 5, typed = "Dispatch parcel", backspace = true } = {}) {
    const L2 = await import(`./lib2.mjs?t=${Date.now()}`);
    const page = ctx.page;
    const rows = [];
    const details = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        const mark = L2.logMark(ctx);
        const { lib, common, frames, peer } = await L2.freshOpen(ctx);
        const ship = await L2.centerOf(frames, "Task_ShipOrder");
        await page.mouse.click(ship.x, ship.y);
        await lib.delay(500);
        await page.mouse.dblclick(ship.x, ship.y);
        await lib.delay(200);
        await page.keyboard.press("Control+A");
        await page.keyboard.type(typed, { delay: 15 });
        const editorBefore = await L2.labelEditor(frames);
        const selectedBefore = await frames.inner.evaluate(SELECTED);
        await common.settle(ctx, lib, frames, { quietMs: 400, maxMs: 2000 });

        const newName = `Verify order ${attempt}-${Date.now() % 10000}`;
        const written = common.renameIn(peer.text(), "Task_CheckOrder", newName);
        const tPeer = peer.write(written);
        const tDrawn = await L2.waitForLabel(frames, "Task_CheckOrder", newName, 3000);
        const editorRightAfter = await L2.labelEditor(frames);
        const afterPeer = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const editorAfter = await L2.labelEditor(frames);
        const selectedAfter = await frames.inner.evaluate(SELECTED);
        const roomAfter = peer.text();
        const snapAfter = await common.snapshot(ctx, lib, frames, peer);
        const changes = afterPeer.events.filter((event) => event.kind === "change");

        let keys = null;
        if (backspace) {
            await page.keyboard.press("Backspace");
            const afterKey = await common.settle(ctx, lib, frames, { quietMs: 1500 });
            const shapes = await L2.shapeIds(frames);
            keys = {
                onCanvas: shapes.includes("Task_ShipOrder"),
                inRoom: L2.hasElement(peer.text(), "Task_ShipOrder"),
                syncs: L2.messagesOf(afterKey, "SyncDocumentCommand").length,
                docChanges: afterKey.events.filter((event) => event.kind === "change").length,
                saves: afterKey.events.filter((event) => event.kind === "didSave").length,
                errors: afterKey.errors.length,
            };
            details.push({ attempt, backspace: L2.short(afterKey, tPeer, common) });
        }
        const logs = L2.logSince(ctx, mark);
        rows.push({
            attempt,
            editorBefore,
            selectedBefore: selectedBefore.join(","),
            drawnMsAfterPeer: tDrawn ? Math.round(tDrawn - tPeer) : null,
            editorRightAfterImport: editorRightAfter.open,
            editorAfter,
            typedInRoom: L2.nameIn(roomAfter, "Task_ShipOrder") === typed,
            typedOnCanvas:
                (await L2.labelOnCanvas(frames, "Task_ShipOrder"))?.replace(/\s+/g, "") ===
                typed.replace(/\s+/g, ""),
            shipNameInRoom: L2.nameIn(roomAfter, "Task_ShipOrder"),
            peerInRoom: L2.nameIn(roomAfter, "Task_CheckOrder") === newName,
            roomIsPeerText: roomAfter === written,
            roomEqualsDocument: snapAfter.roomEqualsDocument,
            syncsAfterPeer: L2.messagesOf(afterPeer, "SyncDocumentCommand").map((m) => Math.round(m.t - tPeer)),
            flushReplies: afterPeer.messages
                .filter((m) => m.type === "DocumentFlushedCommand")
                .map((m) => `${m.status}@${Math.round(m.t - tPeer)}`),
            docChangesAfterPeer: changes.map((event) => `${Math.round(event.t - tPeer)}:${event.changes.map((c) => `-${c.rangeLength}+${c.textLength}`).join(" ")}`),
            savesAfterPeer: afterPeer.events.filter((event) => event.kind === "didSave").length,
            selectedAfter: selectedAfter.join(","),
            errors: afterPeer.errors.length,
            keys,
            ourLogErrors: logs.ours,
        });
        details.push({ attempt, afterPeer: L2.short(afterPeer, tPeer, common) });
    }
    return { rows, details };
}
