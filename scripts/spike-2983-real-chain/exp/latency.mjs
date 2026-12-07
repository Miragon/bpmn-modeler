// (1) A peer's rename reaches the VS Code document, our page and our canvas: how fast.
export default async function latency(ctx, { tries = 10, verbose = false } = {}) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const common = await import(`./common.mjs?t=${Date.now()}`);
    const frames = lib.webviewFrames(ctx.page);
    const peer = await common.peerFor(ctx, lib, ctx.state.file);
    await common.settle(ctx, lib, frames);
    const rows = [];
    const timelines = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        const newName = `Ship order L${attempt}-${Date.now() % 10000}`;
        const t0 = peer.write(common.renameIn(peer.text(), ctx.state.watch.nameId, newName));
        const deadline = Date.now() + 10_000;
        while (Date.now() < deadline) {
            const state = await lib.canvasState(frames, ctx.state.watch);
            if (state.name === newName) break;
            await lib.delay(20);
        }
        const collected = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const firstChange = collected.events.find((event) => event.kind === "change");
        const query = collected.inbound.find(
            (message) => message.type === "BpmnFileQuery" && message.features?.name === newName,
        );
        const painted = collected.canvas.find((sample) => sample.name === newName);
        const canvasAt = painted?.t ?? null;
        const snap = await common.snapshot(ctx, lib, frames, peer);
        rows.push({
            attempt,
            documentMs: firstChange ? Math.round(firstChange.t - t0) : null,
            webviewMs: query ? Math.round(query.t - t0) : null,
            canvasMs: canvasAt ? Math.round(canvasAt - t0) : null,
            docChanges: collected.events.filter((event) => event.kind === "change").length,
            willSave: collected.events.filter((event) => event.kind === "willSave").length,
            didSave: collected.events.filter((event) => event.kind === "didSave").length,
            hostToWebview: collected.messages
                .filter((m) => m.dir === "host->webview")
                .map(common.messageLabel)
                .join(","),
            webviewToHost: collected.messages
                .filter((m) => m.dir === "webview->host")
                .map(common.messageLabel)
                .join(","),
            roomEqualsDocument: snap.roomEqualsDocument,
            canvasName: snap.canvas.name === newName,
            dirty: snap.documentDirty,
        });
        if (verbose || attempt === 1) {
            timelines.push({
                attempt,
                events: common.relative(common.summarizeEvents(collected.events), t0),
                inbound: common.relative(collected.inbound, t0),
                messages: common.relative(common.summarizeMessages(collected.messages), t0),
                canvas: common.relative(collected.canvas, t0),
            });
        }
    }
    return { rows, timelines, notifications: await lib.notifications(ctx.page) };
}
