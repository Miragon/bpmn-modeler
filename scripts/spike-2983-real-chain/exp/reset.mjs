// The peer writes the original fixture into the room, so the layout starts over.
import { readFileSync } from "node:fs";

export default async function reset(ctx, { source = "/rc/order.original.bpmn" } = {}) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const common = await import(`./common.mjs?t=${Date.now()}`);
    const frames = lib.webviewFrames(ctx.page);
    const peer = await common.peerFor(ctx, lib, ctx.state.file);
    peer.write(readFileSync(source, "utf8"));
    await common.settle(ctx, lib, frames, { quietMs: 1500 });
    return common.snapshot(ctx, lib, frames, peer);
}
