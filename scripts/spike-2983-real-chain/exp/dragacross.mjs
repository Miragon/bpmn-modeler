// (5) A drag that is still held when a peer's change is imported: pointer down,
// half the moves, the peer renames another element, the import runs, the rest
// of the moves and the pointer up. Then a clean drag of another element: does it
// still reach the document and the room?
export default async function dragAcross(
    ctx,
    { tries = 5, holdMs = 600, dx = 40, verbose = false } = {},
) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const common = await import(`./common.mjs?t=${Date.now()}`);
    const frames = lib.webviewFrames(ctx.page);
    const peer = await common.peerFor(ctx, lib, ctx.state.file);
    const watch = ctx.state.watch;
    await lib.instrument(frames, watch);
    await common.settle(ctx, lib, frames);
    const rows = [];
    const details = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        const before = await common.snapshot(ctx, lib, frames, peer);
        const direction = attempt % 2 === 0 ? -1 : 1;
        const box = await frames.inner
            .locator(`.djs-element[data-element-id="${watch.moveId}"] > .djs-hit`)
            .first()
            .boundingBox();
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await ctx.page.mouse.move(x, y);
        await ctx.page.mouse.down();
        for (let step = 1; step <= 5; step++)
            await ctx.page.mouse.move(x + (direction * dx * step) / 10, y);
        const newName = `Ship order D${attempt}-${Date.now() % 10000}`;
        const tPeer = peer.write(common.renameIn(peer.text(), watch.nameId, newName));
        await lib.delay(holdMs);
        for (let step = 6; step <= 10; step++)
            await ctx.page.mouse.move(x + (direction * dx * step) / 10, y);
        await ctx.page.mouse.up();
        const tUp = ctx.now();
        const first = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const afterHeld = await common.snapshot(ctx, lib, frames, peer);
        const importedAt = first.canvas.find((sample) => sample.name === newName)?.t;

        const shipY = () =>
            Number(
                new RegExp(
                    `bpmnElement="${watch.nameId}"[^>]*>\\s*<dc:Bounds x="[^"]+" y="([^"]+)"`,
                ).exec(peer.text())?.[1],
            );
        const shipYBefore = shipY();
        const tSecond = await lib.dragElement(ctx.page, frames, watch.nameId, {
            dx: 0,
            dy: direction * 40,
        });
        const second = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const shipYAfter = shipY();
        const afterSecond = await common.snapshot(ctx, lib, frames, peer);
        rows.push({
            attempt,
            importDuringHold: importedAt !== undefined && importedAt < tUp,
            importMsAfterPeer: importedAt ? Math.round(importedAt - tPeer) : null,
            upMsAfterPeer: Math.round(tUp - tPeer),
            heldMoveInRoom: afterHeld.room.x !== before.room.x,
            heldMoveOnCanvas: afterHeld.canvas.x !== before.canvas.x,
            peerInRoom: afterHeld.room.name === newName,
            heldErrors: first.errors.length,
            heldSyncs: first.messages.filter((m) => m.type === "SyncDocumentCommand").length,
            secondDragSynced: second.messages.some((m) => m.type === "SyncDocumentCommand"),
            secondDragInRoom: shipYAfter === shipYBefore + direction * 40,
            secondErrors: second.errors.length,
            roomEqualsDocument: afterSecond.roomEqualsDocument,
            logCommands: [...first.messages, ...second.messages]
                .filter((m) => /^Log/.test(m.type))
                .map((m) => `${m.type}: ${m.text}`)
                .join(" | ")
                .slice(0, 300),
        });
        if (verbose || first.errors.length > 0 || second.errors.length > 0) {
            details.push({
                attempt,
                heldErrors: common.relative(first.errors, tPeer),
                secondErrors: common.relative(second.errors, tSecond),
                heldMessages: common.relative(common.summarizeMessages(first.messages), tPeer),
                heldCanvas: common.relative(first.canvas, tPeer),
            });
        }
    }
    return { rows, details, notifications: await lib.notifications(ctx.page) };
}
