// Opens a live model in our custom editor and installs the instrumentation.
export default async function open(ctx, { file = "order.bpmn", watch } = {}) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const started = ctx.now();
    await ctx.probe("closeAll");
    const hook = await ctx.probe("hookWebviews");
    await ctx.probe("events", { clear: true });
    await ctx.probe("executeCommand", {
        command: "vscode.openWith",
        args: [{ $uri: lib.uriOf(file) }, "bpmn-modeler.bpmn"],
    });
    const frames = await lib.waitForWebview(ctx.page);
    const rendered = ctx.now();
    const chosenWatch = watch ?? { nameId: "Task_ShipOrder", moveId: "Task_CheckOrder" };
    await lib.delay(1500);
    await lib.instrument(frames, chosenWatch);
    ctx.state.watch = chosenWatch;
    ctx.state.file = file;
    return {
        hook,
        openToRenderMs: Math.round(rendered - started),
        frames: ctx.page.frames().map((frame) => `${frame.name()} ${frame.url().slice(0, 120)}`),
        extensions: await ctx.probe("extensions"),
        windowState: await ctx.probe("windowState"),
        events: await ctx.probe("events", { clear: true }),
        canvas: await lib.canvasState(frames, chosenWatch),
        notifications: await lib.notifications(ctx.page),
    };
}
