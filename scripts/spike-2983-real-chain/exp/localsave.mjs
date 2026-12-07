// Do designIQ's saves pass VS Code's dirty-write check after OUR write changes the text's length?
export default async function localSave(ctx, { moves = [-120, 120, -120, 120], axis = "y" } = {}) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const common = await import(`./common.mjs?t=${Date.now()}`);
    const frames = lib.webviewFrames(ctx.page);
    const peer = await common.peerFor(ctx, lib, ctx.state.file);
    await common.settle(ctx, lib, frames);
    const rows = [];
    for (const [index, dx] of moves.entries()) {
        const before = peer.text().length;
        const beforeSnap = await common.snapshot(ctx, lib, frames, peer);
        await lib.dragElement(
            ctx.page,
            frames,
            ctx.state.watch.moveId,
            axis === "y" ? { dx: 0, dy: dx } : { dx, dy: 0 },
        );
        const collected = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const snap = await common.snapshot(ctx, lib, frames, peer);
        rows.push({
            attempt: index + 1,
            x: `${beforeSnap.room.x},${beforeSnap.room.y} -> ${snap.room.x},${snap.room.y}`,
            lengthChange: peer.text().length - before,
            willSave: collected.events.filter((event) => event.kind === "willSave").length,
            didSave: collected.events.filter((event) => event.kind === "didSave").length,
            dirty: snap.documentDirty,
            roomEqualsDocument: snap.roomEqualsDocument,
        });
    }
    return { rows, notifications: await lib.notifications(ctx.page) };
}
