// (3) designIQ's save (≈300 ms after a peer change) while our own sync is still
// debounced: the peer renames, a quick local drag ends before designIQ saves.
// What does the save flush answer and write?
export default async function flushRace(
    ctx,
    { waits = [150, 170, 190], rounds = 3, dx = 40 } = {},
) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const common = await import(`./common.mjs?t=${Date.now()}`);
    const frames = lib.webviewFrames(ctx.page);
    const peer = await common.peerFor(ctx, lib, ctx.state.file);
    const watch = ctx.state.watch;
    await common.settle(ctx, lib, frames);
    const rows = [];
    let attempt = 0;
    for (let round = 0; round < rounds; round++) {
        for (const wait of waits) {
            attempt += 1;
            const before = await common.snapshot(ctx, lib, frames, peer);
            const direction = attempt % 2 === 0 ? -1 : 1;
            const box = await frames.inner
                .locator(`.djs-element[data-element-id="${watch.moveId}"] > .djs-hit`)
                .first()
                .boundingBox();
            const x = box.x + box.width * 0.25;
            const y = box.y + box.height * 0.8;
            const newName = `Ship order F${attempt}-${Date.now() % 10000}`;
            const t0 = peer.write(common.renameIn(peer.text(), watch.nameId, newName));
            await lib.delay(wait);
            await ctx.page.mouse.move(x, y);
            await ctx.page.mouse.down();
            for (let step = 1; step <= 3; step++)
                await ctx.page.mouse.move(x + (direction * dx * step) / 3, y);
            await ctx.page.mouse.up();
            const tUp = ctx.now();
            const local = lib.transformX((await lib.canvasState(frames, watch)).transform);
            const collected = await common.settle(ctx, lib, frames, { quietMs: 1500 });
            const after = await common.snapshot(ctx, lib, frames, peer);
            const expectedRoomX = before.room.x + (local.x - before.canvas.x);
            const flushes = collected.messages.filter((m) => m.type === "DocumentFlushedCommand");
            rows.push({
                attempt,
                wait,
                upMs: Math.round(tUp - t0),
                localMoved: local.x !== before.canvas.x,
                importMs: (() => {
                    const painted = collected.canvas.find((sample) => sample.name === newName);
                    return painted ? Math.round(painted.t - t0) : null;
                })(),
                flushQueryMs: collected.messages
                    .filter((m) => m.type === "FlushDocumentQuery")
                    .map((m) => Math.round(m.t - t0))
                    .join(","),
                flushStatus: flushes
                    .map((m) => `${m.status}${m.hash ? `(${m.hash})` : ""}`)
                    .join(","),
                syncMs: collected.messages
                    .filter((m) => m.type === "SyncDocumentCommand")
                    .map((m) => Math.round(m.t - t0))
                    .join(","),
                docChanges: collected.events
                    .filter((event) => event.kind === "change")
                    .map(
                        (event) =>
                            `${Math.round(event.t - t0)}:${event.changes.map((c) => `@${c.offset}`).join("")}`,
                    )
                    .join(" "),
                saves: collected.events.filter((event) => event.kind === "didSave").length,
                moveInRoom: after.room.x === expectedRoomX,
                peerInRoom: after.room.name === newName,
                roomEqualsDocument: after.roomEqualsDocument,
                dirty: after.documentDirty,
            });
        }
    }
    return { rows, notifications: await lib.notifications(ctx.page) };
}
