// (4) Our sync's write crossing designIQ's incoming WorkspaceEdit: a local drag,
// then a peer rename at offsets around the moment our debounced sync (300 ms)
// reaches the VS Code document. Each try is classified; a diverged document is
// brought back by one more peer write, as designIQ's binding does on its own.
export default async function race(
    ctx,
    { offsets = [280, 290, 295, 300, 305, 310, 320], rounds = 2, dx = 40, verbose = false } = {},
) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const common = await import(`./common.mjs?t=${Date.now()}`);
    const frames = lib.webviewFrames(ctx.page);
    const peer = await common.peerFor(ctx, lib, ctx.state.file);
    const watch = ctx.state.watch;
    await ctx.probe("executeCommand", { command: "notifications.clearAll", args: [] });
    await common.settle(ctx, lib, frames);
    const rows = [];
    const timelines = [];
    let attempt = 0;
    for (let round = 0; round < rounds; round++) {
        for (const offset of offsets) {
            attempt += 1;
            const before = await common.snapshot(ctx, lib, frames, peer);
            if (!before.roomEqualsDocument) throw new Error(`attempt ${attempt} starts diverged`);
            const direction = attempt % 2 === 0 ? -1 : 1;
            const tUp = await lib.dragElement(ctx.page, frames, watch.moveId, {
                dx: direction * dx,
                dy: 0,
            });
            const local = lib.transformX((await lib.canvasState(frames, watch)).transform);
            const newName = `Ship order R${attempt}-${Date.now() % 10000}`;
            const wait = tUp + offset - ctx.now();
            if (wait > 0) await lib.delay(wait);
            const tPeer = peer.write(common.renameIn(peer.text(), watch.nameId, newName));
            const collected = await common.settle(ctx, lib, frames, { quietMs: 1500 });
            const after = await common.snapshot(ctx, lib, frames, peer);
            const notes = await lib.notifications(ctx.page);
            const expectedRoomX = before.room.x + (local.x - before.canvas.x);
            const moveInRoom = after.room.x === expectedRoomX;
            const peerInRoom = after.room.name === newName;
            let outcome;
            if (!after.roomEqualsDocument) outcome = "diverged";
            else if (moveInRoom && peerInRoom) outcome = "both kept";
            else if (moveInRoom) outcome = "peer reverted";
            else if (peerInRoom) outcome = "local lost";
            else outcome = "both lost";
            const syncs = collected.messages.filter((m) => m.type === "SyncDocumentCommand");
            const queries = collected.messages.filter((m) => m.type === "BpmnFileQuery");
            const changes = collected.events.filter((event) => event.kind === "change");
            const row = {
                attempt,
                offset,
                outcome,
                peerWriteMs: Math.round(tPeer - tUp),
                syncSentMs: syncs.map((m) => Math.round(m.t - tUp)).join(",") || "-",
                hostQueryMs: queries.map((m) => Math.round(m.t - tUp)).join(",") || "-",
                docChanges: changes
                    .map(
                        (event) =>
                            `${Math.round(event.t - tUp)}:${event.changes.map((c) => `@${c.offset}`).join("")}`,
                    )
                    .join(" "),
                saves: collected.events.filter((event) => event.kind === "didSave").length,
                willSaves: collected.events.filter((event) => event.kind === "willSave").length,
                flushes: collected.messages
                    .filter((m) => m.type === "DocumentFlushedCommand")
                    .map((m) => m.status)
                    .join(","),
                canvas: `${after.canvas.name === newName ? "peer" : "no-peer"}/${after.canvas.x === local.x ? "move" : "no-move"}`,
                document: after.document
                    ? `${after.document.name === newName ? "peer" : "no-peer"}/${after.document.x === expectedRoomX ? "move" : "no-move"}`
                    : "-",
                dirty: after.documentDirty,
                notifications: notes.join(" | ").slice(0, 200),
            };
            if (outcome === "diverged") {
                await lib.delay(3000);
                const later = await common.snapshot(ctx, lib, frames, peer);
                row.after3s = later.roomEqualsDocument ? "converged" : "still diverged";
                const recoverName = `Ship order X${attempt}`;
                peer.write(common.renameIn(peer.text(), watch.nameId, recoverName));
                await common.settle(ctx, lib, frames, { quietMs: 1500 });
                const recovered = await common.snapshot(ctx, lib, frames, peer);
                row.afterNextPeerWrite = `${recovered.roomEqualsDocument ? "converged" : "diverged"}, move ${recovered.room.x === expectedRoomX ? "kept" : "lost"}, canvas ${recovered.canvas.name === recoverName ? "follows" : "stale"}`;
            }
            rows.push(row);
            if (verbose || outcome !== "local lost") {
                timelines.push({
                    attempt,
                    offset,
                    outcome,
                    events: common.relative(common.summarizeEvents(collected.events), tUp),
                    messages: common.relative(common.summarizeMessages(collected.messages), tUp),
                });
            }
            await ctx.probe("executeCommand", { command: "notifications.clearAll", args: [] });
        }
    }
    const counts = {};
    for (const row of rows)
        counts[`${row.offset}`] = {
            ...(counts[`${row.offset}`] ?? {}),
            [row.outcome]: (counts[`${row.offset}`]?.[row.outcome] ?? 0) + 1,
        };
    return { counts, rows, timelines };
}
