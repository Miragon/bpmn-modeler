// From a diverged state: screenshot, then one more peer rename, then the state again.
export default async function nudge(ctx, { screenshot = "diverged" } = {}) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const common = await import(`./common.mjs?t=${Date.now()}`);
    const frames = lib.webviewFrames(ctx.page);
    const peer = await common.peerFor(ctx, lib, ctx.state.file);
    if (screenshot) await ctx.page.screenshot({ path: `/rc/out/${screenshot}.png` });
    const before = await common.snapshot(ctx, lib, frames, peer);
    const newName = `Ship order N-${Date.now() % 10000}`;
    const t0 = peer.write(common.renameIn(peer.text(), ctx.state.watch.nameId, newName));
    const collected = await common.settle(ctx, lib, frames, { quietMs: 1500 });
    const after = await common.snapshot(ctx, lib, frames, peer);
    return {
        before,
        after,
        events: common.relative(common.summarizeEvents(collected.events), t0),
        messages: common.relative(common.summarizeMessages(collected.messages), t0),
        notifications: await lib.notifications(ctx.page),
    };
}
