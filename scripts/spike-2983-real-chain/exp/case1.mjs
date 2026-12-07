// (2) Case 1 in the real chain: a local drag in our webview, then a peer's
// rename of another element `offset` ms after the mouse-up. Is the move kept
// in the room, in the VS Code document and on our canvas?
export default async function case1(
    ctx,
    { offsets = [100, 150, 200, 250, 300], rounds = 2, dx = 40, verbose = false } = {},
) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const common = await import(`./common.mjs?t=${Date.now()}`);
    const frames = lib.webviewFrames(ctx.page);
    const peer = await common.peerFor(ctx, lib, ctx.state.file);
    const watch = ctx.state.watch;
    await common.settle(ctx, lib, frames);
    const rows = [];
    const timelines = [];
    let attempt = 0;
    for (let round = 0; round < rounds; round++) {
        for (const offset of offsets) {
            attempt += 1;
            const before = await common.snapshot(ctx, lib, frames, peer);
            const direction = attempt % 2 === 0 ? -1 : 1;
            const tUp = await lib.dragElement(ctx.page, frames, watch.moveId, {
                dx: direction * dx,
                dy: 0,
            });
            const local = lib.transformX((await lib.canvasState(frames, watch)).transform);
            const newName = `Ship order C${attempt}-${Date.now() % 10000}`;
            let tPeer = null;
            if (offset !== null) {
                const wait = tUp + offset - ctx.now();
                if (wait > 0) await lib.delay(wait);
                tPeer = peer.write(common.renameIn(peer.text(), watch.nameId, newName));
            }
            const collected = await common.settle(ctx, lib, frames, { quietMs: 1500 });
            const after = await common.snapshot(ctx, lib, frames, peer);
            const moved = before.room.x !== null && local && local.x !== before.canvas.x;
            const expectedRoomX = before.room.x + (local.x - before.canvas.x);
            const syncs = collected.messages.filter((m) => m.type === "SyncDocumentCommand");
            const queries = collected.messages.filter((m) => m.type === "BpmnFileQuery");
            rows.push({
                attempt,
                offset,
                localMoved: moved,
                moveKeptInRoom: after.room.x === expectedRoomX,
                moveKeptOnCanvas: after.canvas.x === local.x,
                peerKeptInRoom: offset === null ? null : after.room.name === newName,
                peerOnCanvas: offset === null ? null : after.canvas.name === newName,
                roomEqualsDocument: after.roomEqualsDocument,
                dirty: after.documentDirty,
                peerWriteMs: tPeer === null ? null : Math.round(tPeer - tUp),
                syncSentMs: syncs.map((m) => Math.round(m.t - tUp)).join(",") || "-",
                hostQueryMs: queries.map((m) => Math.round(m.t - tUp)).join(",") || "-",
                webviewToHost: collected.messages
                    .filter((m) => m.dir === "webview->host")
                    .map(common.messageLabel)
                    .join(","),
                hostToWebview: collected.messages
                    .filter((m) => m.dir === "host->webview")
                    .map(common.messageLabel)
                    .join(","),
                docChanges: collected.events.filter((event) => event.kind === "change").length,
                saves: collected.events.filter((event) => event.kind === "didSave").length,
                xs: `room ${before.room.x}->${after.room.x} (want ${expectedRoomX}), canvas ${before.canvas.x}->${local.x}->${after.canvas.x}`,
            });
            if (verbose) {
                timelines.push({
                    attempt,
                    offset,
                    events: common.relative(common.summarizeEvents(collected.events), tUp),
                    messages: common.relative(common.summarizeMessages(collected.messages), tUp),
                    inbound: common.relative(
                        collected.inbound.map(({ t, type, rev, features }) => ({
                            t,
                            type,
                            rev,
                            features,
                        })),
                        tUp,
                    ),
                    canvas: common.relative(collected.canvas, tUp),
                });
            }
        }
    }
    return {
        rows,
        timelines,
        notifications: await lib.notifications(ctx.page),
        dialogs: await lib.dialogs(ctx.page),
    };
}
