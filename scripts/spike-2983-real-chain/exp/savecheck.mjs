// Do designIQ's saves pass VS Code's dirty-write check when a peer write changes the text's length?
export default async function saveCheck(ctx, { tries = 4 } = {}) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const common = await import(`./common.mjs?t=${Date.now()}`);
    const frames = lib.webviewFrames(ctx.page);
    const peer = await common.peerFor(ctx, lib, ctx.state.file);
    await common.settle(ctx, lib, frames);
    const rows = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        const name = `Ship order ${"S".repeat(attempt)}`;
        const before = peer.text().length;
        peer.write(common.renameIn(peer.text(), ctx.state.watch.nameId, name));
        const collected = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const snap = await common.snapshot(ctx, lib, frames, peer);
        rows.push({
            attempt,
            lengthChange: peer.text().length - before,
            willSave: collected.events.filter((event) => event.kind === "willSave").length,
            didSave: collected.events.filter((event) => event.kind === "didSave").length,
            dirty: snap.documentDirty,
            roomEqualsDocument: snap.roomEqualsDocument,
        });
    }
    return { rows, notifications: await lib.notifications(ctx.page) };
}
