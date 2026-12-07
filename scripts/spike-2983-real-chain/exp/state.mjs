// The current state: room vs document vs canvas, notifications, tabs.
export default async function state(ctx, { clearNotifications = false } = {}) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const common = await import(`./common.mjs?t=${Date.now()}`);
    const frames = lib.webviewFrames(ctx.page);
    const peer = await common.peerFor(ctx, lib, ctx.state.file);
    const snap = frames ? await common.snapshot(ctx, lib, frames, peer) : null;
    const result = {
        snap,
        windowState: await ctx.probe("windowState"),
        notifications: await lib.notifications(ctx.page),
        dialogs: await lib.dialogs(ctx.page),
    };
    if (clearNotifications)
        await ctx.probe("executeCommand", { command: "notifications.clearAll", args: [] });
    return result;
}
