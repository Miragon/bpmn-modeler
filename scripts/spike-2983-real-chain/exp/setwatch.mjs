export default async function setWatch(ctx, { watch }) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const frames = lib.webviewFrames(ctx.page);
    await lib.instrument(frames, watch);
    ctx.state.watch = watch;
    return lib.canvasState(frames, watch);
}
