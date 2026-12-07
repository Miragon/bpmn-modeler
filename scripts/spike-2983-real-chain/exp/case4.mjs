// Case 4 in the real chain: a move drag that a peer's import crosses, then a
// later drag of another element and a label edit. A fresh editor per try.
//   variant "harness": down on Task_ShipOrder, 3 moves of `stepPx` down, the
//     peer renames Task_CheckOrder, wait until the import is drawn (+50 ms),
//     3 more moves, up over empty canvas (the case-4 spec's gesture).
//   variant "firstrun": the first run's dragacross: down on Task_CheckOrder,
//     5 moves of 4 px right, the peer renames Task_ShipOrder, hold 600 ms,
//     5 more moves, up.
/* global document */
const DRAG_MARKERS = () => ({
    dragGroup: document.querySelector(".djs-drag-group") !== null,
    dragging: document.querySelectorAll(".djs-dragging").length,
    cursor: [...document.body.classList].filter((name) => name.startsWith("djs-cursor")).join(" "),
});

export default async function case4(
    ctx,
    { tries = 5, variant = "harness", stepPx = 10, holdMs = 600, laterEdits = true, shots = false, noPeer = false, back = false, dx = 40, dy = 0 } = {},
) {
    const L2 = await import(`./lib2.mjs?t=${Date.now()}`);
    const page = ctx.page;
    const rows = [];
    const details = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        const mark = L2.logMark(ctx);
        const { lib, common, frames, peer } = await L2.freshOpen(ctx);
        const moveId = variant === "harness" ? "Task_ShipOrder" : "Task_CheckOrder";
        const renameId = variant === "harness" ? "Task_CheckOrder" : "Task_ShipOrder";
        const movedBefore = L2.boundsIn(peer.text(), moveId);
        const start = await L2.centerOf(frames, moveId);
        const newName = `${variant === "harness" ? "Verify order" : "Ship order"} ${attempt}-${Date.now() % 10000}`;
        let end;
        let tPeer;
        let tDrawn;
        let beforeWrite;
        let beforeUp;
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        if (variant === "harness") {
            for (let step = 1; step <= 3; step++) await page.mouse.move(start.x, start.y + stepPx * step);
            beforeWrite = await frames.inner.evaluate(DRAG_MARKERS);
            if (noPeer) {
                tPeer = ctx.now();
                tDrawn = null;
                await lib.delay(200);
            } else {
                tPeer = peer.write(common.renameIn(peer.text(), renameId, newName));
                tDrawn = await L2.waitForLabel(frames, renameId, newName, 3000);
                await lib.delay(50);
            }
            // back: the last three moves return to the press point, over the moved shape's new graphics
            const tail = back ? [2, 1, 0] : [4, 5, 6];
            for (const step of tail) await page.mouse.move(start.x, start.y + stepPx * step);
            end = { x: start.x, y: start.y + stepPx * tail[2] };
        } else {
            for (let step = 1; step <= 5; step++)
                await page.mouse.move(start.x + (dx * step) / 10, start.y + (dy * step) / 10);
            beforeWrite = await frames.inner.evaluate(DRAG_MARKERS);
            tPeer = peer.write(common.renameIn(peer.text(), renameId, newName));
            const drawnWait = L2.waitForLabel(frames, renameId, newName, holdMs);
            await lib.delay(holdMs);
            tDrawn = await drawnWait;
            for (let step = 6; step <= 10; step++)
                await page.mouse.move(start.x + (dx * step) / 10, start.y + (dy * step) / 10);
            end = { x: start.x + dx, y: start.y + dy };
        }
        beforeUp = await frames.inner.evaluate(DRAG_MARKERS);
        const underPointer = await L2.hitAt(frames, end);
        await page.mouse.up();
        const tUp = ctx.now();
        const held = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const roomAfterHeld = peer.text();
        const snapHeld = await common.snapshot(ctx, lib, frames, peer);
        const canvasMoved = await L2.centerOf(frames, moveId).catch(() => null);
        if (shots) await page.screenshot({ path: `/rc/out/case4-${variant}-${attempt}-held.png` });

        let later = null;
        if (laterEdits) {
            const endBefore = L2.boundsIn(peer.text(), "EndEvent_OrderShipped");
            const endCenterBefore = await L2.centerOf(frames, "EndEvent_OrderShipped");
            await L2.dragFromCenter(page, frames, "EndEvent_OrderShipped", { dx: 0, dy: 60 });
            const afterDrag = await common.settle(ctx, lib, frames, { quietMs: 1500 });
            const endAfter = L2.boundsIn(peer.text(), "EndEvent_OrderShipped");
            const endOnCanvas = await L2.centerOf(frames, "EndEvent_OrderShipped").catch(() => null);
            if (shots) await page.screenshot({ path: `/rc/out/case4-${variant}-${attempt}-laterdrag.png` });
            const label = `Dispatch ${attempt}`;
            const labelGesture = await L2.editLabel(page, frames, "Task_ShipOrder", label);
            const afterLabel = await common.settle(ctx, lib, frames, { quietMs: 1500 });
            if (shots) await page.screenshot({ path: `/rc/out/case4-${variant}-${attempt}-label.png` });
            const snapLater = await common.snapshot(ctx, lib, frames, peer);
            later = {
                dragInRoom: endAfter?.y !== endBefore?.y,
                dragRoom: `${endBefore?.y}->${endAfter?.y}`,
                dragOnCanvasDy: endOnCanvas ? Math.round(endOnCanvas.y - endCenterBefore.y) : null,
                dragSyncs: L2.messagesOf(afterDrag, "SyncDocumentCommand").length,
                labelEditorOpened: labelGesture.opened,
                labelInRoom: L2.nameIn(peer.text(), "Task_ShipOrder") === label,
                labelOnCanvas: (await L2.labelOnCanvas(frames, "Task_ShipOrder"))?.replace(/\s+/g, "") === label.replace(/\s+/g, ""),
                labelSyncs: L2.messagesOf(afterLabel, "SyncDocumentCommand").length,
                roomEqualsDocument: snapLater.roomEqualsDocument,
                dirty: snapLater.documentDirty,
                errors: [...afterDrag.errors, ...afterLabel.errors].length,
                logErrorCommands: [...afterDrag.messages, ...afterLabel.messages].filter((m) => /^Log/.test(m.type)).length,
                flushReplies: [...afterDrag.messages, ...afterLabel.messages]
                    .filter((m) => m.type === "DocumentFlushedCommand")
                    .map((m) => m.status)
                    .join(","),
            };
            details.push({
                attempt,
                later: {
                    drag: L2.short(afterDrag, tUp, common),
                    label: L2.short(afterLabel, tUp, common),
                },
            });
        }
        const movedAfter = L2.boundsIn(roomAfterHeld, moveId);
        const logs = L2.logSince(ctx, mark);
        rows.push({
            attempt,
            variant,
            drawnMsAfterPeer: tDrawn ? Math.round(tDrawn - tPeer) : null,
            upMsAfterPeer: Math.round(tUp - tPeer),
            importBeforeUp: tDrawn !== null && tDrawn < tUp,
            beforeWrite,
            beforeUp,
            underPointer: `${underPointer.tag}.${underPointer.className.slice(0, 40)} ${underPointer.elementId ?? ""}`,
            heldMoveInRoom: movedAfter?.x !== movedBefore?.x || movedAfter?.y !== movedBefore?.y,
            heldRoom: `${movedBefore?.x},${movedBefore?.y}->${movedAfter?.x},${movedAfter?.y}`,
            heldOnCanvas: canvasMoved ? `${Math.round(canvasMoved.x - start.x)},${Math.round(canvasMoved.y - start.y)}` : "missing",
            peerInRoom: L2.nameIn(roomAfterHeld, renameId) === newName,
            heldSyncs: L2.messagesOf(held, "SyncDocumentCommand").length,
            heldErrors: held.errors.length,
            heldLogErrorCommands: held.messages.filter((m) => /^Log/.test(m.type)).length,
            heldFlushReplies: held.messages
                .filter((m) => m.type === "DocumentFlushedCommand")
                .map((m) => m.status)
                .join(","),
            heldRoomEqualsDocument: snapHeld.roomEqualsDocument,
            shapesAfterHeld: snapHeld.canvas.shapes,
            later,
            ourLogErrors: logs.ours,
            rendererErrors: logs.renderer,
        });
        details.push({ attempt, held: L2.short(held, tPeer, common) });
    }
    return { rows, details, notifications: await (await import(`./lib.mjs?t=${Date.now()}`)).notifications(page) };
}
